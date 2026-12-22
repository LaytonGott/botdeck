/**
 * Keeps GitHub skills as approved: a skill whose files differ from `.bot/skills.json` is copied to
 * `.bot/skills-quarantine/<name>/` and only its manifests (every SKILL.md in its folders) emptied,
 * so the bot can't load it. Nothing else in the skill folders is written, and a manifest only when
 * it resolves inside its own skill folder: a file there may be a link, and the server has no delete.
 */

import { structuredPatch } from "diff";

import {
  checkOwnFolder,
  inBotQueue,
  type IsInFolder,
  isManifest,
  type ListEntries,
  listSkillFolder,
  readText,
} from "./githubSkillActions";
import type { SkillSourceDeps } from "./githubSkillSource";
import { installedSkillMd } from "./skillChecks";
import {
  type GitHubSkillRecord,
  parseSkillsRecordForWrite,
  parseSkillsRecordStrict,
  type QuarantineCopy,
  quarantineFileName,
  quarantineFilePath,
  serializeSkillsRecord,
  sha256Hex,
  type SkillCopy,
  skillCachePath,
  skillCopies,
  type SkillQuarantine,
  skillQuarantineFolder,
  SKILLS_RECORD_PATH,
  withSkillRecord,
} from "./skillInstall";
import type { BotFileDeps } from "./useSkillSourceDeps";

export interface SkillFolderDeps extends BotFileDeps, Pick<SkillSourceDeps, "readFile"> {
  readonly listEntries: ListEntries;
  readonly isInFolder: IsInFolder;
}

/** A file's text, or null when it is there but can't be read as text inside the bot's folder. */
export type SkillFileText = string | null;

export interface SkillCopyFiles {
  readonly copy: SkillCopy;
  /** Every file found, by path inside the skill folder. An emptied file reads as "". */
  readonly files: ReadonlyMap<string, SkillFileText>;
  /** False when the folder couldn't be listed in full, so files may have gone unseen. */
  readonly complete: boolean;
}

export interface SkillMismatch {
  readonly copy: SkillCopy;
  /** "" for `unchecked`, which is about the folder. */
  readonly path: string;
  readonly kind: "changed" | "added" | "missing" | "unreadable" | "unchecked";
}

/**
 * What differs between one skill folder and the hashes approved for it. An empty file the approved
 * version doesn't have is expected only when an install emptied it (`placeholders`); any other
 * extra file counts, and so does an approved file that is now absent or emptied.
 */
export function compareSkillCopy(
  approved: Readonly<Record<string, string>>,
  found: SkillCopyFiles,
  placeholders: readonly string[] = [],
): SkillMismatch[] {
  const mismatches: SkillMismatch[] = [];
  const add = (path: string, kind: SkillMismatch["kind"]) =>
    mismatches.push({ copy: found.copy, path, kind });
  for (const [path, hash] of Object.entries(approved)) {
    const text = found.files.get(path);
    if (text === undefined) add(path, "missing");
    else if (text === null) add(path, "unreadable");
    else if (sha256Hex(text) !== hash) add(path, text === "" ? "missing" : "changed");
  }
  for (const [path, text] of found.files) {
    if (Object.hasOwn(approved, path)) continue;
    if (text === null) add(path, "unreadable");
    else if (text !== "" || !placeholders.includes(path)) add(path, "added");
  }
  if (!found.complete) add("", "unchecked");
  return mismatches.toSorted((left, right) => left.path.localeCompare(right.path));
}

/** Whether a skill gets quarantined: it is fully installed, not already out, and anything differs. */
export function skillMismatches(
  skill: GitHubSkillRecord,
  copies: readonly SkillCopyFiles[],
): SkillMismatch[] {
  if (skill.installing || skill.quarantine !== undefined) return [];
  return copies.flatMap((copy) => compareSkillCopy(skill.files, copy, skill.placeholders));
}

/** The first candidate whose hash is the approved one. */
function approvedText(hash: string, candidates: readonly SkillFileText[]): string | null {
  for (const text of candidates) {
    if (text !== null && sha256Hex(text) === hash) return text;
  }
  return null;
}

async function readCopy(
  deps: SkillFolderDeps,
  folder: string,
  paths: readonly string[],
): Promise<Map<string, SkillFileText>> {
  const files = new Map<string, SkillFileText>();
  for (let offset = 0; offset < paths.length; offset += 8) {
    await Promise.all(
      paths.slice(offset, offset + 8).map(async (path) => {
        const read = await deps.read(`${folder}/${path}`);
        if (!read.ok || read.readOnly) files.set(path, null);
        else if (read.exists) files.set(path, read.text);
      }),
    );
  }
  return files;
}

