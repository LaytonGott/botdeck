/**
 * What a bot's folder holds, sorted for the Environment card: skills and modes, rules and data,
 * tools and scripts, and the read-only files that belong under Developer. Pure, so the walk and the
 * sorting are tested without a server.
 */

export type EnvironmentGroupId = "skills" | "rules" | "tools";

/** The pages the Settings tab can step into, newest last. */
export type EnvironmentPage =
  | { readonly kind: "group"; readonly group: EnvironmentGroupId }
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "file"; readonly path: string; readonly editable: boolean }
  | { readonly kind: "new-skill" }
  | { readonly kind: "github-skill" };

export interface EnvironmentEntry {
  readonly path: string;
  readonly kind: "file" | "directory";
}

export interface BotEnvironment {
  readonly skills: readonly string[];
  readonly rules: readonly string[];
  readonly tools: readonly string[];
  /** Read-only files shown under Developer: config files and the agent instruction files. */
  readonly developerFiles: readonly string[];
  /** Top-level folders the walk leaves out, browsed one level at a time under Developer. */
  readonly developerFolders: readonly string[];
  /** The walk stopped at its limits, so some files may be missing. */
  readonly truncated: boolean;
}

/** Files sit at most this many folders deep (`a/b/c/file.md` is 4). */
export const MAX_DEPTH = 4;
export const MAX_FILES = 500;
const MAX_DIRECTORIES = 80;

/** Never walked, at any depth, along with every dot folder (.git, .bot, and the template copies in .agents and .claude). */
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".venv", "venv", "__pycache__", "distill"]);
/** Walked lazily under Developer instead: they grow with every run. */
const DEVELOPER_FOLDERS = new Set(["runs", "inbox"]);
const SCRIPT_EXTENSIONS = new Set(["py", "ts", "js", "mjs", "sh", "ps1"]);
const DATA_EXTENSIONS = new Set(["md", "json", "jsonl"]);
const TEXT_EXTENSIONS = new Set([
  "md",
  "txt",
  "json",
  "jsonl",
  "yaml",
  "yml",
  "csv",
  "tsv",
  "toml",
  "ini",
  "xml",
]);
/** Top-level files that are the bot's wiring, not its rules: instructions, memory, manifest, packages. */
const TOP_LEVEL_EXCLUDED = new Set([
  "agents.md",
  "gemini.md",
  "claude.md",
  "memory.md",
  "t3.json",
  "package.json",
]);
const DEVELOPER_DOCS = new Set(["AGENTS.md", "GEMINI.md"]);
/** Agent instruction and memory files, at any depth: never in an editable row. */
const PROTECTED_NAMES = new Set(["agents.md", "gemini.md", "claude.md", "memory.md"]);

/**
 * True for a plain path inside the bot's folder: forward slashes only, no `.`/`..` segments, nothing
 * absolute (no leading slash, no drive letter, no backslash, no leading `~` a shell or server might
 * expand to a home folder).
 */
