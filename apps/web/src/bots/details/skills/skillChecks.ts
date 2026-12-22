/**
 * The safety checks a GitHub skill passes before it is added to a bot. Pure: the files come in
 * already listed (with their git modes) and read, and a review comes out.
 */

import { isTrustedSkillOwner } from "./trustedOwners";

const MAX_SKILL_FILE_BYTES = 200 * 1024;
export const MAX_SKILL_BYTES = 2 * 1024 * 1024;
export const MAX_SKILL_FILES = 200;

/** One entry of the skill folder, as git lists it. */
export interface SkillSourceEntry {
  /** Relative to the skill folder, with forward slashes. */
  readonly path: string;
  readonly kind: "file" | "symlink" | "submodule";
  readonly size: number;
}

export type SkillReadResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: "binary" | "unreadable" };

export type SkillBlockCode =
  | "symlink"
  | "submodule"
  | "lfs"
  | "unsafe-path"
  | "binary"
  | "invisible-text"
  | "file-too-large"
  | "skill-too-large"
  | "too-many-files"
  | "no-skill-md"
  | "no-name"
  | "bad-name"
  | "unreadable"
  | "case-collision"
  | "nested-skill-md"
  | "runs-on-load";

export type SkillWarningCode =
  | "html-comment"
  | "encoded-blob"
  | "risky-command"
  | "secret"
  | "outside-link"
  | "remote-image";

export type SkillDropReason = "script" | "image";

export interface SkillIssue<Code extends string> {
  readonly code: Code;
  /** Relative to the skill folder; null when the whole skill is meant. */
  readonly file: string | null;
  readonly line: number | null;
  /** What matched: a command, a domain, a code point. Never translated. */
  readonly detail: string;
}

export interface SkillInstallFile {
  readonly path: string;
  readonly text: string;
}

export interface SkillReview {
  readonly name: string | null;
  readonly description: string | null;
  /** SKILL.md as it will be written, or null when there is none. */
  readonly skillMd: string | null;
  readonly blocks: readonly SkillIssue<SkillBlockCode>[];
  readonly warnings: readonly SkillIssue<SkillWarningCode>[];
  readonly dropped: readonly { readonly path: string; readonly reason: SkillDropReason }[];
  /** Frontmatter keys taken out of SKILL.md. */
  readonly strippedKeys: readonly string[];
  readonly install: readonly SkillInstallFile[];
  readonly trusted: boolean;
  /** The skill holds scripts or other files only "Include scripts" would keep. */
  readonly hasScripts: boolean;
  /** Scripts are kept: the owner is trusted and the box is ticked. */
  readonly scriptsIncluded: boolean;
}

export interface SkillReviewInput {
  readonly owner: string;
  readonly entries: readonly SkillSourceEntry[];
  /** Contents of the files that were read, by path. */
  readonly reads: ReadonlyMap<string, SkillReadResult>;
  /** The skill folder in the repository ("" for the root). */
  readonly folder: string;
  /** `filter=lfs` rules from the repository's `.gitattributes` files. */
  readonly lfsRules: readonly LfsRule[];
  readonly includeScripts: boolean;
  readonly allowedDomains: readonly string[];
  /** Blocks found in the repository around the skill, such as a linked `.gitattributes`. */
  readonly sourceBlocks?: readonly SkillIssue<SkillBlockCode>[];
}

const KEPT_TEXT = new Set(["md", "txt", "svg"]);
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const EXECUTABLES = new Set(["exe", "dll", "so", "dylib", "jar", "wasm", "zip", "msi"]);
const SKILL_NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const LFS_POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1/;
/** Git LFS pointer files are always under 1 KB; a file this small may be one whatever its name. */
const LFS_POINTER_MAX_BYTES = 1024;

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

type EntryRole = "text" | "image" | "script" | "executable";

/** How a file is treated by extension alone. */
function entryRole(path: string): EntryRole {
  const extension = extensionOf(path);
  if (KEPT_TEXT.has(extension)) return "text";
  if (IMAGES.has(extension)) return "image";
  if (EXECUTABLES.has(extension)) return "executable";
  return "script";
}

/**
 * Whether a file of the skill has to be read for the review: text and scripts, and images small
 * enough to be a Git LFS pointer. Never executables.
 */
