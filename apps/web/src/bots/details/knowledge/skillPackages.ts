/**
 * A skill as one bot has it, read whole so it can be copied into another bot: every file of a
 * skill added from GitHub, checked against its install record, and that record, so the copy is
 * tracked and protected the same way. A hand-made skill is its SKILL.md.
 */

import { installGitHubSkill, type SkillActionResult } from "../skills/githubSkillActions";
import { reviewSkill, type SkillInstallFile, type SkillReview } from "../skills/skillChecks";
import {
  type GitHubSkillRecord,
  parseSkillsRecord,
  sha256Hex,
  skillFilePaths,
  SKILLS_RECORD_PATH,
} from "../skills/skillInstall";
import {
  addBotSkill,
  type BotFolder,
  failed,
  readSkill,
  readText,
  type SkillChangeResult,
} from "./botSkills";

export interface SkillPackage {
  readonly name: string;
  /** Paths inside the skill's folder, SKILL.md among them. */
  readonly files: readonly SkillInstallFile[];
  /** How it was added from GitHub; null for a hand-made skill. */
  readonly record: GitHubSkillRecord | null;
}

export type SkillPackageRead =
  | { readonly ok: true; readonly skill: SkillPackage }
  | { readonly ok: false; readonly error: "missing" | "read-failed" | "unverified" | "bad-record" };

/** The first copy of an installed file whose text still has the hash its install recorded. */
async function readVerified(
  folder: BotFolder,
  name: string,
  path: string,
  hash: string,
): Promise<string | null | undefined> {
  let unreadable = false;
  for (const target of skillFilePaths(name, path)) {
    const text = await readText(folder, target);
    if (text === undefined) unreadable = true;
    else if (text !== null && sha256Hex(text) === hash) return text;
  }
  return unreadable ? undefined : null;
}

/** The skill called `name` in this bot, whole. */
export async function readSkillPackage(folder: BotFolder, name: string): Promise<SkillPackageRead> {
  const recordText = await readText(folder, SKILLS_RECORD_PATH);
  if (recordText === undefined) return { ok: false, error: "read-failed" };
  const records = parseSkillsRecord(recordText);
  if (records === null) return { ok: false, error: "bad-record" };
  const record = records.skills.find((entry) => entry.name === name);
  if (record) {
    // A half-finished install, or one without its SKILL.md, is no skill to copy.
    if (record.installing || !Object.hasOwn(record.files, "SKILL.md")) {
      return { ok: false, error: "unverified" };
    }
    const files: SkillInstallFile[] = [];
    for (const [path, hash] of Object.entries(record.files)) {
      const text = await readVerified(folder, name, path, hash);
      if (text === undefined) return { ok: false, error: "read-failed" };
      if (text === null) return { ok: false, error: "unverified" };
      files.push({ path, text });
    }
    return { ok: true, skill: { name, files, record } };
  }
  const text = await readSkill(folder, name);
  if (text === undefined) return { ok: false, error: "read-failed" };
  if (text === null) return { ok: false, error: "missing" };
  return { ok: true, skill: { name, files: [{ path: "SKILL.md", text }], record: null } };
}

/** One hash for everything a copy of the skill would write, so an approval goes stale with it. */
export function skillPackageDigest(skill: SkillPackage): string {
  const files = skill.files
    .map((file) => [file.path, sha256Hex(file.text)] as const)
    .toSorted(([left], [right]) => left.localeCompare(right));
  const record = skill.record && {
    source: skill.record.source,
    sha: skill.record.sha,
    scriptsIncluded: skill.record.scriptsIncluded,
  };
  return sha256Hex(JSON.stringify({ name: skill.name, files, record }));
}

function fromAction(result: SkillActionResult): SkillChangeResult {
  if (result.ok) return result;
  switch (result.error) {
    case "taken":
    case "read-failed":
    case "write-failed":
    case "bad-record":
    case "bad-settings":
      return failed(result.error);
    case "blocked":
      return failed("unverified");
    case "unexpected":
      return failed("write-failed");
  }
}

/**
 * The GitHub review a copy of the skill installs. The source bot can write its own record, so the
 * files are checked again as a GitHub skill is, with scripts left out whatever the record says. A
 * skill that would lose any of its installed files that way is refused whole, naming them, since
 * it may not work without them (a bundled schema.json counts as a script).
 */
function reviewSkillCopy(
  skill: SkillPackage & { readonly record: GitHubSkillRecord },
): { readonly ok: true; readonly review: SkillReview } | Extract<SkillChangeResult, { ok: false }> {
  const { record } = skill;
  const encoder = new TextEncoder();
  const review = reviewSkill({
    owner: record.source.owner,
    entries: skill.files.map((file) => ({
      path: file.path,
      kind: "file",
      size: encoder.encode(file.text).length,
    })),
    reads: new Map(skill.files.map((file) => [file.path, { ok: true, text: file.text }] as const)),
    folder: record.source.path,
    lfsRules: [],
    includeScripts: false,
    allowedDomains: [],
  });
  if (review.blocks.length > 0 || review.name !== skill.name) {
    return { ok: false, error: "unverified" };
  }
  if (review.dropped.length > 0) {
    const files = review.dropped.map((file) => file.path).toSorted();
    return { ok: false, error: "needs-review", files };
  }
  return { ok: true, review };
}

/** Whether a copy of the skill would arrive whole; the copy itself checks again. */
export function checkSkillCopy(skill: SkillPackage): SkillChangeResult {
  if (!skill.record) return { ok: true };
  const checked = reviewSkillCopy({ ...skill, record: skill.record });
  return checked.ok ? { ok: true } : checked;
}

/**
 * Writes the skill into `folder`. A skill from GitHub goes through the GitHub install, so the
 * copy gets its files, its record and the rules that keep the bot from editing it.
 */
export async function copySkillPackage(
  folder: BotFolder,
  skill: SkillPackage,
): Promise<SkillChangeResult> {
  const { record } = skill;
  if (!record) {
    const skillMd = skill.files.find((file) => file.path === "SKILL.md");
    return skillMd ? addBotSkill(folder, skill.name, skillMd.text) : failed("unverified");
  }
  const checked = reviewSkillCopy({ ...skill, record });
  if (!checked.ok) return checked;
  const source = { ...record.source, sha: record.sha };
  return fromAction(await installGitHubSkill(folder, checked.review, source, record.approvedAt));
}

/** Reads the skill from one bot and copies it into another. */
export async function copySkillBetweenBots(
  from: BotFolder,
  to: BotFolder,
  name: string,
): Promise<SkillChangeResult> {
  const read = await readSkillPackage(from, name);
  if (!read.ok) return failed(read.error === "missing" ? "read-failed" : read.error);
  return copySkillPackage(to, read.skill);
}
