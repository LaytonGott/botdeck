/** Adding a reviewed GitHub skill to a bot's folder, and taking it back out. */

import type { ProjectEntry } from "@t3tools/contracts";

import { isSafeSkillPath, MAX_SKILL_FILES, type SkillReview } from "./skillChecks";
import type { SkillModelCheck } from "./skillModelCheck";
import {
  BOT_CLAUDE_SETTINGS_PATH,
  type GitHubSkillRecord,
  hasQuarantineGaps,
  missingSkillDenyRules,
  parseSkillsRecord,
  parseSkillsRecordForWrite,
  quarantineFileName,
  quarantineFilePath,
  serializeSkillsRecord,
  settingsWithDenyRules,
  settingsWithoutDenyRules,
  sha256Hex,
  skillFilePaths,
  skillFolders,
  type SkillQuarantine,
  skillQuarantineFolder,
  SKILLS_QUARANTINE_PATH,
  SKILLS_RECORD_PATH,
  withoutSkillRecord,
  withSkillRecord,
} from "./skillInstall";
import type { BotFileDeps } from "./useSkillSourceDeps";

export type SkillActionResult =
  /** `handMade` when Remove found no record of it: a skill not added from GitHub. */
  | { readonly ok: true; readonly handMade?: true }
  | {
      readonly ok: false;
      readonly error:
        | "taken"
        | "blocked"
        | "bad-record"
        | "bad-settings"
        | "read-failed"
        | "write-failed"
        | "not-current"
        | "incomplete"
        | "record-changed"
        | "unexpected";
    }
  /** Re-approve found files it wouldn't write in the skill's folders, by path in the bot's folder. */
  | { readonly ok: false; readonly error: "leftovers"; readonly paths: readonly string[] }
  /** Files or folders it would write through resolve elsewhere, by path in the bot's folder. */
  | { readonly ok: false; readonly error: "linked"; readonly paths: readonly string[] }
  /** Remove found files it can't read, so can't empty, by path in the bot's folder. */
  | { readonly ok: false; readonly error: "uncleared"; readonly paths: readonly string[] };

type SkillActionError = Exclude<
  Extract<SkillActionResult, { ok: false }>["error"],
  "leftovers" | "linked" | "uncleared"