export function needsRead(entry: SkillSourceEntry): boolean {
  if (entry.kind !== "file" || entry.size > MAX_SKILL_FILE_BYTES) return false;
  const role = entryRole(entry.path);
  if (role === "image") return entry.size <= LFS_POINTER_MAX_BYTES;
  return role === "text" || role === "script";
}

function hasHiddenCharacter(path: string): boolean {
  return Array.from(path).some((char) => {
    const code = char.codePointAt(0)!;
    return (
      code < 0x20 ||
      code === 0x7f ||
      ALWAYS_HIDDEN.has(code) ||
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x2060 && code <= 0x2064) ||
      code === 0xfeff ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      (code >= 0xe0000 && code <= 0xe007f)
    );
  });
}

/**
 * A plain relative path: no `..`, nothing absolute, no backslashes, colons or hidden characters,
 * and no segment that hides text the way file contents can (such as a run of variation selectors).
 */
export function isSafeSkillPath(path: string): boolean {
  if (path === "" || path.length > 300) return false;
  if (path.startsWith("/") || path.startsWith("~") || /^[a-z]:/i.test(path)) return false;
  if (path.includes("\\") || path.includes(":") || hasHiddenCharacter(path)) return false;
  return path
    .split("/")
    .every(
      (segment) =>
        segment !== "" &&
        segment !== "." &&
        segment !== ".." &&
        findInvisibleText(segment).length === 0,
    );
}

