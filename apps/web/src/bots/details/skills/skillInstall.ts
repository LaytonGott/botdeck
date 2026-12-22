import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { isSafeSkillPath, isValidSkillName } from "./skillChecks";
import { parseStoredSkillCheck, type SkillModelCheck } from "./skillModelCheck";

/**
 * Where an added GitHub skill lands in the bot's folder, how it is recorded in `.bot/skills.json`,
 * and the deny rules that keep the bot from editing it. Pure, apart from hashing.
 */

export const SKILLS_RECORD_PATH = ".bot/skills.json";
export const BOT_CLAUDE_SETTINGS_PATH = ".claude/settings.json";
/** Same mirroring as the bot template: Codex and Gemini read `.agents`, Claude reads `.claude`. */
const SKILL_ROOTS = [".claude/skills", ".agents/skills"] as const;

export interface GitHubSkillRecord {
  readonly name: string;
  readonly source: { readonly owner: string; readonly repo: string; readonly path: string };
  readonly sha: string;
  /** sha256 of each written file, by its path inside the skill folder. */
  readonly files: Readonly<Record<string, string>>;
  readonly scriptsIncluded: boolean;
  readonly approvedAt: string;
  /** The deny rules this install put in `.claude/settings.json`; Remove takes out only these. */
  readonly denyRulesAdded: readonly string[];
  /** Set until every file is written, so Remove or adding it again can finish a broken install. */
  readonly installing: boolean;
  /**
   * Files of this skill that an install emptied because the approved version dropped them. The
   * server can't delete, so these are the only empty files the tamper check expects to find.
   */
  readonly placeholders?: readonly string[];
  /** Set while its files sit in `.bot/skills-quarantine/<name>/` because they changed. */
  readonly quarantine?: SkillQuarantine;
  /** What the model check said when it was added; absent when the check didn't run. */
  readonly modelCheck?: SkillModelCheck;
}

export interface SkillQuarantine {
  readonly at: string;
  /** Files kept in the quarantine folder, as `<copy>/<path>` (see `quarantineFilePath`). */
  readonly files: readonly string[];
  /** Files left in place because they couldn't be read or copied, as `<copy>/<path>`. */
  readonly unsaved: readonly string[];
  /** A folder couldn't be listed in full, so files may be missing from the review. */
  readonly incomplete: boolean;
}

/** Whether a quarantine left files where they were, or couldn't list a folder in full. */
export function hasQuarantineGaps(quarantine: SkillQuarantine | undefined): boolean {
  return quarantine !== undefined && (quarantine.unsaved.length > 0 || quarantine.incomplete);
}

/** Which of the two skill folders a file was in, or `approved` for the text that was approved. */
export type QuarantineCopy = SkillCopy | "approved";
export type SkillCopy = "claude" | "agents";

export const SKILLS_QUARANTINE_PATH = ".bot/skills-quarantine";

export interface SkillsRecordFile {
  readonly version: 1;
  readonly skills: readonly GitHubSkillRecord[];
}

/** The folders a skill called `name` is written to, relative to the bot's folder. */
export function skillFolders(name: string): string[] {
  return SKILL_ROOTS.map((root) => `${root}/${name}`);
}

export function skillFilePaths(name: string, path: string): string[] {
  return skillFolders(name).map((folder) => `${folder}/${path}`);
}

/** Both skill folders, named the way the quarantine folder keeps them apart. */
export function skillCopies(name: string): { copy: SkillCopy; folder: string }[] {
  const [claude, agents] = skillFolders(name);
  return [
    { copy: "claude", folder: claude! },
    { copy: "agents", folder: agents! },
  ];
}

export function skillQuarantineFolder(name: string): string {
  return `${SKILLS_QUARANTINE_PATH}/${name}`;
}

/**
 * A kept file's name in the quarantine folder. No copy is ever named SKILL.md, so wherever that
 * folder resolves, even through a linked parent into a skills folder, nothing in it loads.
 */
export function quarantineFileName(entry: string): string {
  return `${entry}.quarantined`;
}

export function quarantineFilePath(name: string, entry: string): string {
  return `${skillQuarantineFolder(name)}/${quarantineFileName(entry)}`;
}

const QUARANTINE_ENTRY = /^(?:claude|agents|approved)\//;

function quarantineEntries(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is string =>
          typeof entry === "string" && QUARANTINE_ENTRY.test(entry) && isSafeSkillPath(entry),
      )
    : [];
}

function asQuarantine(value: unknown): SkillQuarantine | undefined {
  if (!isRecord(value) || !Array.isArray(value.files)) return undefined;
  return {
    at: typeof value.at === "string" ? value.at : "",
    files: quarantineEntries(value.files),
    unsaved: quarantineEntries(value.unsaved),
    incomplete: value.incomplete === true,
  };
}