>;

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
export function inBotQueue<T>(key: string, task: () => Promise<T>): Promise<T> {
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

/** A file's text; null when it isn't there, undefined when it can't be read inside the folder. */
export async function readText(
  deps: BotFileDeps,
  path: string,
): Promise<string | null | undefined> {
  const read = await deps.read(path);
  if (!read.ok || read.readOnly) return undefined;
  return read.exists ? read.text : null;
}

/** Immediate children, paths relative to the bot's folder; null when it can't be listed. */
export type ListEntries = (relativePath: string) => Promise<readonly ProjectEntry[] | null>;

export interface ListedSkillFiles {
  /** Paths inside the skill folder. */
  readonly files: readonly string[];
  /** Folders below it, paths inside the skill folder. */
  readonly directories: readonly string[];
  /** False when a listing failed, ran past the limit, or held a name that isn't a plain path. */
  readonly complete: boolean;
  /** Why it isn't complete: only a failed listing leaves what is there unknown. */
  readonly stopped?: "unlisted" | "unsafe";
  /** False only when the folder is shown to be absent (see `listSkillFolder`). */
  readonly exists: boolean;
}

const SKILL_FOLDER_ENTRIES = MAX_SKILL_FILES * 2;
/** A quarantine folder keeps both copies and the approved text, each a skill folder of its own. */
const QUARANTINE_FOLDER_ENTRIES = 3 * (SKILL_FOLDER_ENTRIES + 1);

function isQuarantineFolder(folder: string): boolean {
  return folder.startsWith(`${SKILLS_QUARANTINE_PATH}/`);
}

/** Every file below `folder`. Entries with unsafe names are never touched, only counted. */
async function listSkillFiles(listEntries: ListEntries, folder: string): Promise<ListedSkillFiles> {
  const limit = isQuarantineFolder(folder) ? QUARANTINE_FOLDER_ENTRIES : SKILL_FOLDER_ENTRIES;
  const files: string[] = [];
  const directories: string[] = [];
  const queue = [folder];
  const partial = (stopped: "unlisted" | "unsafe") => ({
    files,
    directories,
    complete: false,
    stopped,
    exists: true,
  });
  for (const directory of queue) {
    const entries = await listEntries(directory);
    if (entries === null) return partial("unlisted");
    for (const entry of entries) {
      const path = entry.path.slice(folder.length + 1);
      if (!entry.path.startsWith(`${directory}/`)) return partial("unlisted");
      if (!isSafeSkillPath(path) || files.length + directories.length >= limit) {
        return partial("unsafe");
      }
      if (entry.kind === "directory") {
        queue.push(entry.path);
        directories.push(path);
      } else files.push(path);
    }
  }
  return { files, directories, complete: true, exists: true };
}

/**
 * Like `listSkillFiles`, and complete also when the folder is gone, since then none is missed.
 * Gone only on proof: reading its path finds nothing there (a folder that is there won't read).
 */
export async function listSkillFolder(
  deps: Pick<BotFileDeps, "read">,
  listEntries: ListEntries,
  folder: string,
): Promise<ListedSkillFiles> {
  const listed = await listSkillFiles(listEntries, folder);
  if (listed.complete || listed.files.length > 0) return listed;
  const read = await deps.read(folder);
  return read.ok && !read.exists
    ? { files: [], directories: [], complete: true, exists: false }
    : listed;
}

/**
 * Whether `path` below `folder` (both relative to the bot's folder) is a file that, links followed,
 * is still inside `folder`. False when that can't be told.
 */
export type IsInFolder = (folder: string, path: string) => Promise<boolean>;

/** A provider loads a skill from any SKILL.md, whatever its case or folder. */
export function isManifest(path: string): boolean {
  return (path.split("/").at(-1) ?? "").toLowerCase() === "skill.md";
}

/**
 * Whether `folder/path` resolves inside `folder`, and inside the folder `folder` is named in. A
 * link out of either is caught; a folder that is itself a link to a sibling is not (see `checkOwnFolder`).
 */
async function isOwnFile(isInFolder: IsInFolder, folder: string, path: string): Promise<boolean> {
  const slash = folder.lastIndexOf("/");
  const [own, listed] = await Promise.all([
    isInFolder(folder, path),
    isInFolder(folder.slice(0, slash), `${folder.slice(slash + 1)}/${path}`),
  ]);
  return own && listed;
}

export type OwnFolderDeps = BotFileDeps & {
  readonly listEntries: ListEntries;
  readonly isInFolder: IsInFolder;
};

export type FolderCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: "read-failed" }
  | { readonly ok: false; readonly error: "linked"; readonly paths: readonly string[] };

/** Past this many folders under a skills folder, a link to the skill can't be ruled out. */
const MAX_ALIAS_FOLDERS = 1000;

/** A file's text for comparing folders: null when it can't be read. */
type FolderTexts = ReadonlyMap<string, string | null>;

async function readTexts(
  deps: BotFileDeps,
  folder: string,
  paths: readonly string[],
): Promise<Map<string, string | null>> {
  const texts = new Map<string, string | null>();
  for (const path of paths) texts.set(path, (await readText(deps, `${folder}/${path}`)) ?? null);
  return texts;
}

function sameSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return left.size === right.size && [...left].every((entry) => right.has(entry));
}

/**
 * Whether `other` holds exactly the files and folders `listed` found, with the same texts.
 * Undefined when that can't be told: it can't be listed, or a file reads on one side only.
 */
async function isSameFolder(
  deps: OwnFolderDeps,
  other: string,
  listed: ListedSkillFiles,
  texts: FolderTexts,
): Promise<boolean | undefined> {
  const found = await listSkillFiles(deps.listEntries, other);
  if (found.stopped === "unlisted") return undefined;
  if (!found.complete) return false;
  if (!sameSet(new Set(found.files), new Set(listed.files))) return false;
  if (!sameSet(new Set(found.directories), new Set(listed.directories))) return false;
  const theirs = await readTexts(deps, other, found.files);
  let same: boolean | undefined = true;
  for (const path of found.files) {
    const [mine, their] = [texts.get(path) ?? null, theirs.get(path) ?? null];
    if (mine === their) continue;
    if (mine === null || their === null) same = undefined;
    else return false;
  }
  return same;
}

