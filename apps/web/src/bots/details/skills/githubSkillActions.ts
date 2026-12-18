/** Adding a reviewed GitHub skill to a bot's folder, and taking it back out. */

import type { SkillReview } from "./skillChecks";
import {
  BOT_CLAUDE_SETTINGS_PATH,
  type GitHubSkillRecord,
  missingSkillDenyRules,
  parseSkillsRecord,
  serializeSkillsRecord,
  settingsWithDenyRules,
  settingsWithoutDenyRules,
  sha256Hex,
  skillFilePaths,
  SKILLS_RECORD_PATH,
  withoutSkillRecord,
  withSkillRecord,
} from "./skillInstall";
import type { BotFileDeps } from "./useSkillSourceDeps";

export type SkillActionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error:
        | "taken"
        | "blocked"
        | "bad-record"
        | "bad-settings"
        | "read-failed"
        | "write-failed"
        | "unexpected";
    };

type SkillActionError = Extract<SkillActionResult, { ok: false }>["error"];

export interface SkillSourceRef {
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly sha: string;
}

const failed = (error: SkillActionError): SkillActionResult => ({ ok: false, error });

const queues = new Map<string, Promise<void>>();

/**
 * Adds and removes both read, change and write skills.json and settings.json, so one bot runs one
 * at a time; otherwise two overlapping adds would each drop the other's record and rules.
 */
function inBotQueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

async function readText(deps: BotFileDeps, path: string): Promise<string | null | undefined> {
  const read = await deps.read(path);
  if (!read.ok) return undefined;
  return read.exists ? read.text : null;
}

function isSameSource(skill: GitHubSkillRecord, source: SkillSourceRef): boolean {
  return (
    skill.source.owner === source.owner &&
    skill.source.repo === source.repo &&
    skill.source.path === source.path &&
    skill.sha === source.sha
  );
}

/** An install of the same commit that stopped part way, which adding it again may finish. */
function isUnfinished(skill: GitHubSkillRecord | undefined, source: SkillSourceRef | undefined) {
  return (
    skill !== undefined && skill.installing && source !== undefined && isSameSource(skill, source)
  );
}

async function hasSkillMd(deps: BotFileDeps, name: string): Promise<boolean> {
  for (const path of skillFilePaths(name, "SKILL.md")) {
    const text = await readText(deps, path);
    if (text === undefined || (text !== null && text.trim() !== "")) return true;
  }
  return false;
}

/**
 * Whether a skill called `name` is already in the bot's folder: recorded, or a SKILL.md with
 * anything in it in either skills folder. A skill removed earlier leaves an empty SKILL.md behind,
 * and an unfinished install of the same commit can be added again.
 */
export async function isSkillNameTaken(
  deps: BotFileDeps,
  name: string,
  source?: SkillSourceRef,
): Promise<boolean> {
  const record = parseSkillsRecord((await readText(deps, SKILLS_RECORD_PATH)) ?? null);
  const recorded = record?.skills.find((skill) => skill.name === name);
  if (recorded !== undefined) return !isUnfinished(recorded, source);
  return hasSkillMd(deps, name);
}

export function installGitHubSkill(
  deps: BotFileDeps,
  review: SkillReview,
  source: SkillSourceRef,
  approvedAt: string,
): Promise<SkillActionResult> {
  return inBotQueue(deps.queueKey, () => install(deps, review, source, approvedAt));
}