function asPlaceholders(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((path): path is string => typeof path === "string" && isSafeSkillPath(path))
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The bot can write skills.json, so an entry is trusted only as far as it can be checked: a valid
 * skill name, plain file paths inside the skill folder, and deny rules that this skill's install
 * could have added. Anything else would let Remove empty other files or drop other restrictions.
 */
function asSkillRecord(value: unknown): GitHubSkillRecord | null {
  if (
    !isRecord(value) ||
    typeof value.name !== "string" ||
    !isValidSkillName(value.name) ||
    typeof value.sha !== "string"
  ) {
    return null;
  }
  const added: unknown = value.denyRulesAdded;
  const source = value.source;
  if (
    !isRecord(source) ||
    typeof source.owner !== "string" ||
    typeof source.repo !== "string" ||
    typeof source.path !== "string"
  ) {
    return null;
  }
  const files = isRecord(value.files)
    ? Object.fromEntries(
        Object.entries(value.files).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === "string" && isSafeSkillPath(entry[0]),
        ),
      )
    : {};
  const quarantine = asQuarantine(value.quarantine);
  const placeholders = asPlaceholders(value.placeholders);
  const modelCheck = parseStoredSkillCheck(value.modelCheck);
  return {
    name: value.name,
    source: { owner: source.owner, repo: source.repo, path: source.path },
    sha: value.sha,
    files,
    scriptsIncluded: value.scriptsIncluded === true,
    approvedAt: typeof value.approvedAt === "string" ? value.approvedAt : "",
    denyRulesAdded: Array.isArray(added)
      ? skillDenyRules(value.name).filter((rule) => added.includes(rule))
      : [],
    installing: value.installing === true,
    ...(placeholders.length > 0 ? { placeholders } : {}),
    ...(quarantine ? { quarantine } : {}),
    ...(modelCheck === null ? {} : { modelCheck }),
  };
}

/**
 * Reads `.bot/skills.json`; a missing file is an empty list. Null when the file is there but not a
 * skills list, so a write never replaces something it could not read.
 */
export function parseSkillsRecord(text: string | null): SkillsRecordFile | null {
  if (text === null || text.trim() === "") return { version: 1, skills: [] };
  return readSkillsRecord(text)?.record ?? null;
}

/**
 * For the tamper check, which must not pass a skill it can't see: null also when the file is
 * blank, two entries share a name, or an entry, or any file, rule or quarantine entry in it,
 * would be dropped by `parseSkillsRecord`.
 */
export function parseSkillsRecordStrict(text: string): SkillsRecordFile | null {
  const read = text.trim() === "" ? null : readSkillsRecord(text);
  if (read === null || read.exact !== read.total) return null;
  const names = new Set(read.record.skills.map((skill) => skill.name));
  return names.size === read.record.skills.length ? read.record : null;
}

/**
 * For any change written back to skills.json: a record that isn't there starts empty, but a blank
 * one, or one with an entry that doesn't read as a skill, is refused, since writing the parsed
 * list back would drop that entry and the tamper check that blocks on it.
 */
export function parseSkillsRecordForWrite(text: string | null): SkillsRecordFile | null {
  return text === null ? { version: 1, skills: [] } : parseSkillsRecordStrict(text);
}

function arrayLength(value: unknown): number | undefined {
  return Array.isArray(value) ? value.length : undefined;
}

/** Absent, or there with the type it is written with. */
function absentOr(value: unknown, type: "string" | "boolean"): boolean {
  return value === undefined || typeof value === type;
}

/** Absent, or a list of exactly `kept` entries, so none was dropped. */
function absentOrList(value: unknown, kept: number): boolean {
  return value === undefined || arrayLength(value) === kept;
}

/**
 * Whether parsing kept everything the entry holds, so writing it back loses nothing: no file,
 * rule, placeholder or quarantine entry dropped, and no field of the wrong type read as its default.
 */
function keepsEverything(value: unknown, skill: GitHubSkillRecord): boolean {
  if (!isRecord(value) || !isRecord(value.files)) return false;
  const { quarantine } = value;
  const kept = skill.quarantine;
  return (
    Object.keys(value.files).length === Object.keys(skill.files).length &&
    absentOr(value.installing, "boolean") &&
    absentOr(value.scriptsIncluded, "boolean") &&
    absentOr(value.approvedAt, "string") &&
    absentOrList(value.placeholders, (skill.placeholders ?? []).length) &&
    absentOrList(value.denyRulesAdded, skill.denyRulesAdded.length) &&
    (quarantine === undefined ||
      (kept !== undefined &&
        isRecord(quarantine) &&
        arrayLength(quarantine.files) === kept.files.length &&
        absentOrList(quarantine.unsaved, kept.unsaved.length) &&
        absentOr(quarantine.incomplete, "boolean") &&
        absentOr(quarantine.at, "string")))
  );
}