/**
 * Another folder under `root` (or `root` itself) that holds exactly what `folder` does, as a link
 * between them would; null when none does. Undefined when that can't be told for every folder.
 */
async function findAlias(
  deps: OwnFolderDeps,
  root: string,
  folder: string,
  listed: ListedSkillFiles,
  texts: FolderTexts,
): Promise<string | null | undefined> {
  const names = new Set([...listed.files, ...listed.directories].filter((p) => !p.includes("/")));
  const queue = [root];
  for (const directory of queue) {
    if (queue.length > MAX_ALIAS_FOLDERS) return undefined;
    const entries = await deps.listEntries(directory);
    if (entries === null) return undefined;
    const children = new Set<string>();
    for (const entry of entries) {
      if (!entry.path.startsWith(`${directory}/`)) return undefined;
      children.add(entry.path.slice(directory.length + 1));
      if (entry.kind === "directory" && entry.path !== folder) queue.push(entry.path);
    }
    if (!sameSet(children, names)) continue;
    const same = await isSameFolder(deps, directory, listed, texts);
    if (same === undefined) return undefined;
    if (same) return directory;
  }
  return null;
}

/**
 * Whether writing `paths` (inside `folder`) changes only its own files: it is absent, or holds a
 * file (an empty one may link anywhere); each file written resolves inside it, or sits in a folder
 * pinned by one that does; and no other folder beside it holds exactly its files, as a link would.
 */
export async function checkOwnFolder(
  deps: OwnFolderDeps,
  folder: string,
  paths: readonly string[],
): Promise<FolderCheck> {
  if (paths.length === 0) return { ok: true };
  const listed = await listSkillFolder(deps, deps.listEntries, folder);
  if (!listed.complete) return { ok: false, error: "read-failed" };
  if (!listed.exists) return { ok: true };
  if (listed.files.length === 0) return { ok: false, error: "linked", paths: [folder] };
  const linked = new Set<string>();
  const pinned = new Map<string, boolean>();
  // A folder is where its files are: one that resolves inside `folder` places it there.
  const isPinned = async (directory: string) => {
    const known = pinned.get(directory);
    if (known !== undefined) return known;
    let own = false;
    for (const file of listed.files) {
      if (directory !== "" && !file.startsWith(`${directory}/`)) continue;
      if ((own = await isOwnFile(deps.isInFolder, folder, file))) break;
    }
    pinned.set(directory, own);
    return own;
  };
  for (const path of new Set(paths)) {
    const text = await readText(deps, `${folder}/${path}`);
    if (text === undefined) return { ok: false, error: "read-failed" };
    if (text !== null) {
      if (!(await isOwnFile(deps.isInFolder, folder, path))) linked.add(`${folder}/${path}`);
      continue;
    }
    const segments = path.split("/").slice(0, -1);
    const parents = segments.map((_, index) => segments.slice(0, index + 1).join("/"));
    const nearest = parents.findLast((parent) => listed.directories.includes(parent)) ?? "";
    if (!(await isPinned(nearest))) {
      linked.add(nearest === "" ? folder : `${folder}/${nearest}`);
    }
  }
  const texts = await readTexts(deps, folder, listed.files);
  // A skill folder left with only empty files can't be told from another one like it, so one
  // that matches stops the write. Quarantine folders that Re-approve emptied match each other
  // too, and a write into one loads and loses nothing, so only those with text are compared.
  const empty = [...texts.values()].every((text) => text === "");
  if (linked.size === 0 && !(empty && isQuarantineFolder(folder))) {
    const root = folder.slice(0, folder.lastIndexOf("/"));
    const alias = await findAlias(deps, root, folder, listed, texts);
    if (alias === undefined) return { ok: false, error: "read-failed" };
    if (alias !== null) linked.add(folder).add(alias);
  }
  return linked.size === 0
    ? { ok: true }
    : { ok: false, error: "linked", paths: [...linked].toSorted() };
}