/**
 * Reads both copies of a skill: every listed file and every approved one, so a folder that can't
 * be listed still finds its approved files changed or missing.
 */
export async function readSkillCopies(
  deps: SkillFolderDeps,
  skill: GitHubSkillRecord,
): Promise<SkillCopyFiles[]> {
  const approved = Object.keys(skill.files);
  return Promise.all(
    skillCopies(skill.name).map(async ({ copy, folder }) => {
      const listed = await listSkillFolder(deps, deps.listEntries, folder);
      const paths = [...new Set([...approved, ...listed.files])];
      return { copy, files: await readCopy(deps, folder, paths), complete: listed.complete };
    }),
  );
}

/** The approved text of each file, from a copy that still has it or from the clone in the cache. */
async function approvedTexts(
  deps: SkillFolderDeps,
  skill: GitHubSkillRecord,
  copies: readonly SkillCopyFiles[],
  botsFolder: string,
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const cacheDir = skillCachePath(botsFolder, skill.source.owner, skill.source.repo, skill.sha);
  for (const [path, hash] of Object.entries(skill.files)) {
    const local = approvedText(
      hash,
      copies.map((copy) => copy.files.get(path) ?? null),
    );
    if (local !== null) {
      texts.set(path, local);
      continue;
    }
    const repoPath = skill.source.path === "" ? path : `${skill.source.path}/${path}`;
    const cached = await deps.readFile(`${cacheDir}/${repoPath}`).catch(() => null);
    if (!cached?.ok || !cached.exists) continue;
    const variants = [cached.text, cached.text.replace(/\r\n/g, "\n")];
    const fromCache = approvedText(
      hash,
      path === "SKILL.md" ? variants.map(installedSkillMd) : variants,
    );
    if (fromCache !== null) texts.set(path, fromCache);
  }
  return texts;
}

/**
 * Changes the skill's quarantine entry in skills.json; false when it couldn't be written. A record
 * that can't be read, or doesn't parse whole, is never written over.
 */
async function updateQuarantine(
  deps: BotFileDeps,
  name: string,
  change: (current: SkillQuarantine | undefined) => SkillQuarantine,
): Promise<boolean> {
  const text = await readText(deps, SKILLS_RECORD_PATH);
  if (text === undefined || text === null) return false;
  const record = parseSkillsRecordForWrite(text);
  const current = record?.skills.find((entry) => entry.name === name);
  if (record === null || current === undefined) return false;
  const next = withSkillRecord(record, { ...current, quarantine: change(current.quarantine) });
  return deps.write(SKILLS_RECORD_PATH, serializeSkillsRecord(next));
}

/** An empty file an install left on purpose: kept as nothing, since it is expected. */
function isPlaceholder(skill: GitHubSkillRecord, path: string, text: string): boolean {
  return text === "" && (skill.placeholders ?? []).includes(path);
}

interface ManifestsOff {
  /** A manifest still has text, or couldn't be found, read, written or checked. */
  readonly live: boolean;
  /** Quarantine entries this saved. */
  readonly saved: readonly string[];
}

/**
 * Copies texts into the skill's quarantine folder, by entry, and returns the entries saved. None
 * is written unless that folder is the skill's own (see `checkOwnFolder`).
 */
async function saveCopies(
  deps: SkillFolderDeps,
  name: string,
  texts: ReadonlyMap<string, string>,
): Promise<string[]> {
  if (texts.size === 0) return [];
  const own = await checkOwnFolder(
    deps,
    skillQuarantineFolder(name),
    [...texts.keys()].map(quarantineFileName),
  );
  if (!own.ok) return [];
  const saved: string[] = [];
  for (const [entry, text] of texts) {
    if (await deps.write(quarantineFilePath(name, entry), text)) saved.push(entry);
  }
  return saved;
}

/**
 * Empties every manifest in both folders, each only once its text is in the quarantine folder
 * (unless `saved` already holds that same text there), and reads it back to make sure it is empty.
 * Live when a folder can't be listed in full, so a manifest may be unseen, or one can't be emptied.
 */
