import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { isSafeSkillPath, isValidSkillName } from "./skillChecks";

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
}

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
  };
}

/**
 * Reads `.bot/skills.json`; a missing file is an empty list. Null when the file is there but not a
 * skills list, so a write never replaces something it could not read.
 */
export function parseSkillsRecord(text: string | null): SkillsRecordFile | null {
  if (text === null || text.trim() === "") return { version: 1, skills: [] };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || !Array.isArray(value.skills)) return null;
  return {
    version: 1,
    skills: value.skills.map(asSkillRecord).filter((skill) => skill !== null),
  };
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

/** The cache folder a repository is cloned to, under the bots folder: `.skill-cache/<owner>/<repo>/<sha>`. */
export function skillCachePath(
  botsFolder: string,
  owner: string,
  repo: string,
  sha: string,
): string {
  const separator = /^(?:[a-z]:\\|\\\\)/i.test(botsFolder) ? "\\" : "/";
  return [botsFolder.replace(/[\\/]+$/, ""), ".skill-cache", owner, repo, sha].join(separator);
}
