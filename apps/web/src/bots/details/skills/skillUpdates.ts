/**
 * Check for update and Re-approve: both end in the same review as a new add, with the changed
 * files and lines next to it, and change nothing until approved.
 */

import { utf8ToBytes } from "@noble/hashes/utils.js";

import {
  installGitHubSkill,
  type SkillActionResult,
  type SkillSourceRef,
} from "./githubSkillActions";
import {
  type FoundSkill,
  loadSkillSource,
  readSkillFiles,
  type SkillSourceDeps,
  type SkillSourceError,
} from "./githubSkillSource";
import { type LfsRule, reviewSkill, type SkillReadResult, type SkillReview } from "./skillChecks";
import {
  type GitHubSkillRecord,
  hasQuarantineGaps,
  type SkillCopy,
  skillCachePath,
  type SkillQuarantine,
} from "./skillInstall";
import {
  checkGitHubSkills,
  type QuarantineDiffs,
  quarantineDiffs,
  type QuarantinedSkill,
  readSkillCopies,
  type SkillFileDiff,
  skillFileDiffs,
  type SkillFolderDeps,
} from "./skillTamper";

export type SkillUpdateCheck =
  | { readonly kind: "up-to-date" }
  | { readonly kind: "quarantined" }
  | { readonly kind: "gone" }
  | { readonly kind: "failed"; readonly error: SkillSourceError }
  | ({ readonly kind: "changes" } & SkillUpdate);

/** A newer commit of a skill, with what is needed to review it either way of Include scripts. */
export interface SkillUpdate {
  readonly source: SkillSourceRef;
  readonly found: FoundSkill;
  readonly reads: ReadonlyMap<string, SkillReadResult>;
  readonly lfsRules: readonly LfsRule[];
  /** The approved files as installed now, which the diff starts from. */
  readonly installed: ReadonlyMap<string, string>;
}

/** The checks and diff for exactly the files Approve would write. */
export function reviewUpdate(
  update: SkillUpdate,
  includeScripts: boolean,
  allowedDomains: readonly string[],
): { review: SkillReview; diffs: SkillFileDiff[] } {
  const review = reviewSkill({
    owner: update.source.owner,
    entries: update.found.entries,
    reads: update.reads,
    folder: update.found.folder,
    lfsRules: update.lfsRules,
    includeScripts,
    allowedDomains,
    sourceBlocks: update.found.blocks,
  });
  const after = new Map(review.install.map((file) => [file.path, file.text]));
  return { review, diffs: skillFileDiffs(update.installed, after) };
}

/** Whether a review would install under another name than the skill it replaces. */
export function isRenamed(skill: GitHubSkillRecord, review: SkillReview): boolean {
  return review.name !== null && review.name !== skill.name;
}

/**
 * Clones the latest commit of the skill's default branch into the cache and reviews the skill
 * there against what is installed. The installed copy is checked first, so the diff starts from
 * the approved files. A script the approved version left out counts as a change when it is new or
 * changed since the approved commit, so the update can offer it.
 */
export async function checkSkillUpdate(
  deps: SkillSourceDeps & SkillFolderDeps,
  botsFolder: string,
  skill: GitHubSkillRecord,
  allowedDomains: readonly string[],
): Promise<SkillUpdateCheck> {
  const checked = await checkGitHubSkills(deps, botsFolder, new Date().toISOString());
  if (
    checked.failed === true ||
    checked.quarantined.includes(skill.name) ||
    checked.live.includes(skill.name) ||
    skill.quarantine !== undefined
  ) {
    return { kind: "quarantined" };
  }
  const { owner, repo, path } = skill.source;
  const loaded = await loadSkillSource(
    deps,
    { owner, repo, refAndPath: null, isFile: false },
    botsFolder,
  );
  if (!loaded.ok) return { kind: "failed", error: loaded.error };
  const { source } = loaded;
  if (source.sha === skill.sha) return { kind: "up-to-date" };
  const found = source.skills.find((entry) => entry.folder === path);
  if (found === undefined) return { kind: "gone" };

  const reads = await readSkillFiles(deps, source, found);
  const [copy] = await readSkillCopies(deps, skill);
  const installed = new Map(
    [...(copy?.files ?? [])].flatMap(([file, text]): [string, string][] =>
      text === null || !Object.hasOwn(skill.files, file) ? [] : [[file, text]],
    ),
  );
  const update: SkillUpdate = {
    source: { owner: source.owner, repo: source.repo, path: found.folder, sha: source.sha },
    found,
    reads,
    lfsRules: source.lfsRules,
    installed,
  };
  const kept = reviewUpdate(update, skill.scriptsIncluded, allowedDomains);
  const offered = await newlyOffered(deps, botsFolder, skill, update, kept.review, allowedDomains);
  if (kept.diffs.length === 0 && kept.review.blocks.length === 0 && offered.length === 0) {
    return { kind: "up-to-date" };
  }
  return { kind: "changes", ...update };
}