function globToRegExp(glob: string): RegExp {
  let source = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]!;
    if (char === "*") {
      if (glob[index + 1] === "*") {
        index += 1;
        if (glob[index + 1] === "/") index += 1;
        source += ".*";
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** One `filter=lfs` line of a `.gitattributes`, and the repository folder it sits in. */
export interface LfsRule {
  readonly folder: string;
  readonly pattern: string;
}

/** The `filter=lfs` rules of one `.gitattributes` in repository folder `folder` ("" for the root). */
export function lfsRulesFrom(text: string, folder: string): LfsRule[] {
  const rules: LfsRule[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const [pattern, ...attributes] = line.split(/\s+/);
    if (pattern && attributes.includes("filter=lfs")) rules.push({ folder, pattern });
  }
  return rules;
}

/** Whether an LFS rule covers `repoPath`, a file's path from the repository root. */
export function lfsCovers(rule: LfsRule, repoPath: string): boolean {
  const prefix = rule.folder === "" ? "" : `${rule.folder}/`;
  if (!repoPath.startsWith(prefix)) return false;
  const relative = repoPath.slice(prefix.length);
  const pattern = rule.pattern.replace(/\/$/, "");
  if (pattern === "") return false;
  if (!pattern.includes("/")) {
    const regex = globToRegExp(pattern);
    return relative.split("/").some((segment) => regex.test(segment));
  }
  const anchored = globToRegExp(pattern.replace(/^\//, ""));
  const below = globToRegExp(`${pattern.replace(/^\//, "")}/**`);
  return anchored.test(relative) || below.test(relative);
}

function isPictographic(char: string | undefined): boolean {
  return (
    char !== undefined &&
    (/\p{Extended_Pictographic}/u.test(char) ||
      char === "\ufe0f" ||
      /[\u{1f3fb}-\u{1f3ff}]/u.test(char))
  );
}

function isVariationSelector(code: number): boolean {
  return (code >= 0xfe00 && code <= 0xfe0f) || (code >= 0xe0100 && code <= 0xe01ef);
}

/** Text or emoji presentation (VS15, VS16) after an emoji or a keycap digit; nothing else is legit. */
function isEmojiPresentation(code: number, previous: string | undefined): boolean {
  if (code !== 0xfe0e && code !== 0xfe0f) return false;
  return (
    previous !== undefined &&
    (/\p{Extended_Pictographic}/u.test(previous) || /^[0-9#*]$/.test(previous))
  );
}

/** Characters that never show: soft hyphen, grapheme joiner, Mongolian separator, Hangul fillers. */
const ALWAYS_HIDDEN = new Set([0xad, 0x34f, 0x180e, 0x115f, 0x1160, 0x3164, 0xffa0]);

function hex(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Characters that hide text from a reader but not from a model: zero-width characters, a BOM past
 * the start, bidi controls, tag characters, fillers, and variation selectors, which can carry a
 * hidden payload one per character. A joiner between two emoji and VS15/VS16 after an emoji or a
 * keycap digit are how emoji render, so those are let through. One issue per line.
 */
export function findInvisibleText(text: string): { line: number; detail: string }[] {
  const found: { line: number; detail: string }[] = [];
  const chars = Array.from(text);
  let line = 1;
  let flaggedLine = 0;
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]!;
    if (char === "\n") {
      line += 1;
      continue;
    }
    const code = char.codePointAt(0)!;
    let bad = false;
    if (code >= 0x200b && code <= 0x200f) {
      bad = !(
        code === 0x200d &&
        isPictographic(chars[index - 1]) &&
        isPictographic(chars[index + 1])
      );
    } else if (code >= 0x2060 && code <= 0x2064) bad = true;
    else if (code === 0xfeff) bad = index > 0;
    else if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) bad = true;
    else if (code >= 0xe0000 && code <= 0xe007f) bad = true;
    else if (ALWAYS_HIDDEN.has(code)) bad = true;
    else if (isVariationSelector(code)) bad = !isEmojiPresentation(code, chars[index - 1]);
    if (bad && flaggedLine !== line) {
      flaggedLine = line;
      found.push({ line, detail: hex(code) });
    }
  }
  return found;
}

// Each of these patterns starts from the last opener before its end, never from every one: a line
// of openers with no end would otherwise take minutes.
const RISKY_COMMANDS: readonly RegExp[] = [
  /\b(?:curl|wget)\b(?:(?!\b(?:curl|wget)\b)[^|\n])*\|\s*(?:sudo\s+)?(?:[^\s|]*\/)?(?:env\s+)?(?:ba|z|da|k|fi)?sh\b/i,
  /\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b(?:(?!\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b)[^|\n])*\|\s*(?:[^\s|]*[/\\])?(?:iex|pwsh|powershell)\b/i,
  /\biex\b/i,
  /\binvoke-expression\b/i,
  /\b(?:powershell|pwsh)(?:\.exe)?\b(?:(?!\b(?:powershell|pwsh)\b).)*\s-(?:e|ec|en|enc|enco|encod|encode|encoded|encodedcommand)\b/i,
  /\bsudo\b/,
  /\brm\s+(?:-(?=[a-z]*r)(?=[a-z]*f)[a-z]+|-r\s+-f|-f\s+-r|--recursive\s+--force|--force\s+--recursive)\b/i,
  /\bchmod\s+[ugoa]*\+x\b/,
  /\bnpx\b/,
  /\bpip3?\s+install\b/,
  /\b(?:npm|pnpm)\s+(?:install|i|add)\b/,
];

/** `!` with a backtick after it, or a fence opened with one, unless a word or bracket is before it. */
const RUNS_ON_LOAD = /(?:^|[^\p{L}\p{N}_`)'"\]])!`|(?:`{3}|~{3})[ \t]*!/u;

/**
 * Whether Claude Code may run a command in this SKILL.md line while loading it, before the model
 * sees it and without asking: !`command` after a space or at a line start, or a ```! block. A `---`
 * in the description can start a line, and a `$1` anywhere can turn into nothing and complete one.
 */
function mayRunOnLoad(line: string): boolean {
  if (!line.includes("!") || !/[`~]/.test(line)) return false;
  return /\$[\w{]/.test(line) || RUNS_ON_LOAD.test(line);
}

const SECRETS: readonly RegExp[] = [
  /(?:^|[^\w.])\.env\b/,
  /~[/\\]\.ssh\b/,
  /~[/\\]\.aws\b/,
  /\bid_(?:rsa|dsa|ecdsa|ed25519)\b/,
  /\b[A-Z0-9_]*(?:API_?KEY|TOKEN|SECRET|SECRET_KEY|ACCESS_KEY|PASSWORD)\b/,
  /\bapi[_-]?key\b/i,
  /\bapiKey\b/,
];

const URL_PATTERN = /\bhttps?:\/\/[^\s<>()"'`\]]+/gi;
const MARKDOWN_IMAGE = /!\[(?:(?!!\[)[^\]])*\]\(\s*<?((?:https?:)?\/\/[^\s)>]+)/gi;
const HTML_IMAGE = /<img\b(?:(?!<img\b)[^>])*\bsrc\s*=\s*["']?((?:https?:)?\/\/[^\s"'>]+)/gi;
const REFERENCE_DEFINITION = /^ {0,3}\[([^\]]+)\]:\s*<?([^\s>]+)/;
/** `![alt][label]`, `![alt][]` and `![alt]`, but not the inline `![alt](url)`. */
const REFERENCE_IMAGE = /!\[((?:(?!!\[)[^\]])*)\](?:\[([^\]]*)\])?(?!\()/g;
const REMOTE_URL = /^(?:https?:)?\/\//i;

function referenceLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Markdown reference definitions (`[label]: url`) of a file, by label. */
function referenceDefinitions(lines: readonly string[]): Map<string, string> {
  const definitions = new Map<string, string>();
  for (const line of lines) {
    const match = line.match(REFERENCE_DEFINITION);
    if (!match) continue;
    const label = referenceLabel(match[1]!);
    if (!definitions.has(label)) definitions.set(label, match[2]!);
  }
  return definitions;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url.startsWith("//") ? `https:${url}` : url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isAllowedDomain(host: string, allowed: readonly string[]): boolean {
  return allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function snippet(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 80 ? `${trimmed.slice(0, 79)}…` : trimmed;
}

/** Things worth a second look in a file that will be added, one per kind and line. */
export function findWarnings(
  text: string,
  allowedDomains: readonly string[],
): { line: number; code: SkillWarningCode; detail: string }[] {
  const warnings: { line: number; code: SkillWarningCode; detail: string }[] = [];
  const lines = text.split(/\r?\n/);
  const definitions = referenceDefinitions(lines);
  for (const [index, line] of lines.entries()) {
    const number = index + 1;
    if (line.includes("<!--"))
      warnings.push({ line: number, code: "html-comment", detail: snippet(line) });

    const withoutUrls = line.replace(URL_PATTERN, " ");
    const blob = withoutUrls.match(/[A-Za-z0-9+/]{100,}={0,2}/)?.[0];
    if (blob) {
      warnings.push({ line: number, code: "encoded-blob", detail: `${blob.slice(0, 24)}…` });
    }

    const command = RISKY_COMMANDS.map((pattern) => line.match(pattern)?.[0]).find(Boolean);
    if (command) warnings.push({ line: number, code: "risky-command", detail: snippet(command) });

    const secret = SECRETS.map((pattern) => line.match(pattern)?.[0]).find(Boolean);
    if (secret) warnings.push({ line: number, code: "secret", detail: secret.trim() });

    const images = new Set<string>();
    for (const pattern of [MARKDOWN_IMAGE, HTML_IMAGE]) {
      for (const match of line.matchAll(pattern)) images.add(match[1]!);
    }
    for (const match of line.matchAll(REFERENCE_IMAGE)) {
      const url = definitions.get(referenceLabel(match[2] || match[1]!));
      if (url !== undefined && REMOTE_URL.test(url)) images.add(url);
    }
    for (const image of images) {
      warnings.push({ line: number, code: "remote-image", detail: hostOf(image) ?? image });
    }
    const outside = new Set<string>();
    // Past a hundred, an image may be listed as a link too, which beats comparing every pair.
    const imageUrls = [...images].slice(0, 100);
    for (const match of line.matchAll(URL_PATTERN)) {
      const url = match[0];
      if (imageUrls.some((image) => url.startsWith(image) || image.startsWith(url))) continue;
      const host = hostOf(url);
      if (host !== null && !isAllowedDomain(host, allowedDomains)) outside.add(host);
    }
    for (const host of outside) warnings.push({ line: number, code: "outside-link", detail: host });
  }
  return warnings;
}

export interface SkillFrontmatter {
  readonly name: string | null;
  readonly description: string | null;
  readonly otherKeys: readonly string[];
  readonly body: string;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string") return parsed;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

/** Reads SKILL.md's frontmatter: a YAML subset of top-level keys with plain, quoted or block values. */
export function parseSkillFrontmatter(text: string): SkillFrontmatter {
  const source = text.replace(/^\ufeff/, "").replace(/\r\n/g, "\n");
  const open = source.match(/^---[ \t]*\n/);
  if (!open) return { name: null, description: null, otherKeys: [], body: source };
  const rest = source.slice(open[0].length);
  const close = rest.match(/(^|\n)---[ \t]*(?:\n|$)/);
  if (!close || close.index === undefined) {
    return { name: null, description: null, otherKeys: [], body: source };
  }
  const header = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length);

  const values = new Map<string, string>();
  const keys: string[] = [];
  const lines = header.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:(.*)$/);
    if (!match) continue;
    const key = match[1]!;
    const value = match[2]!.trim();
    keys.push(key);
    const continuation: string[] = [];
    while (index + 1 < lines.length && /^(?:[ \t]+\S|[ \t]*$)/.test(lines[index + 1]!)) {
      index += 1;
      continuation.push(lines[index]!);
    }
    const block = value.match(/^([|>])[+-]?\s*$/);
    if (block) {
      const indented = continuation.map((part) => part.replace(/^[ \t]+/, ""));
      const joined =
        block[1] === "|"
          ? indented.join("\n")
          : indented
              .map((part) => (part === "" ? "\n" : part))
              .join(" ")
              .replace(/ ?\n ?/g, "\n");
      values.set(key, joined.trim());
    } else {
      const folded = [value, ...continuation.map((part) => part.trim())]
        .filter((part) => part !== "")
        .join(" ");
      values.set(key, unquote(folded));
    }
  }
  const name = values.get("name")?.trim() || null;
  const description = values.get("description")?.trim() || null;
  return {
    name,
    description,
    otherKeys: keys.filter((key) => key !== "name" && key !== "description"),
    body,
  };
}

/** SKILL.md with only its name and description left in the frontmatter. */
function rewriteSkillMd(frontmatter: SkillFrontmatter, name: string): string {
  const lines = ["---", `name: ${name}`];
  if (frontmatter.description !== null) {
    lines.push(`description: ${JSON.stringify(frontmatter.description)}`);
  }
  lines.push("---", "");
  return `${lines.join("\n")}${frontmatter.body.replace(/^\n+/, "")}`;
}

/** SKILL.md as an install writes it from the repository's copy. */
export function installedSkillMd(text: string): string {
  const frontmatter = parseSkillFrontmatter(text);
  return rewriteSkillMd(frontmatter, frontmatter.name ?? "");
}

export function isValidSkillName(name: string): boolean {
  return SKILL_NAME.test(name);
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * Entries that land on the same file or folder on a disk that ignores case, as on Windows and
 * macOS: one would overwrite or hide the other in both the clone and the bot's folder.
 */
function caseCollisions(
  entries: readonly SkillSourceEntry[],
): { readonly path: string; readonly with: string }[] {
  const byKey = new Map<string, string>();
  const collisions: { path: string; with: string }[] = [];
  for (const { path } of entries) {
    const key = path.toLowerCase();
    const other = byKey.get(key);
    if (other === undefined) byKey.set(key, path);
    else collisions.push({ path, with: other });
  }
  for (const { path } of entries) {
    const parts = path.split("/");
    for (let index = 1; index < parts.length; index += 1) {
      const other = byKey.get(parts.slice(0, index).join("/").toLowerCase());
      if (other !== undefined) {
        collisions.push({ path, with: other });
        break;
      }
    }
  }
  return collisions;
}

/** Runs every check over one skill folder. Nothing is added while `blocks` holds anything. */
export function reviewSkill(input: SkillReviewInput): SkillReview {
  const blocks: SkillIssue<SkillBlockCode>[] = [];
  const warnings: SkillIssue<SkillWarningCode>[] = [];
  const dropped: { path: string; reason: SkillDropReason }[] = [];
  const install: SkillInstallFile[] = [];
  const trusted = isTrustedSkillOwner(input.owner);
  const scriptsIncluded = trusted && input.includeScripts;
  const block = (
    code: SkillBlockCode,
    file: string | null,
    detail = "",
    line: number | null = null,
  ) => blocks.push({ code, file, line, detail });

  const files = input.entries;
  const total = files.reduce((sum, entry) => sum + entry.size, 0);
  blocks.push(...(input.sourceBlocks ?? []));
  if (files.length > MAX_SKILL_FILES) block("too-many-files", null, String(files.length));
  if (total > MAX_SKILL_BYTES) block("skill-too-large", null, `${Math.ceil(total / 1024)} KB`);
  for (const collision of caseCollisions(files)) {
    block("case-collision", collision.path, collision.with);
  }

  let hasScripts = false;
  let skillMd: string | null = null;
  let name: string | null = null;
  let description: string | null = null;
  let strippedKeys: readonly string[] = [];

  for (const entry of files) {
    const { path } = entry;
    if (!isSafeSkillPath(path)) {
      block("unsafe-path", path);
      continue;
    }
    if (entry.kind === "symlink") {
      block("symlink", path);
      continue;
    }
    if (entry.kind === "submodule") {
      block("submodule", path);
      continue;
    }
    // Only the reviewed manifest may reach the bot; a nested skill is picked on its own.
    if (path !== "SKILL.md" && baseName(path).toLowerCase() === "skill.md") {
      block("nested-skill-md", path);
      continue;
    }
    if (entry.size > MAX_SKILL_FILE_BYTES) {
      block("file-too-large", path, `${Math.ceil(entry.size / 1024)} KB`);
      continue;
    }
    const role = entryRole(path);
    if (role === "executable") {
      block("binary", path, extensionOf(path));
      continue;
    }
    const repoPath = input.folder === "" ? path : `${input.folder}/${path}`;
    if (input.lfsRules.some((rule) => lfsCovers(rule, repoPath))) {
      block("lfs", path);
      continue;
    }
    // Hard blocks apply to every file read, kept or not; the toggle only decides what is copied.
    const read = input.reads.get(path);
    if (role === "image") {
      if (needsRead(entry)) {
        if (read === undefined || (!read.ok && read.reason === "unreadable")) {
          block("unreadable", path);
          continue;
        }
        if (read.ok && LFS_POINTER.test(read.text)) {
          block("lfs", path);
          continue;
        }
      }
      dropped.push({ path, reason: "image" });
      continue;
    }
    if (role === "script") hasScripts = true;

    if (read === undefined || !read.ok) {
      block(read?.ok === false && read.reason === "binary" ? "binary" : "unreadable", path);
      continue;
    }
    if (read.text.includes("\0")) {
      block("binary", path);
      continue;
    }
    if (LFS_POINTER.test(read.text)) {
      block("lfs", path);
      continue;
    }

    let text = read.text;
    if (path === "SKILL.md") {
      const frontmatter = parseSkillFrontmatter(text);
      name = frontmatter.name;
      description = frontmatter.description;
      strippedKeys = frontmatter.otherKeys;
      if (name === null) {
        block("no-name", path);
      } else if (!isValidSkillName(name)) {
        block("bad-name", path, name);
      }
      text = rewriteSkillMd(frontmatter, name ?? "");
      skillMd = text;
      for (const [index, line] of text.split(/\r\n|\r|\n/).entries()) {
        if (!mayRunOnLoad(line)) continue;
        const detail = snippet(line);
        if (!trusted) block("runs-on-load", path, detail, index + 1);
        else warnings.push({ code: "risky-command", file: path, line: index + 1, detail });
      }
    }

    for (const found of findInvisibleText(text)) {
      block("invisible-text", path, found.detail, found.line);
    }
    if (role === "script" && !scriptsIncluded) {
      dropped.push({ path, reason: "script" });
      continue;
    }
    for (const found of findWarnings(text, input.allowedDomains)) {
      warnings.push({ code: found.code, file: path, line: found.line, detail: found.detail });
    }
    install.push({ path, text });
  }

  if (!files.some((entry) => entry.path === "SKILL.md")) block("no-skill-md", null);
  return {
    name,
    description,
    skillMd,
    blocks,
    warnings,
    dropped,
    strippedKeys,
    install,
    trusted,
    hasScripts,
    scriptsIncluded,
  };
}

const BASE_DOMAINS = ["github.com", "raw.githubusercontent.com"];
const PROVIDER_DOCS: readonly { readonly match: RegExp; readonly domains: readonly string[] }[] = [
  {
    match: /claude|anthropic/i,
    domains: ["docs.anthropic.com", "docs.claude.com", "code.claude.com"],
  },
  { match: /codex|openai/i, domains: ["platform.openai.com", "developers.openai.com"] },
  { match: /gemini|google/i, domains: ["ai.google.dev"] },
  { match: /grok|xai/i, domains: ["docs.x.ai"] },
  { match: /cursor/i, domains: ["docs.cursor.com"] },
];

/** Domains a skill may link to without a warning: GitHub, and the docs of the bot's provider. */
export function allowedSkillDomains(provider: string | null): string[] {
  const docs = provider === null ? [] : PROVIDER_DOCS.filter((entry) => entry.match.test(provider));
  return [...BASE_DOMAINS, ...docs.flatMap((entry) => entry.domains)];
}
