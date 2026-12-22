/**
 * A skill as one bot has it, read whole so it can be copied into another bot: every file of a
 * skill added from GitHub, checked against its install record, and that record, so the copy is
 * tracked and protected the same way. A hand-made skill comes from the folder containing its SKILL.md.
 */

import { installGitHubSkill, type SkillActionResult } from "../skills/githubSkillActions";
import { baseName, parentFolder } from "../environment/botEnvironment";
import {
  MAX_SKILL_BYTES,
  MAX_SKILL_FILES,
  isSafeSkillPath,
  isValidSkillName,
  needsRead,
  reviewSkill,
  type SkillInstallFile,
  type SkillReview,
} from "../skills/skillChecks";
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
  type UncopyableFiles,
  readText,
  type SkillChangeResult,
  skillMdPaths,
} from "./botSkills";

export interface SkillPackage {
  readonly name: string;
  /** Paths inside the skill's folder, SKILL.md among them. */
  readonly files: readonly SkillInstallFile[];
  /** How it was added from GitHub; null for a hand-made skill. */
  readonly record: GitHubSkillRecord | null;
}

export type SkillPackageRead =
  | UncopyableFiles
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
  if (!isValidSkillName(name)) return { ok: false, error: "unverified" };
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
  return readHandmadeSkill(folder, name);
}

/**
 * The SKILL.md from its first copy with any text. A copy the server calls binary or too large can
 * never be copied; any other failed read may work next time, so it wins over those.
 */
async function readHandmadeSkillMd(
  folder: BotFolder,
  name: string,
): Promise<
  { readonly root: string; readonly text: string } | "missing" | "read-failed" | "refused"
> {
  let failure: "read-failed" | "refused" | null = null;
  for (const path of skillMdPaths(name)) {
    const read = await folder.read(path);
    if (!read.ok) failure = read.reason === "unreadable" ? "read-failed" : (failure ?? "refused");
    else if (read.exists && read.text.trim() !== "")
      return { root: parentFolder(path), text: read.text };
  }
  return failure ?? "missing";
}

async function readHandmadeSkill(folder: BotFolder, name: string): Promise<SkillPackageRead> {
  const source = await readHandmadeSkillMd(folder, name);
  if (source === "refused") return { ok: false, error: "unsupported-files", files: ["SKILL.md"] };
  if (typeof source === "string") return { ok: false, error: source };
  const { root, text } = source;
  const files: SkillInstallFile[] = [];
  const refused: string[] = [];
  const encoder = new TextEncoder();
  let total = 0;
  function include(path: string, contents: string) {
    const size = encoder.encode(contents).length;
    if (
      contents.includes("\0") ||
      !needsRead({ path, kind: "file", size }) ||
      total + size > MAX_SKILL_BYTES
    ) {
      refused.push(path);
      return;
    }
    total += size;
    files.push({ path, text: contents });
  }
  include("SKILL.md", text);
  const directories = [root];
  for (const directory of directories) {
    const entries = await folder.listEntries(directory);
    if (!entries) return { ok: false, error: "read-failed" };
    for (const entry of entries) {
      if (entry.ignored) continue;
      const path = entry.path.slice(root.length + 1);
      if (parentFolder(entry.path) !== directory || !isSafeSkillPath(path))
        return { ok: false, error: "unverified" };
      if (entry.kind === "directory") {
        if (baseName(path) === "__pycache__") continue;
        if (directories.length >= MAX_SKILL_FILES)
          return { ok: false, error: "unsupported-files", files: [path] };
        directories.push(entry.path);
        continue;
      }
      if (path === "SKILL.md") continue;
      if (/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(baseName(path))) continue;
      if (files.length + refused.length >= MAX_SKILL_FILES)
        return { ok: false, error: "unsupported-files", files: [...refused, path] };
      // Only a file the server calls binary or too large is refused; a failed read or a file gone
      // since the listing may work next time.
      const read = await folder.read(entry.path);
      if (read.ok ? !read.exists : read.reason === "unreadable")
        return { ok: false, error: "read-failed" };
      if (!read.ok) refused.push(path);
      else include(path, read.text);
    }
  }
  if (refused.length) return { ok: false, error: "unsupported-files", files: refused.toSorted() };
  return { ok: true, skill: { name, files, record: null } };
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

export function fromSkillAction(result: SkillActionResult): SkillChangeResult {
  if (result.ok) return result;
  switch (result.error) {
    case "taken":
    case "read-failed":
    case "write-failed":
    case "bad-record":
    case "bad-settings":
      return failed(result.error);
    case "blocked":
    case "not-current":
    case "incomplete":
    case "leftovers":
      return failed("unverified");
    case "linked":
      return { ok: false, error: "linked", files: result.paths };
    case "uncleared":
    case "record-changed":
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
    if (!skillMd) return failed("unverified");
    return addBotSkill(
      folder,
      skill.name,
      skillMd.text,
      skill.files.filter((file) => file.path !== "SKILL.md"),
    );
  }
  const checked = reviewSkillCopy({ ...skill, record });
  if (!checked.ok) return checked;
  const source = { ...record.source, sha: record.sha };
  return fromSkillAction(
    await installGitHubSkill(
      folder,
      checked.review,
      source,
      record.approvedAt,
      undefined,
      record.modelCheck,
    ),
  );
}

/** Reads the skill from one bot and copies it into another. */
export async function copySkillBetweenBots(
  from: BotFolder,
  to: BotFolder,
  name: string,
): Promise<SkillChangeResult> {
  const read = await readSkillPackage(from, name);
  if (!read.ok && read.error === "unsupported-files") return read;
  if (!read.ok) return failed(read.error === "missing" ? "read-failed" : read.error);
  return copySkillPackage(to, read.skill);
}