async function disableManifests(
  deps: SkillFolderDeps,
  name: string,
  saved: ReadonlyMap<string, string>,
): Promise<ManifestsOff> {
  let live = false;
  const newlySaved: string[] = [];
  for (const { copy, folder } of skillCopies(name)) {
    const listed = await listSkillFolder(deps, deps.listEntries, folder);
    if (!listed.complete) live = true;
    const found = new Map<string, string>();
    for (const manifest of new Set(["SKILL.md", ...listed.files.filter(isManifest)])) {
      const text = await readText(deps, `${folder}/${manifest}`);
      if (text === undefined) live = true;
      else if (text) found.set(manifest, text);
    }
    if (found.size === 0) continue;
    if (!(await checkOwnFolder(deps, folder, [...found.keys()])).ok) {
      live = true;
      continue;
    }
    const unsaved = new Map<string, string>(
      [...found]
        .map(([manifest, text]) => [`${copy}/${manifest}`, text] as const)
        .filter(([entry, text]) => saved.get(entry) !== text),
    );
    const copied = await saveCopies(deps, name, unsaved);
    newlySaved.push(...copied);
    for (const manifest of found.keys()) {
      const entry = `${copy}/${manifest}`;
      if (unsaved.has(entry) && !copied.includes(entry)) {
        live = true;
        continue;
      }
      const path = `${folder}/${manifest}`;
      if (!(await deps.write(path, ""))) live = true;
      const after = await readText(deps, path);
      if (after !== null && after !== "") live = true;
    }
  }
  return { live, saved: newlySaved };
}

/**
 * Takes a changed skill out of use. Every readable file of both copies, and the approved text, is
 * copied to the quarantine folder; then the record is marked, and only then are the manifests
 * emptied. A file that can't be read or copied stays where it is and is listed as unsaved, and a
 * manifest is never emptied before its copy is saved. True when the skill is still loadable.
 */
async function quarantine(
  deps: SkillFolderDeps,
  skill: GitHubSkillRecord,
  copies: readonly SkillCopyFiles[],
  approved: ReadonlyMap<string, string>,
  at: string,
): Promise<boolean> {
  const texts = new Map<string, string>();
  const unsaved: string[] = [];
  for (const copy of copies) {
    for (const [path, text] of copy.files) {
      const entry = `${copy.copy}/${path}`;
      if (text === null) unsaved.push(entry);
      else if (!isPlaceholder(skill, path, text)) texts.set(entry, text);
    }
  }
  for (const [path, text] of approved) texts.set(`approved/${path}`, text);
  const saved = await saveCopies(deps, skill.name, texts);
  const kept = new Map(saved.map((entry) => [entry, texts.get(entry)!] as const));
  unsaved.push(...[...texts.keys()].filter((entry) => !kept.has(entry)));
  const entry: SkillQuarantine = {
    at,
    files: [...kept.keys()],
    unsaved: unsaved.filter((path) => !path.startsWith("approved/")),
    incomplete: copies.some((copy) => !copy.complete),
  };
  // Nothing is taken out of use until the record says where it went.
  if (!(await updateQuarantine(deps, skill.name, () => entry))) return true;
  const off = await disableManifests(deps, skill.name, kept);
  if (off.saved.length > 0) await recordSaved(deps, skill.name, off.saved);
  return off.live;
}

/** Adds newly saved quarantine entries to the record; a failure only leaves them out of Review. */
async function recordSaved(deps: BotFileDeps, name: string, saved: readonly string[]) {
  await updateQuarantine(deps, name, (current) => ({
    at: current?.at ?? "",
    files: [...new Set([...(current?.files ?? []), ...saved])],
    unsaved: (current?.unsaved ?? []).filter((entry) => !saved.includes(entry)),
    incomplete: current?.incomplete ?? false,
  }));
}

/**
 * Copies what the quarantine couldn't: an unsaved file that reads now, and every file of a folder
 * that now lists in full, so a file is never taken for deleted because it couldn't be read or
 * copied. One still unreadable stays unsaved; one that is now absent or
 * empty, in a folder listed in full, has nothing left to keep.
 */
