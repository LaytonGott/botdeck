/**
 * A bot's skills: one SKILL.md per skill, kept in two copies with the same text (`.agents/skills`
 * for Codex and Gemini, `.claude/skills` for Claude). Pure, apart from the folder it is handed,
 * so every step is tested without a server.
 */

import type { ProjectEntry } from "@t3tools/contracts";
import { baseName } from "../environment/botEnvironment";
import { skillFilePaths } from "../skills/skillInstall";
import { type SkillInstallFile, isSafeSkillPath, isValidSkillName } from "../skills/skillChecks";
import type { FileReadResult } from "../skills/githubSkillSource";

/** The bot's own protocol skill comes with every bot and stays. */
export const PROTECTED_SKILLS: ReadonlySet<string> = new Set(["bot-protocol", "make-template"]);

const SKILL_ROOTS = [".agents/skills", ".claude/skills"] as const;

/** One bot's folder, as the Knowledge cards and createBot read and write it. */
export interface BotFolder {
  /** Calls with the same key run one at a time, since each reads, changes and writes a file. */
  readonly queueKey: string;
  readonly read: (relativePath: string) => Promise<FileReadResult>;
  /** False when the write failed. */
  readonly write: (relativePath: string, contents: string) => Promise<boolean>;
  /** Immediate children with paths relative to the bot root, or null for an incomplete listing. */
  readonly listEntries: (relativePath: string) => Promise<readonly ProjectEntry[] | null>;
  /**
   * Whether `path` below `folder` is a file that, links followed, is still inside `folder`; false
   * when that can't be told.
   */
  readonly isInFolder: (folder: string, path: string) => Promise<boolean>;
}

export interface BotSkill {
  /** The skill's folder name, which is also the name in its SKILL.md. */
  readonly name: string;
  readonly description: string;
  /** The whole SKILL.md, as copied into another bot. */
  readonly text: string;
  /** Only one copy has its SKILL.md: an add that stopped part way, which adding again finishes. */
  readonly partial?: boolean;
}

export type SkillChangeError =
  | "bad-name"
  | "taken"
  | "protected"
  | "read-failed"
  | "write-failed"
  | "unverified"
  | "bad-record"
  | "bad-settings";

export type UncopyableFiles = {
  readonly ok: false;
  readonly error: "unsupported-files";
  readonly files: readonly string[];
};
export type SkillChangeResult =
  | UncopyableFiles
  | { readonly ok: true }
  | { readonly ok: false; readonly error: SkillChangeError }
  | { readonly ok: false; readonly error: "needs-review"; readonly files: readonly string[] }
  /** Files it would have written resolve elsewhere, by path in the bot's folder. */
  | { readonly ok: false; readonly error: "linked"; readonly files: readonly string[] };

export function skillMdPaths(name: string): string[] {
  return SKILL_ROOTS.map((root) => `${root}/${name}/SKILL.md`);
}

const queues = new Map<string, Promise<unknown>>();

/** Runs `task` after every earlier task with the same key has settled. */
export function inFolderQueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(task);
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

function unquote(value: string): string {
  const text = value.trim();
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === "string") return parsed;
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) {
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return text;
}

/** The `name` and `description` in a SKILL.md's frontmatter, folded and block values joined. */
export function skillFrontmatter(text: string): { name: string | null; description: string } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { name: null, description: "" };
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  const body = lines.slice(1, end === -1 ? lines.length : end);
  const fields = new Map<string, string>();
  for (let index = 0; index < body.length; index += 1) {
    const match = /^([A-Za-z_][\w-]*):(.*)$/.exec(body[index]!);
    if (!match) continue;
    const [, key, rest] = match as unknown as [string, string, string];
    let value = rest.trim();
    if (/^[>|][-+]?$/.test(value)) {
      const block: string[] = [];
      while (index + 1 < body.length && /^(\s|$)/.test(body[index + 1]!)) {
        index += 1;
        block.push(body[index]!.trim());
      }
      value = block.filter(Boolean).join(" ");
    } else {
      value = unquote(value);
    }
    fields.set(key, value);
  }
  const name = fields.get("name")?.trim();
  return { name: name ? name : null, description: fields.get("description")?.trim() ?? "" };
}