export function isSafeBotPath(path: string): boolean {
  if (path === "" || path.length > 512 || path.startsWith("~")) return false;
  if (path.includes("\\") || path.includes("\0") || path.startsWith("/")) return false;
  if (/^[a-z]:/i.test(path) || path.includes(":")) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function parentFolder(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

function depthOf(path: string): number {
  return path === "" ? 0 : path.split("/").length;
}

/** Whether the walk reads this folder. `path` is relative to the bot's folder. */
export function shouldWalkDirectory(path: string): boolean {
  if (path === "") return true;
  if (!isSafeBotPath(path) || depthOf(path) >= MAX_DEPTH) return false;
  const segments = path.split("/");
  if (segments.length === 1 && DEVELOPER_FOLDERS.has(segments[0]!)) return false;
  return segments.every(
    (segment) => !segment.startsWith(".") && !SKIPPED_DIRECTORIES.has(segment.toLowerCase()),
  );
}

export interface WalkResult {
  readonly files: readonly string[];
  /** Top-level folders seen, walked or not. */
  readonly topFolders: readonly string[];
  readonly truncated: boolean;
}

/**
 * Walks the bot's folder breadth first, a few folders at a time, through `list` (one level per
 * call). Unsafe or out-of-folder paths are dropped. Stops at MAX_FILES files or MAX_DIRECTORIES
 * folders and says so.
 */
export async function walkBotFolder(
  list: (directoryPath: string) => Promise<readonly EnvironmentEntry[]>,
  options: { readonly concurrency?: number; readonly isCancelled?: () => boolean } = {},
): Promise<WalkResult> {
  const files: string[] = [];
  const topFolders: string[] = [];
  const queue: string[] = [""];
  let listed = 0;
  let truncated = false;
  const concurrency = Math.max(1, options.concurrency ?? 4);

  while (queue.length > 0 && !options.isCancelled?.()) {
    // Once the file cap is hit, nothing more could be shown: stop asking the server.
    if (files.length >= MAX_FILES) {
      truncated = true;
      break;
    }
    const batch = queue.splice(0, concurrency);
    const listings = await Promise.all(
      batch.map(async (directoryPath) => ({
        directoryPath,
        entries: await list(directoryPath).catch(() => [] as readonly EnvironmentEntry[]),
      })),
    );
    for (const { directoryPath, entries } of listings) {
      for (const entry of entries) {
        if (!isSafeBotPath(entry.path) || parentFolder(entry.path) !== directoryPath) continue;
        if (entry.kind === "directory") {
          if (directoryPath === "") topFolders.push(entry.path);
          if (!shouldWalkDirectory(entry.path)) continue;
          if (listed >= MAX_DIRECTORIES || files.length >= MAX_FILES) {
            truncated = true;
            continue;
          }
          listed += 1;
          queue.push(entry.path);
        } else if (files.length >= MAX_FILES) {
          truncated = true;
        } else {
          files.push(entry.path);
        }
      }
    }
  }
  return { files, topFolders, truncated };
}

type FileHome = EnvironmentGroupId | "developer" | null;

/** Which part of the drawer a walked file belongs to, or null to leave it out. */
export function classifyBotFile(path: string): FileHome {
  if (!isSafeBotPath(path)) return null;
  const segments = path.split("/");
  const top = segments.length === 1 ? null : segments[0]!.toLowerCase();
  const name = baseName(path);
  const lower = name.toLowerCase();
  const extension = extensionOf(path);

  if (segments.length === 1 && lower === ".mcp.json") return "tools";
  if (segments.some((segment) => segment.startsWith("."))) return null;
  if (PROTECTED_NAMES.has(lower)) {
    // The bot's own top-level CLAUDE.md and MEMORY.md have their own places (Instructions, Bot memory).
    if (segments.length === 1) return DEVELOPER_DOCS.has(name) ? "developer" : null;
    return "developer";
  }
  if (SCRIPT_EXTENSIONS.has(extension) || top === "scripts") return "tools";
  if ((top === "skills" || top === "modes") && extension === "md") return "skills";
  if (extension === "json" && lower.includes("config")) return "developer";
  if ((top === "rules" || top === "data") && TEXT_EXTENSIONS.has(extension)) return "rules";
  if (top === "accounts" && DATA_EXTENSIONS.has(extension)) return "rules";
  if (segments.length === 1) {
    if (
      DATA_EXTENSIONS.has(extension) &&
      !TOP_LEVEL_EXCLUDED.has(lower) &&
      !lower.includes("lock")
    ) {
      return "rules";
    }
  }
  return null;
}

function byPath(left: string, right: string): number {
  const leftFolder = parentFolder(left);
  const rightFolder = parentFolder(right);
  if (leftFolder !== rightFolder) {
    // Loose files in the bot's folder first, then folders in name order.
    if (leftFolder === "") return -1;
    if (rightFolder === "") return 1;
    return leftFolder.localeCompare(rightFolder);
  }
  return baseName(left).localeCompare(baseName(right));
}

/** Sorts a walk into the Environment card's rows and the Developer viewers. */
export function classifyBotEnvironment(walk: WalkResult): BotEnvironment {
  const groups: Record<Exclude<FileHome, null>, string[]> = {
    skills: [],
    rules: [],
    tools: [],
    developer: [],
  };
  const writer = walk.files.includes("xw/xw.py");
  for (const path of walk.files) {
    // Prompt changes go through the five-line editor and approval history.
    if (writer && /^accounts\/(layton|grant)\/(prompt|proposal)\.json$/.test(path)) {
      groups.developer.push(path);
      continue;
    }
    const home = classifyBotFile(path);
    if (home !== null) groups[home].push(path);
  }
  return {
    skills: groups.skills.toSorted(byPath),
    rules: groups.rules.toSorted(byPath),
    tools: groups.tools.toSorted(byPath),
    developerFiles: groups.developer.toSorted(byPath),
    developerFolders: walk.topFolders
      .filter((folder) => DEVELOPER_FOLDERS.has(folder.toLowerCase()))
      .toSorted(),
    truncated: walk.truncated,
  };
}

export interface FolderSection {
  /** The folder, relative to the bot's folder; "" for loose files. */
  readonly folder: string;
  readonly files: readonly string[];
}

/** Groups sorted paths by their folder, keeping the order. */
export function sectionsByFolder(paths: readonly string[]): FolderSection[] {
  const sections: { folder: string; files: string[] }[] = [];
  for (const path of paths) {
    const folder = parentFolder(path);
    const last = sections.at(-1);
    if (last && last.folder === folder) last.files.push(path);
    else sections.push({ folder, files: [path] });
  }
  return sections;
}

export type FileView = "jsonl" | "json" | "text";

export function fileViewOf(path: string): FileView {
  const extension = extensionOf(path);
  return extension === "jsonl" ? "jsonl" : extension === "json" ? "json" : "text";
}

/** The file a new skill called `name` is saved to, or null when the name has no letters or digits. */
export function newSkillPath(name: string): string | null {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug ? `skills/${slug}.md` : null;
}

/** The text as a text box holds it: browsers turn every CRLF into LF. */
export function editableText(contents: string): string {
  return contents.replace(/\r\n/g, "\n");
}

/**
 * Edited text ready to write back over `original`: its CRLF line endings come back, and a trailing
 * newline the file had (or lacked) stays had (or lacked), so a save changes only what was edited.
 */
export function textToSave(edited: string, original: string): string {
  const endsWithNewline = /\n$/.test(original);
  let text = edited.replace(/\r\n/g, "\n");
  if (original !== "") {
    if (endsWithNewline && !text.endsWith("\n")) text += "\n";
    if (!endsWithNewline) text = text.replace(/\n+$/, "");
  }
  return original.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text;
}

/** Rejects JSON or JSON Lines that would no longer parse, with the first bad line for JSON Lines. */
export function dataTextError(path: string, text: string): { readonly line: number | null } | null {
  const view = fileViewOf(path);
  if (view === "json") {
    // An empty .json file is not valid JSON either; only JSON Lines may be empty.
    try {
      JSON.parse(text);
      return null;
    } catch {
      return { line: null };
    }
  }
  if (view === "jsonl") {
    const lines = text.split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (line.trim() === "") continue;
      try {
        JSON.parse(line);
      } catch {
        return { line: index + 1 };
      }
    }
  }
  return null;
}

export interface DataField {
  /** The key, or null for a record that is a bare value. */
  readonly key: string | null;
  readonly value: string;
  /** Nested data, shown as code. */
  readonly code: boolean;
}

export interface DataCard {
  readonly title: string | null;
  readonly fields: readonly DataField[];
}

export interface DataSection {
  readonly title: string | null;
  /** How many records the section holds; more than its cards when capped. */
  readonly total: number;
  readonly cards: readonly DataCard[];
}

export interface DataDocument {
  readonly sections: readonly DataSection[];
  /** JSON Lines lines that did not parse; they show as raw text cards. */
  readonly badLines: number;
}

export const MAX_DATA_CARDS = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPrimitive(value: unknown): boolean {
  return value === null || typeof value !== "object";
}

function fieldOf(key: string | null, value: unknown): DataField {
  if (typeof value === "string") return { key, value, code: false };
  if (isPrimitive(value)) return { key, value: String(value), code: false };
  if (Array.isArray(value) && value.every(isPrimitive)) {
    return { key, value: value.map((item) => String(item)).join(", "), code: false };
  }
  return { key, value: JSON.stringify(value, null, 2), code: true };
}

function cardOf(value: unknown, title: string | null = null): DataCard {
  if (isRecord(value)) {
    return { title, fields: Object.entries(value).map(([key, item]) => fieldOf(key, item)) };
  }
  return { title, fields: [fieldOf(null, value)] };
}

function listSection(title: string | null, items: readonly unknown[]): DataSection {
  return {
    title,
    total: items.length,
    cards: items.slice(0, MAX_DATA_CARDS).map((item) => cardOf(item)),
  };
}

/**
 * Reads JSON (one card per top-level item) or JSON Lines (one card per record) into cards, or null
 * when the text is not data at all. An object's plain values share one card; each list it holds is
 * its own section, and an object of objects becomes one card per entry.
 */
export function readableData(path: string, text: string): DataDocument | null {
  const view = fileViewOf(path);
  if (view === "jsonl") {
    const items: unknown[] = [];
    let badLines = 0;
    for (const line of text.split(/\r?\n/)) {
      if (line.trim() === "") continue;
      try {
        items.push(JSON.parse(line));
      } catch {
        badLines += 1;
        items.push(line);
      }
    }
    return { sections: [listSection(null, items)], badLines };
  }
  if (view !== "json") return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (Array.isArray(value)) return { sections: [listSection(null, value)], badLines: 0 };
  if (!isRecord(value)) return { sections: [listSection(null, [value])], badLines: 0 };

  const plain: [string, unknown][] = [];
  const sections: DataSection[] = [];
  for (const [key, item] of Object.entries(value)) {
    if (Array.isArray(item) && !item.every(isPrimitive)) {
      sections.push(listSection(key, item));
    } else if (isRecord(item) && Object.values(item).length > 0) {
      const entries = Object.entries(item);
      sections.push(
        entries.every(([, child]) => isRecord(child))
          ? {
              title: key,
              total: entries.length,
              cards: entries.slice(0, MAX_DATA_CARDS).map(([name, child]) => cardOf(child, name)),
            }
          : { title: key, total: 1, cards: [cardOf(item)] },
      );
    } else {
      plain.push([key, item]);
    }
  }
  if (plain.length > 0) {
    sections.unshift({ title: null, total: 1, cards: [cardOf(Object.fromEntries(plain))] });
  }
  return { sections, badLines: 0 };
}