async function finishBackup(deps: SkillFolderDeps, skill: GitHubSkillRecord): Promise<void> {
  const gaps = skill.quarantine;
  if (gaps === undefined || (gaps.unsaved.length === 0 && !gaps.incomplete)) return;
  const copies = await readSkillCopies(deps, skill);
  const files = new Set(gaps.files);
  const unsaved = new Set<string>();
  const pending = new Map<string, string>();
  for (const copy of copies) {
    for (const [path, text] of copy.files) {
      const entry = `${copy.copy}/${path}`;
      if (files.has(entry) || !(gaps.incomplete || gaps.unsaved.includes(entry))) continue;
      if (text === null) unsaved.add(entry);
      else if (!isPlaceholder(skill, path, text)) pending.set(entry, text);
    }
  }
  const saved = await saveCopies(deps, skill.name, pending);
  for (const entry of pending.keys()) {
    if (saved.includes(entry)) files.add(entry);
    else unsaved.add(entry);
  }
  for (const entry of gaps.unsaved) {
    const slash = entry.indexOf("/");
    const copy = copies.find((found) => found.copy === entry.slice(0, slash));
    if (copy === undefined || (!copy.complete && !copy.files.has(entry.slice(slash + 1)))) {
      unsaved.add(entry);
    }
  }
  const incomplete = copies.some((copy) => !copy.complete);
  const same =
    files.size === gaps.files.length &&
    unsaved.size === gaps.unsaved.length &&
    incomplete === gaps.incomplete;
  if (same) return;
  await updateQuarantine(deps, skill.name, (current) => ({
    at: current?.at ?? gaps.at,
    files: [...files],
    unsaved: [...unsaved].toSorted(),
    incomplete,
  }));
}

/** A quarantined skill stays unloadable: anything written to a manifest since is saved and emptied. */
async function keepQuarantined(deps: SkillFolderDeps, skill: GitHubSkillRecord): Promise<boolean> {
  await finishBackup(deps, skill);
  const off = await disableManifests(deps, skill.name, new Map());
  if (off.saved.length > 0) await recordSaved(deps, skill.name, off.saved);
  return off.live;
}

/** Whether the skill passed, was taken out of use now, or is still loadable. */
async function checkSkill(
  deps: SkillFolderDeps,
  skill: GitHubSkillRecord,
  botsFolder: string,
  at: string,
): Promise<"approved" | "quarantined" | "live"> {
  if (skill.quarantine !== undefined) {
    return (await keepQuarantined(deps, skill)) ? "live" : "approved";
  }
  if (skill.installing) {
    return (await disableManifests(deps, skill.name, new Map())).live ? "live" : "approved";
  }
  const copies = await readSkillCopies(deps, skill);
  if (skillMismatches(skill, copies).length === 0) return "approved";
  const approved = await approvedTexts(deps, skill, copies, botsFolder);
  return (await quarantine(deps, skill, copies, approved, at)) ? "live" : "quarantined";
}

export interface GitHubSkillsCheck {
  /** Skills taken out of use by this check. */
  readonly quarantined: readonly string[];
  /** Skills that differ from what was approved, or never finished installing, and are still loadable. */
  readonly live: readonly string[];
  /** skills.json couldn't be read or isn't a skills list, so no skill was checked. */
  readonly failed?: true;
}

const NOTHING: GitHubSkillsCheck = { quarantined: [], live: [] };

/** What a check that couldn't read skills.json returns: nothing is known to be safe. */
export const UNCHECKED: GitHubSkillsCheck = { quarantined: [], live: [], failed: true };

/**
 * Quarantines the bot's changed GitHub skills and empties the manifests of unfinished installs. A
 * skill whose check fails part way counts as live; a skills.json that can't be read, is blank, or
 * holds an entry that isn't a skill it can check fails the whole check. Reads skills.json fresh, and again after writing it so its views update.
 */
export function checkGitHubSkills(
  deps: SkillFolderDeps,
  botsFolder: string,
  at: string,
): Promise<GitHubSkillsCheck> {
  return inBotQueue(deps.queueKey, async () => {
    let wroteRecord = false;
    const tracked: SkillFolderDeps = {
      ...deps,
      write: (path, contents) => {
        if (path === SKILLS_RECORD_PATH) wroteRecord = true;
        return deps.write(path, contents);
      },
    };
    const quarantined: string[] = [];
    const live: string[] = [];
    try {
      const text = await readText(deps, SKILLS_RECORD_PATH);
      if (text === null) return NOTHING;
      const record = text === undefined ? null : parseSkillsRecordStrict(text);
      if (record === null) return UNCHECKED;
      if (record.skills.length === 0) return NOTHING;
      for (const skill of record.skills) {
        const outcome = await checkSkill(tracked, skill, botsFolder, at).catch(
          () => "live" as const,
        );
        if (outcome === "live") live.push(skill.name);
        if (outcome === "quarantined") quarantined.push(skill.name);
      }
      return { quarantined, live };
    } finally {
      if (wroteRecord) await deps.read(SKILLS_RECORD_PATH).catch(() => undefined);
    }
  });
}