/** A YAML value on one line: plain when that reads back the same, else double quoted. */
function yamlValue(value: string): string {
  const plain =
    value !== "" &&
    !/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(value) &&
    !/:(\s|$)|\s#|\s$/.test(value) &&
    !/^(true|false|null|yes|no|on|off|~|[-+]?\d[\d.e+-]*)$/i.test(value);
  return plain ? value : JSON.stringify(value);
}

/** One line: line breaks and runs of spaces become one space. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** A new SKILL.md: frontmatter with the name and a one-line description, then the text. */
export function skillMdText(input: { name: string; description: string; body: string }): string {
  const body = input.body.replace(/\r\n/g, "\n").trim();
  return [
    "---",
    `name: ${input.name}`,
    `description: ${yamlValue(oneLine(input.description))}`,
    "---",
    "",
    body ? `${body}\n` : "",
  ].join("\n");
}

/** A skill name from what someone typed: lowercase letters, digits and single dashes. */
export function skillNameFrom(typed: string): string {
  return typed
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");
}

export async function readText(
  folder: BotFolder,
  path: string,
): Promise<string | null | undefined> {
  const read = await folder.read(path);
  if (!read.ok) return undefined;
  return read.exists ? read.text : null;
}

/**
 * The skill's text from its first copy that has any, and whether the other copy lacks one; null
 * when both are missing or emptied.
 */
async function readSkill(
  folder: BotFolder,
  name: string,
): Promise<{ text: string; partial: boolean } | null | undefined> {
  const texts = await Promise.all(skillMdPaths(name).map((path) => readText(folder, path)));
  const live = texts.filter((text): text is string => !!text && text.trim() !== "");
  if (live.length === 0) return texts.includes(undefined) ? undefined : null;
  return { text: live[0]!, partial: live.length === 1 && !texts.includes(undefined) };
}

/**
 * Every skill in the bot's folder, by name, from either copy. A removed skill leaves an emptied
 * SKILL.md behind (the server cannot delete files), so an empty one is no skill. Null when
 * neither skills folder could be listed: an older bot may lack one of them, but not both.
 */
export async function listBotSkills(folder: BotFolder): Promise<BotSkill[] | null> {
  const listed = await Promise.all(SKILL_ROOTS.map((root) => folder.listEntries(root)));
  if (listed.every((names) => names === null)) return null;
  const names = [
    ...new Set(
      listed.flatMap(
        (entries) =>
          entries
            ?.filter((entry) => entry.kind === "directory")
            .map((entry) => baseName(entry.path)) ?? [],
      ),
    ),
  ].filter(isValidSkillName);
  const skills = await Promise.all(
    names.map(async (name): Promise<BotSkill | null | undefined> => {
      const read = await readSkill(folder, name);
      if (read === null || read === undefined) return read;
      const { text, partial } = read;
      return {
        name,
        description: skillFrontmatter(text).description,
        text,
        ...(partial ? { partial } : {}),
      };
    }),
  );
  if (skills.includes(undefined)) return null;
  return skills
    .filter((skill): skill is BotSkill => !!skill)
    .toSorted(
      (left, right) =>
        Number(PROTECTED_SKILLS.has(right.name)) - Number(PROTECTED_SKILLS.has(left.name)) ||
        left.name.localeCompare(right.name),
    );
}

export const failed = (error: SkillChangeError): SkillChangeResult => ({
  ok: false,
  error,
});

/**
 * The files an add still has to write, companions first. A SKILL.md already there that matches
 * exactly is an add that stopped part way: then every file must be missing or the same on both
 * sides, and only missing ones are written. With no SKILL.md yet, a removed skill's leftovers go.
 */