function readSkillsRecord(
  text: string,
): { total: number; exact: number; record: SkillsRecordFile } | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || !Array.isArray(value.skills)) return null;
  const skills: GitHubSkillRecord[] = [];
  let exact = 0;
  for (const entry of value.skills) {
    const skill = asSkillRecord(entry);
    if (skill === null) continue;
    skills.push(skill);
    if (keepsEverything(entry, skill)) exact += 1;
  }
  return { total: value.skills.length, exact, record: { version: 1, skills } };
}

export function serializeSkillsRecord(record: SkillsRecordFile): string {
  const skills = record.skills.map(({ installing, ...skill }) =>
    installing ? { ...skill, installing } : skill,
  );
  return `${JSON.stringify({ version: record.version, skills }, null, 2)}\n`;
}

export function withSkillRecord(
  record: SkillsRecordFile,
  skill: GitHubSkillRecord,
): SkillsRecordFile {
  return {
    version: 1,
    skills: [...record.skills.filter((entry) => entry.name !== skill.name), skill],
  };
}

export function withoutSkillRecord(record: SkillsRecordFile, name: string): SkillsRecordFile {
  return { version: 1, skills: record.skills.filter((entry) => entry.name !== name) };
}

/** Claude Code permission rules that stop the bot editing an installed skill. */
export function skillDenyRules(name: string): string[] {
  return skillFolders(name).flatMap((folder) => [`Edit(${folder}/**)`, `Write(${folder}/**)`]);
}

function parseSettings(text: string | null): Record<string, unknown> | null {
  if (text === null || text.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function withDeny(settings: Record<string, unknown>, deny: readonly string[]): string {
  const permissions = isRecord(settings.permissions) ? settings.permissions : {};
  const { deny: _previous, ...otherPermissions } = permissions;
  const nextPermissions = deny.length > 0 ? { ...permissions, deny } : otherPermissions;
  const { permissions: _current, ...rest } = settings;
  // An emptied list goes, and so does a permissions block left with nothing in it.
  const next =
    Object.keys(nextPermissions).length > 0 ? { ...settings, permissions: nextPermissions } : rest;
  return `${JSON.stringify(next, null, 2)}\n`;
}

function denyListOf(settings: Record<string, unknown>): string[] {
  const permissions = settings.permissions;
  if (!isRecord(permissions) || !Array.isArray(permissions.deny)) return [];
  return permissions.deny.filter((rule): rule is string => typeof rule === "string");
}

/** The skill's deny rules not yet in `.claude/settings.json`; null when it is not a JSON object. */
export function missingSkillDenyRules(text: string | null, name: string): string[] | null {
  const settings = parseSettings(text);
  if (settings === null) return null;
  const deny = denyListOf(settings);
  return skillDenyRules(name).filter((rule) => !deny.includes(rule));
}

/**
 * `.claude/settings.json` with `rules` added to the deny list, every other key kept. Null when the
 * file is not a JSON object, so it is never overwritten.
 */
export function settingsWithDenyRules(
  text: string | null,
  rules: readonly string[],
): string | null {
  const settings = parseSettings(text);
  if (settings === null) return null;
  const deny = denyListOf(settings);
  return withDeny(settings, [...deny, ...rules.filter((rule) => !deny.includes(rule))]);
}

/** `.claude/settings.json` with `rules` taken back out of the deny list. Null when it is not JSON. */
export function settingsWithoutDenyRules(
  text: string | null,
  rules: readonly string[],
): string | null {
  const settings = parseSettings(text);
  if (settings === null) return null;
  const remove = new Set(rules);
  return withDeny(
    settings,
    denyListOf(settings).filter((rule) => !remove.has(rule)),
  );
}

/** Pure JavaScript: Web Crypto is missing on a plain-HTTP LAN page. */
export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

function pathSeparator(botsFolder: string): string {
  return /^(?:[a-z]:\\|\\\\)/i.test(botsFolder) ? "\\" : "/";
}

/** The folder every cloned repository sits under: `.skill-cache` in the bots folder. */
export function skillCacheRoot(botsFolder: string): string {
  return [botsFolder.replace(/[\\/]+$/, ""), ".skill-cache"].join(pathSeparator(botsFolder));
}

/** The cache folder a repository is cloned to, under the bots folder: `.skill-cache/<owner>/<repo>/<sha>`. */
export function skillCachePath(
  botsFolder: string,
  owner: string,
  repo: string,
  sha: string,
): string {
  return [skillCacheRoot(botsFolder), owner, repo, sha].join(pathSeparator(botsFolder));
}