export interface SkillFileDiff {
  readonly path: string;
  readonly status: "changed" | "added" | "removed";
  readonly added: number;
  readonly removed: number;
  readonly lines: readonly DiffLine[];
}

export interface DiffLine {
  readonly kind: "add" | "remove" | "context" | "gap";
  readonly text: string;
}

/**
 * Line diffs of every file that differs between two versions of a skill, two lines of context. A
 * file only one side has differs even when it is empty.
 */
export function skillFileDiffs(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): SkillFileDiff[] {
  const paths = [...new Set([...before.keys(), ...after.keys()])].toSorted((left, right) =>
    left === "SKILL.md" ? -1 : right === "SKILL.md" ? 1 : left.localeCompare(right),
  );
  return paths.flatMap((path): SkillFileDiff[] => {
    const old = before.get(path) ?? "";
    const next = after.get(path) ?? "";
    if (before.has(path) && after.has(path) && old === next) return [];
    const patch = structuredPatch(path, path, old, next, undefined, undefined, { context: 2 });
    const lines: DiffLine[] = [];
    let added = 0;
    let removed = 0;
    patch.hunks.forEach((hunk, index) => {
      if (index > 0) lines.push({ kind: "gap", text: "" });
      for (const line of hunk.lines) {
        if (line.startsWith("\\")) continue;
        const kind = line[0] === "+" ? "add" : line[0] === "-" ? "remove" : "context";
        if (kind === "add") added += 1;
        if (kind === "remove") removed += 1;
        lines.push({ kind, text: line.slice(1) });
      }
    });
    const status = !before.has(path) ? "added" : !after.has(path) ? "removed" : "changed";
    return [{ path, status, added, removed, lines }];
  });
}

/** A quarantined skill as found, for Review. */
export interface QuarantinedSkill {
  /** The approved text of each file that could be kept. */
  readonly approved: ReadonlyMap<string, string>;
  /** Each copy that differs from what was approved, with its files. */
  readonly changed: readonly { copy: SkillCopy; files: ReadonlyMap<string, string> }[];
  /** Approved files whose text could not be kept or verified, so their diff shows only the new side. */
  readonly approvedMissing: readonly string[];
}

/** Reads a quarantined skill's kept files back. Null when they can't be read. */
export async function readQuarantinedSkill(
  deps: BotFileDeps,
  skill: GitHubSkillRecord,
): Promise<QuarantinedSkill | null> {
  const quarantined = skill.quarantine;
  if (quarantined === undefined) return null;
  const byCopy = new Map<QuarantineCopy, Map<string, string>>([
    ["approved", new Map()],
    ["claude", new Map()],
    ["agents", new Map()],
  ]);
  for (const entry of quarantined.files) {
    const slash = entry.indexOf("/");
    const copy = entry.slice(0, slash) as QuarantineCopy;
    const text = await readText(deps, quarantineFilePath(skill.name, entry));
    if (text === undefined) return null;
    if (text !== null) byCopy.get(copy)?.set(entry.slice(slash + 1), text);
  }
  // The quarantine folder can be written, so an original counts only if it hashes to the approval.
  const approved = new Map(
    [...byCopy.get("approved")!].filter(
      ([path, text]) => Object.hasOwn(skill.files, path) && sha256Hex(text) === skill.files[path],
    ),
  );
  const changed = (["claude", "agents"] as const)
    .map((copy) => ({ copy, files: byCopy.get(copy)! }))
    .filter(
      ({ copy, files }) =>
        compareSkillCopy(skill.files, { copy, files, complete: true }, skill.placeholders).length >
        0,
    );
  const approvedMissing = Object.keys(skill.files).filter((path) => !approved.has(path));
  return { approved, changed, approvedMissing };
}

/** How each changed copy of a quarantined skill differs from the approved text. */
export interface QuarantineDiffs {
  readonly copies: readonly { copy: SkillCopy; diffs: readonly SkillFileDiff[] }[];
  /** Approved files whose text could not be kept or verified, so their diff shows only the new side. */
  readonly approvedMissing: readonly string[];
}

export function quarantineDiffs(kept: QuarantinedSkill): QuarantineDiffs {
  return {
    copies: kept.changed.map(({ copy, files }) => ({
      copy,
      diffs: skillFileDiffs(kept.approved, files),
    })),
    approvedMissing: kept.approvedMissing,
  };
}