/** Each check passes, else the first that couldn't be made, else every linked path. */
function combineFolderChecks(checks: readonly FolderCheck[]): FolderCheck {
  if (checks.some((check) => !check.ok && check.error === "read-failed")) {
    return { ok: false, error: "read-failed" };
  }
  const paths = checks.flatMap((check) =>
    check.ok || check.error !== "linked" ? [] : check.paths,
  );
  return paths.length === 0
    ? { ok: true }
    : { ok: false, error: "linked", paths: paths.toSorted() };
}

/**
 * Whether any manifest in either skills folder still has text, or might: a folder that can't be
 * listed in full, or a manifest that can't be read, counts.
 */
async function hasLiveManifest(deps: OwnFolderDeps, name: string): Promise<boolean> {
  for (const folder of skillFolders(name)) {
    const listed = await listSkillFolder(deps, deps.listEntries, folder);
    if (!listed.complete) return true;
    for (const manifest of new Set(["SKILL.md", ...listed.files.filter(isManifest)])) {
      const text = await readText(deps, `${folder}/${manifest}`);
      if (text === undefined || (text !== null && text !== "")) return true;
    }
  }
  return false;
}

/** Empty files already in the skill's folders that the new version doesn't write. */
async function leftoverPlaceholders(
  deps: BotFileDeps,
  listEntries: ListEntries,
  name: string,
  keep: Readonly<Record<string, string>>,
): Promise<string[]> {
  const found = new Set<string>();
  for (const folder of skillFolders(name)) {
    const listed = await listSkillFiles(listEntries, folder);
    for (const path of listed.files) {
      if (!Object.hasOwn(keep, path) && (await readText(deps, `${folder}/${path}`)) === "") {
        found.add(path);
      }
    }
  }
  return [...found];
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

/**
 * Null while skills.json still holds exactly `expected`, as this action last read or wrote it.
 * Another window or device can write it while a long action runs, and the queue only orders this
 * one's actions, so a write built from an older read would drop what they wrote.
 */
async function recordChanged(
  deps: BotFileDeps,
  expected: string | null,
): Promise<SkillActionResult | null> {
  const now = await readText(deps, SKILLS_RECORD_PATH);
  if (now === expected) return null;
  if (now === undefined) return failed("read-failed");
  return failed(parseSkillsRecordForWrite(now) === null ? "bad-record" : "record-changed");
}

/**
 * Replaces an installed skill instead of adding a new one: an update to another commit, or the
 * changed files of a quarantined skill approved again. Refused unless the record still names the
 * commit the review was made against, in the same state, with the same quarantine.
 */
export type SkillReplace =
  | { readonly fromSha: string; readonly reapprove?: false }
  | { readonly fromSha: string; readonly reapprove: true; readonly quarantine: SkillQuarantine };

type InstallDeps = BotFileDeps & {
  readonly listEntries?: ListEntries;
  readonly isInFolder?: IsInFolder;
};

export function installGitHubSkill(
  deps: InstallDeps,
  review: SkillReview,
  source: SkillSourceRef,
  approvedAt: string,
  replace?: SkillReplace,
  modelCheck?: SkillModelCheck,
): Promise<SkillActionResult> {
  return inBotQueue(deps.queueKey, () =>
    install(deps, review, source, approvedAt, replace, modelCheck),
  );
}

function sameEntries(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((entry) => right.includes(entry));
}

function isSameQuarantine(left: SkillQuarantine, right: SkillQuarantine): boolean {
  return (
    left.at === right.at &&
    left.incomplete === right.incomplete &&
    sameEntries(left.files, right.files) &&
    sameEntries(left.unsaved, right.unsaved)
  );
}

function isReplaceable(skill: GitHubSkillRecord | undefined, replace: SkillReplace): boolean {
  if (skill === undefined || skill.installing || skill.sha !== replace.fromSha) return false;
  return replace.reapprove
    ? skill.quarantine !== undefined && isSameQuarantine(skill.quarantine, replace.quarantine)
    : skill.quarantine === undefined;
}

/**
 * Files in the skill's folders that Re-approve would neither write nor empty, such as a script
 * the review left out while scripts are off: the next check would quarantine the skill again over
 * them. Empty ones only become placeholders. Null when a folder can't be listed in full.
 */
async function unreviewedFiles(
  deps: BotFileDeps,
  listEntries: ListEntries,
  name: string,
  handled: ReadonlySet<string>,
): Promise<{ leftovers: string[]; empty: string[] } | null> {
  const leftovers: string[] = [];
  const empty = new Set<string>();
  for (const folder of skillFolders(name)) {
    const listed = await listSkillFolder(deps, listEntries, folder);
    if (!listed.complete) return null;
    for (const path of listed.files) {
      if (handled.has(path)) continue;
      if ((await readText(deps, `${folder}/${path}`)) === "") empty.add(path);
      else leftovers.push(`${folder}/${path}`);
    }
  }
  return { leftovers, empty: [...empty] };
}

async function install(
  deps: InstallDeps,
  review: SkillReview,
  source: SkillSourceRef,
  approvedAt: string,
  replace: SkillReplace | undefined,
  modelCheck: SkillModelCheck | undefined,
): Promise<SkillActionResult> {
  const { name } = review;
  if (name === null || review.blocks.length > 0) return failed("blocked");
  const recordText = await readText(deps, SKILLS_RECORD_PATH);
  const settingsText = await readText(deps, BOT_CLAUDE_SETTINGS_PATH);
  if (recordText === undefined || settingsText === undefined) return failed("read-failed");
  const record = parseSkillsRecordForWrite(recordText);
  if (record === null) return failed("bad-record");
  const missing = missingSkillDenyRules(settingsText, name);
  if (missing === null) return failed("bad-settings");

  const earlier = record.skills.find((skill) => skill.name === name);
  const resuming = isUnfinished(earlier, source);
  if (replace !== undefined) {
    if (!resuming && !isReplaceable(earlier, replace)) return failed("not-current");
    // A file that couldn't be copied for review would otherwise read as deleted, and be emptied.
    if (replace.reapprove && hasQuarantineGaps(earlier?.quarantine)) return failed("incomplete");
  } else {
    if (earlier !== undefined && !resuming) return failed("taken");
    if (!resuming && (await hasSkillMd(deps, name))) return failed("taken");
  }

  const files = Object.fromEntries(review.install.map((file) => [file.path, sha256Hex(file.text)]));
  const stale = Object.keys(earlier?.files ?? {}).filter((path) => !Object.hasOwn(files, path));
  const { isInFolder, listEntries } = deps;
  if (replace !== undefined && !(isInFolder && listEntries)) return failed("read-failed");
  let leftover: string[] = [];
  if (replace?.reapprove && listEntries) {
    const handled = new Set([...Object.keys(files), ...stale]);
    const found = await unreviewedFiles(deps, listEntries, name, handled);
    if (found === null) return failed("read-failed");
    if (found.leftovers.length > 0) {
      return { ok: false, error: "leftovers", paths: found.leftovers.toSorted() };
    }
    leftover = found.empty;
  } else if (replace === undefined && listEntries) {
    leftover = await leftoverPlaceholders(deps, listEntries, name, files);
  }
  // Re-approve empties the copies it kept, so those are checked too.
  const kept = replace?.reapprove ? (earlier?.quarantine?.files ?? []) : [];
  // Nothing is written through a link: a file or folder there that resolves elsewhere stops it.
  if (isInFolder && listEntries) {
    const own = { ...deps, isInFolder, listEntries };
    const targets = [...stale, ...review.install.map((file) => file.path)];
    const checked = combineFolderChecks([
      ...(await Promise.all(
        skillFolders(name).map((folder) => checkOwnFolder(own, folder, targets)),
      )),
      await checkOwnFolder(own, skillQuarantineFolder(name), kept.map(quarantineFileName)),
    ]);
    if (!checked.ok) return checked.error === "linked" ? checked : failed("read-failed");
  }
  const changedBefore = await recordChanged(deps, recordText);
  if (changedBefore !== null) return changedBefore;
  const placeholders = [...new Set([...(earlier?.placeholders ?? []), ...stale, ...leftover])]
    .filter((path) => !Object.hasOwn(files, path))
    .toSorted();
  const entry: GitHubSkillRecord = {
    name,
    source: { owner: source.owner, repo: source.repo, path: source.path },
    sha: source.sha,
    files,
    scriptsIncluded: review.scriptsIncluded,
    approvedAt,
    denyRulesAdded: [...new Set([...(earlier?.denyRulesAdded ?? []), ...missing])],
    installing: false,
    ...(placeholders.length > 0 ? { placeholders } : {}),
    ...(modelCheck ? { modelCheck } : {}),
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
  const pendingText = serializeSkillsRecord(withSkillRecord(record, pending));
  if (!(await deps.write(SKILLS_RECORD_PATH, pendingText))) return failed("write-failed");
  // An update takes the old version out of use first: a failure part way then leaves no manifest
  // that mixes two versions, and the tamper check keeps an unfinished skill's manifests empty. A
  // quarantined skill's manifests are already empty.
  if (replace !== undefined && !replace.reapprove) {
    for (const path of skillFilePaths(name, "SKILL.md")) {
      if (!(await deps.write(path, ""))) return failed("write-failed");
    }
  }
  if (missing.length > 0) {
    const settings = settingsWithDenyRules(settingsText, missing);
    if (settings === null) return failed("bad-settings");
    if (!(await deps.write(BOT_CLAUDE_SETTINGS_PATH, settings))) return failed("write-failed");
  }
  for (const path of stale) {
    for (const target of skillFilePaths(name, path)) {
      if (!(await deps.write(target, ""))) return failed("write-failed");
    }
  }
  const writeAll = async (manifest: boolean) => {
    for (const file of review.install.filter((entry) => (entry.path === "SKILL.md") === manifest)) {
      for (const path of skillFilePaths(name, file.path)) {
        if (!(await deps.write(path, file.text))) return false;
      }
    }
    return true;
  };
  if (!(await writeAll(false))) return failed("write-failed");
  // The record must still track this install before its manifest goes live, and again before the
  // finished entry is written over it.
  const changedBeforeLive = await recordChanged(deps, pendingText);
  if (changedBeforeLive !== null) return changedBeforeLive;
  if (!(await writeAll(true))) return failed("write-failed");
  const changedAfterLive = await recordChanged(deps, pendingText);
  if (changedAfterLive !== null) {
    for (const path of skillFilePaths(name, "SKILL.md")) await deps.write(path, "");
    return changedAfterLive;
  }
  const finished = withSkillRecord(record, entry);
  if (!(await deps.write(SKILLS_RECORD_PATH, serializeSkillsRecord(finished)))) {
    return failed("write-failed");
  }
  // The skill is approved again either way; a copy left in quarantine is only clutter.
  for (const file of kept) {
    const path = quarantineFilePath(name, file);
    if (await readText(deps, path)) await deps.write(path, "");
  }
  return { ok: true };
}

/**
 * Empties every file in both skills folders and the quarantine copies, then drops the deny rules
 * and record. Nothing is written until both folders list in full and nothing written links out;
 * the record and rules stay while any manifest has text, so the next send stays blocked.
 * The server has no delete, so emptied folders stay.
 */
export function removeGitHubSkill(deps: OwnFolderDeps, name: string): Promise<SkillActionResult> {
  return inBotQueue(deps.queueKey, () => remove(deps, name));
}

async function remove(deps: OwnFolderDeps, name: string): Promise<SkillActionResult> {
  const recordText = await readText(deps, SKILLS_RECORD_PATH);
  if (recordText === undefined) return failed("read-failed");
  const record = parseSkillsRecordForWrite(recordText);
  if (record === null) return failed("bad-record");
  const skill = record.skills.find((entry) => entry.name === name);
  // A hand-made skill has no record entry, so Claude's settings never stand in its way.
  if (skill === undefined) return { ok: true, handMade: true };
  let settings: string | null = null;
  if (skill.denyRulesAdded.length > 0) {
    const settingsText = await readText(deps, BOT_CLAUDE_SETTINGS_PATH);
    if (settingsText === undefined) return failed("read-failed");
    settings = settingsWithoutDenyRules(settingsText, skill.denyRulesAdded);
    if (settings === null) return failed("bad-settings");
  }

  const targets: string[] = [];
  const uncleared: string[] = [];
  const checks: FolderCheck[] = [];
  for (const folder of skillFolders(name)) {
    const listed = await listSkillFolder(deps, deps.listEntries, folder);
    if (!listed.complete) return failed("read-failed");
    const paths: string[] = [];
    for (const path of listed.files) {
      const text = await readText(deps, `${folder}/${path}`);
      if (text === undefined) uncleared.push(`${folder}/${path}`);
      else if (text) paths.push(path);
    }
    checks.push(await checkOwnFolder(deps, folder, paths));
    targets.push(...paths.map((path) => `${folder}/${path}`));
  }
  if (uncleared.length > 0) return { ok: false, error: "uncleared", paths: uncleared.toSorted() };
  const kept: string[] = [];
  for (const entry of skill.quarantine?.files ?? []) {
    const text = await readText(deps, quarantineFilePath(name, entry));
    if (text === undefined) return failed("read-failed");
    if (text) kept.push(entry);
  }
  const checked = combineFolderChecks([
    ...checks,
    await checkOwnFolder(deps, skillQuarantineFolder(name), kept.map(quarantineFileName)),
  ]);
  if (!checked.ok) return checked.error === "linked" ? checked : failed("read-failed");
  const changedBefore = await recordChanged(deps, recordText);
  if (changedBefore !== null) return changedBefore;

  // Manifests first so the skill stops loading; the record goes last so a failure can be retried.
  const ordered = targets.toSorted(
    (left, right) => Number(isManifest(right)) - Number(isManifest(left)),
  );
  for (const path of ordered) {
    if (!(await deps.write(path, ""))) return failed("write-failed");
  }
  if (await hasLiveManifest(deps, name)) return failed("write-failed");
  for (const entry of kept) {
    if (!(await deps.write(quarantineFilePath(name, entry), ""))) return failed("write-failed");
  }
  const changed = await recordChanged(deps, recordText);
  if (changed !== null) return changed;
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

export type SkillsRecordResetResult =
  | { readonly ok: true; readonly savedAs: string | null }
  | { readonly ok: false; readonly error: "read-failed" | "write-failed" };

/** The first of `.bot/skills.broken.json`, `.bot/skills.broken-2.json`, … that is not there. */
async function freeBrokenRecordPath(deps: BotFileDeps): Promise<string | undefined> {
  for (let index = 1; index <= 100; index += 1) {
    const path = `.bot/skills.broken${index === 1 ? "" : `-${index}`}.json`;
    const text = await readText(deps, path);
    if (text === undefined) return undefined;
    if (text === null) return path;
  }
  return undefined;
}

/**
 * Starts `.bot/skills.json` over as an empty list when it is not a skills list, after saving the
 * broken file under a free name. A record that reads fine is left as it is (`savedAs: null`).
 */
export function resetSkillsRecord(deps: BotFileDeps): Promise<SkillsRecordResetResult> {
  return inBotQueue(deps.queueKey, async (): Promise<SkillsRecordResetResult> => {
    const recordText = await readText(deps, SKILLS_RECORD_PATH);
    if (recordText === undefined) return { ok: false, error: "read-failed" };
    if (recordText === null || parseSkillsRecordForWrite(recordText) !== null) {
      return { ok: true, savedAs: null };
    }
    const savedAs = await freeBrokenRecordPath(deps);
    if (savedAs === undefined) return { ok: false, error: "read-failed" };
    if (!(await deps.write(savedAs, recordText))) return { ok: false, error: "write-failed" };
    if (
      !(await deps.write(SKILLS_RECORD_PATH, serializeSkillsRecord({ version: 1, skills: [] })))
    ) {
      return { ok: false, error: "write-failed" };
    }
    return { ok: true, savedAs };
  });
}