async function install(
  deps: BotFileDeps,
  review: SkillReview,
  source: SkillSourceRef,
  approvedAt: string,
): Promise<SkillActionResult> {
  const { name } = review;
  if (name === null || review.blocks.length > 0) return failed("blocked");
  const recordText = await readText(deps, SKILLS_RECORD_PATH);
  const settingsText = await readText(deps, BOT_CLAUDE_SETTINGS_PATH);
  if (recordText === undefined || settingsText === undefined) return failed("read-failed");
  const record = parseSkillsRecord(recordText);
  if (record === null) return failed("bad-record");
  const missing = missingSkillDenyRules(settingsText, name);
  if (missing === null) return failed("bad-settings");

  const earlier = record.skills.find((skill) => skill.name === name);
  const resuming = isUnfinished(earlier, source);
  if (earlier !== undefined && !resuming) return failed("taken");
  if (!resuming && (await hasSkillMd(deps, name))) return failed("taken");

  const files = Object.fromEntries(review.install.map((file) => [file.path, sha256Hex(file.text)]));
  const entry: GitHubSkillRecord = {
    name,
    source: { owner: source.owner, repo: source.repo, path: source.path },
    sha: source.sha,
    files,
    scriptsIncluded: review.scriptsIncluded,
    approvedAt,
    denyRulesAdded: [...new Set([...(earlier?.denyRulesAdded ?? []), ...missing])],
    installing: false,
  };
  // Until it finishes, the record also keeps every file an earlier attempt may have written, so a
  // retry with fewer files, or Remove, still empties the ones this attempt drops.
  const pending: GitHubSkillRecord = {
    ...entry,
    files: { ...earlier?.files, ...files },
    scriptsIncluded: review.scriptsIncluded || earlier?.scriptsIncluded === true,
    installing: true,
  };
  // Tracked, then protected, then the files with SKILL.md last: the skill is not live until its
  // manifest is written, and any failure leaves a record that Remove or adding again can finish.
  if (
    !(await deps.write(SKILLS_RECORD_PATH, serializeSkillsRecord(withSkillRecord(record, pending))))
  ) {
    return failed("write-failed");
  }
  if (missing.length > 0) {
    const settings = settingsWithDenyRules(settingsText, missing);
    if (settings === null) return failed("bad-settings");
    if (!(await deps.write(BOT_CLAUDE_SETTINGS_PATH, settings))) return failed("write-failed");
  }
  const stale = Object.keys(earlier?.files ?? {}).filter((path) => !Object.hasOwn(files, path));
  for (const path of stale) {
    for (const target of skillFilePaths(name, path)) {
      if (!(await deps.write(target, ""))) return failed("write-failed");
    }
  }
  const ordered = [
    ...review.install.filter((file) => file.path !== "SKILL.md"),
    ...review.install.filter((file) => file.path === "SKILL.md"),
  ];
  for (const file of ordered) {
    for (const path of skillFilePaths(name, file.path)) {
      if (!(await deps.write(path, file.text))) return failed("write-failed");
    }
  }
  const finished = withSkillRecord(record, entry);
  if (!(await deps.write(SKILLS_RECORD_PATH, serializeSkillsRecord(finished)))) {
    return failed("write-failed");
  }
  return { ok: true };
}

/**
 * Takes a GitHub skill back out: each of its files is emptied in both skills folders, the deny
 * rules its install added go, then its record. The server has no delete for files yet, so the
 * emptied folders stay.
 */
export function removeGitHubSkill(deps: BotFileDeps, name: string): Promise<SkillActionResult> {
  return inBotQueue(deps.queueKey, () => remove(deps, name));
}

async function remove(deps: BotFileDeps, name: string): Promise<SkillActionResult> {
  const recordText = await readText(deps, SKILLS_RECORD_PATH);
  const settingsText = await readText(deps, BOT_CLAUDE_SETTINGS_PATH);
  if (recordText === undefined || settingsText === undefined) return failed("read-failed");
  const record = parseSkillsRecord(recordText);
  if (record === null) return failed("bad-record");
  const skill = record.skills.find((entry) => entry.name === name);
  if (skill === undefined) return { ok: true };
  const settings =
    skill.denyRulesAdded.length > 0
      ? settingsWithoutDenyRules(settingsText, skill.denyRulesAdded)
      : null;
  if (skill.denyRulesAdded.length > 0 && settings === null) return failed("bad-settings");

  // SKILL.md first so the skill stops loading; the record goes last so a failure can be retried.
  const files = Object.keys(skill.files).toSorted(
    (left, right) => Number(right === "SKILL.md") - Number(left === "SKILL.md"),
  );
  for (const file of files) {
    for (const path of skillFilePaths(name, file)) {
      if (!(await deps.write(path, ""))) return failed("write-failed");
    }
  }
  if (settings !== null && !(await deps.write(BOT_CLAUDE_SETTINGS_PATH, settings))) {
    return failed("write-failed");
  }
  if (
    !(await deps.write(SKILLS_RECORD_PATH, serializeSkillsRecord(withoutSkillRecord(record, name))))
  ) {
    return failed("write-failed");
  }
  return { ok: true };
}