/**
 * Files only Include scripts would add that differ from the approved commit's clone in the cache.
 * Without that clone every such file counts, so nothing new is ever hidden.
 */
async function newlyOffered(
  deps: SkillSourceDeps,
  botsFolder: string,
  skill: GitHubSkillRecord,
  update: SkillUpdate,
  kept: SkillReview,
  allowedDomains: readonly string[],
): Promise<string[]> {
  if (kept.scriptsIncluded || !kept.trusted) return [];
  const all = reviewUpdate(update, true, allowedDomains).review.install;
  const extra = all.filter((file) => !kept.install.some((entry) => entry.path === file.path));
  const cacheDir = skillCachePath(botsFolder, skill.source.owner, skill.source.repo, skill.sha);
  const offered: string[] = [];
  for (const file of extra) {
    const repoPath = skill.source.path === "" ? file.path : `${skill.source.path}/${file.path}`;
    const before = await deps.readFile(`${cacheDir}/${repoPath}`).catch(() => null);
    if (!before?.ok || !before.exists || before.text !== file.text) offered.push(file.path);
  }
  return offered;
}

export interface ReapprovalPlan {
  /** The quarantine it was read from; Re-approve refuses once the record holds another. */
  readonly quarantine: SkillQuarantine;
  /** The checks over the files Re-approve keeps. */
  readonly review: SkillReview;
  /** The copy Re-approve keeps: `.claude` when it changed, else `.agents`. */
  readonly copy: SkillCopy | null;
  readonly diffs: QuarantineDiffs;
}

/** What Re-approve would install for a quarantined skill, and how each changed copy differs. */
export function reapprovalPlan(
  skill: GitHubSkillRecord & { readonly quarantine: SkillQuarantine },
  kept: QuarantinedSkill,
  allowedDomains: readonly string[],
): ReapprovalPlan {
  const chosen = kept.changed[0];
  const files = chosen?.files ?? kept.approved;
  const review = reviewSkill({
    owner: skill.source.owner,
    entries: [...files].map(([path, text]) => ({
      path,
      kind: "file" as const,
      size: utf8ToBytes(text).length,
    })),
    reads: new Map<string, SkillReadResult>(
      [...files].map(([path, text]) => [path, { ok: true, text }]),
    ),
    folder: skill.source.path,
    lfsRules: [],
    includeScripts: skill.scriptsIncluded,
    allowedDomains,
  });
  return {
    quarantine: skill.quarantine,
    review,
    copy: chosen?.copy ?? null,
    diffs: quarantineDiffs(kept),
  };
}

/**
 * Re-approve: the reviewed files go back with new hashes. Only a plan the user saw in Review is
 * installed, so nothing written to the quarantine folder since can slip in. Refused while a file
 * of the skill couldn't be copied for review, or a file it wouldn't write is still in its folders.
 */
export async function reapproveSkill(
  deps: SkillFolderDeps,
  skill: GitHubSkillRecord,
  plan: ReapprovalPlan,
): Promise<SkillActionResult> {
  if (skill.quarantine === undefined) return { ok: false, error: "not-current" };
  if (hasQuarantineGaps(skill.quarantine)) return { ok: false, error: "incomplete" };
  const { review } = plan;
  if (review.blocks.length > 0 || isRenamed(skill, review)) return { ok: false, error: "blocked" };
  return installGitHubSkill(
    deps,
    review,
    { ...skill.source, sha: skill.sha },
    new Date().toISOString(),
    { fromSha: skill.sha, reapprove: true, quarantine: plan.quarantine },
  );
}