async function pendingSkillWrites(
  folder: BotFolder,
  name: string,
  text: string,
  companions: readonly SkillInstallFile[],
): Promise<{ path: string; text: string }[] | "taken" | "read-failed"> {
  const manifests: { path: string; text: string }[] = [];
  let resuming = false;
  for (const path of skillMdPaths(name)) {
    const existing = await readText(folder, path);
    if (existing === undefined) return "read-failed";
    // An emptied SKILL.md is a removed skill, so it counts as missing.
    if (existing === null || existing.trim() === "") manifests.push({ path, text });
    else if (existing !== text) return "taken";
    else resuming = true;
  }
  if (manifests.length === 0) return "taken";
  const files: { path: string; text: string }[] = [];
  for (const file of companions) {
    for (const path of skillFilePaths(name, file.path)) {
      if (!resuming) {
        files.push({ path, text: file.text });
        continue;
      }
      const existing = await readText(folder, path);
      if (existing === undefined) return "read-failed";
      if (existing === null) files.push({ path, text: file.text });
      else if (existing !== file.text) return "taken";
    }
  }
  return [...files, ...manifests];
}

/** Writes a skill's text to both copies, unless a skill with that name is already there. */
export function addBotSkill(
  folder: BotFolder,
  name: string,
  text: string,
  companions: readonly SkillInstallFile[] = [],
): Promise<SkillChangeResult> {
  return inFolderQueue(folder.queueKey, async () => {
    if (!isValidSkillName(name)) return failed("bad-name");
    if (companions.some((file) => !isSafeSkillPath(file.path))) return failed("unverified");
    const writes = await pendingSkillWrites(folder, name, text, companions);
    if (typeof writes === "string") return failed(writes);
    for (const write of writes) {
      if (!(await folder.write(write.path, write.text))) return failed("write-failed");
    }
    return { ok: true };
  });
}

/**
 * Takes a skill out of both copies. The server has no delete, so each SKILL.md is emptied, which
 * no agent loads as a skill.
 */
export function removeBotSkill(folder: BotFolder, name: string): Promise<SkillChangeResult> {
  return inFolderQueue(folder.queueKey, async () => {
    if (PROTECTED_SKILLS.has(name)) return failed("protected");
    if (!isValidSkillName(name)) return failed("bad-name");
    for (const path of skillMdPaths(name)) {
      const text = await readText(folder, path);
      if (text === undefined) return failed("read-failed");
      if (text !== null && !(await folder.write(path, ""))) return failed("write-failed");
    }
    return { ok: true };
  });
}

/** A skill found in one of the bots, with every bot that has it. */
export interface YourSkill extends BotSkill {
  readonly botNames: readonly string[];
  /** The first bot that has it, which a copy is taken from. */
  readonly folder: BotFolder;
}

/**
 * The skills across all the bots, one per name: the first bot's copy, and which bots have it.
 * A bot whose skills could not be read is left out.
 */
export async function collectYourSkills(
  bots: readonly { readonly name: string; readonly folder: BotFolder }[],
): Promise<YourSkill[]> {
  const listed = await Promise.all(bots.map(({ folder }) => listBotSkills(folder)));
  const byName = new Map<string, { skill: BotSkill; botNames: string[]; folder: BotFolder }>();
  listed.forEach((skills, index) => {
    const bot = bots[index]!;
    for (const skill of skills ?? []) {
      const entry = byName.get(skill.name);
      if (entry) entry.botNames.push(bot.name);
      else byName.set(skill.name, { skill, botNames: [bot.name], folder: bot.folder });
    }
  });
  return [...byName.values()]
    .map(({ skill, botNames, folder }) => ({ ...skill, botNames, folder }))
    .toSorted((left, right) => left.name.localeCompare(right.name));
}
