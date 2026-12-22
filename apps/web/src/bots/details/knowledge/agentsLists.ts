/**
 * The two lists the Knowledge tab edits inside a bot's AGENTS.md: the bullets under
 * "## Your rules" and the links under "## References". Each change touches only the lines of
 * the item it adds or removes, so every other line, CRLF endings included, stays byte for byte.
 */

import { EMPTY_RULES_BULLET } from "../../botTemplate";
import { oneLine } from "./botSkills";

const RULES_HEADING = "## Your rules";
export const REFERENCES_HEADING = "## References";
// Written into the bot's own instructions, so this stays English like the bot template.
const REFERENCES_INTRO = "Files and links to know about. Open one when the work needs it.";
/** Where an added file is copied, inside the bot's folder. */
const REFERENCES_FOLDER = "references";

const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+(.*?)\s*$/;
const HEADING = /^#{1,2}\s/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

interface Lines {
  readonly lines: string[];
  /** "\r" when the file uses CRLF; added to every line written. */
  readonly cr: string;
  readonly trailingNewline: boolean;
}

function toLines(text: string): Lines {
  if (text === "") return { lines: [], cr: "", trailingNewline: true };
  const trailingNewline = text.endsWith("\n");
  const lines = text.split("\n");
  if (trailingNewline) lines.pop();
  const cr = text.includes("\r\n") ? "\r" : "";
  // Give the final line the same terminator as inserted lines until its final position is known.
  if (!trailingNewline) lines[lines.length - 1] += cr;
  return { lines, cr, trailingNewline };
}

function fromLines({ lines, trailingNewline }: Lines): string {
  const text = lines.join("\n");
  return trailingNewline && lines.length > 0 ? text + "\n" : content(text);
}

const content = (line: string) => line.replace(/\r$/, "");
const isBlank = (line: string) => content(line).trim() === "";

/**
 * Which lines are inside a fenced code block, fence lines included. A heading or bullet in an
 * example block is text, not part of the file's own sections.
 */
export function fencedLines(lines: readonly string[]): boolean[] {
  let open: string | null = null;
  return lines.map((raw) => {
    const fence = FENCE.exec(content(raw));
    if (open === null) {
      // A backtick fence's info string cannot hold a backtick.
      if (fence && !(fence[1]!.startsWith("`") && fence[2]!.includes("`"))) open = fence[1]!;
      return open !== null;
    }
    if (
      fence &&
      fence[1]![0] === open[0] &&
      fence[1]!.length >= open.length &&
      fence[2]!.trim() === ""
    ) {
      open = null;
    }
    return true;
  });
}

/** The heading's line and the line after its section; null when the file has no such heading. */
function findSection(lines: readonly string[], heading: string) {
  const fenced = fencedLines(lines);
  const start = lines.findIndex(
    (line, index) => !fenced[index] && content(line).trimEnd() === heading,
  );
  if (start === -1) return null;
  const next = lines.findIndex(
    (line, index) => index > start && !fenced[index] && HEADING.test(content(line)),
  );
  return { start, end: next === -1 ? lines.length : next };
}

interface ListItem {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly placeholder: boolean;
}

/** Bullets in a section, with wrapped or indented lines joined to the bullet above them. */
function listItems(lines: readonly string[], start: number, end: number): ListItem[] {
  const items: ListItem[] = [];
  let current: { text: string; start: number; end: number; placeholder: boolean } | null = null;
  let afterBlank = false;
  const close = () => {
    if (current && current.text) items.push(current);
    current = null;
  };
  const fenced = fencedLines(lines);
  for (let index = start + 1; index < end; index += 1) {
    if (fenced[index]) {
      close();
      afterBlank = false;
      continue;
    }
    const line = content(lines[index]!);
    const text = line.trim();
    if (!text) {
      afterBlank = true;
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      close();
      current = {
        text: bullet[1]!,
        start: index,
        end: index + 1,
        // Older bots have a named placeholder in their rules.
        placeholder:
          text === EMPTY_RULES_BULLET ||
          /^- None yet\. .+ will add rules as you work together\.$/.test(text),
      };
    } else if (
      current &&
      current.text &&
      !current.placeholder &&
      (!afterBlank || /^\s/.test(line))
    ) {
      current.text += ` ${text}`;
      current.end = index + 1;
    } else {
      close();
    }
    afterBlank = false;
  }
  close();
  return items;
}

/** Inserts `bullet` after the section's last item, or under its heading and intro. */
function insertBullet(file: Lines, section: { start: number; end: number }, bullet: string) {
  const { lines, cr } = file;
  const items = listItems(lines, section.start, section.end).filter((item) => !item.placeholder);
  const last = items.at(-1);
  if (last) {
    lines.splice(last.end, 0, bullet + cr);
    return;
  }
  let lastText = section.start;
  for (let index = section.start + 1; index < section.end; index += 1) {
    if (!isBlank(lines[index]!)) lastText = index;
  }
  const added = [bullet + cr];
  if (!isBlank(lines[lastText + 1] ?? "") || lastText + 1 >= lines.length) added.unshift(cr);
  else lastText += 1;
  if (lastText + 1 < lines.length && !isBlank(lines[lastText + 1]!)) added.push(cr);
  lines.splice(lastText + 1, 0, ...added);
}

/** Adds a new `## ` section at the end of the file, after one blank line. */
function appendSection(file: Lines, sectionLines: readonly string[]) {
  const added = ["", ...sectionLines].map((line) => line + file.cr);
  file.lines.push(...added);
  return file;
}

/** The bot's rules: the bullets under "## Your rules", without the "None yet" placeholder. */
export function parseRules(agents: string | null): string[] {
  if (!agents) return [];
  const { lines } = toLines(agents);
  const section = findSection(lines, RULES_HEADING);
  if (!section) return [];
  return listItems(lines, section.start, section.end)
    .filter((item) => !item.placeholder)
    .map((item) => item.text);
}

/** AGENTS.md with one more rule; null when the rule is empty. */
export function withRuleAdded(agents: string, rule: string): string | null {
  const line = oneLine(rule);
  if (!line) return null;
  const bullet = `- ${line}`;
  const file = toLines(agents);
  const section = findSection(file.lines, RULES_HEADING);
  if (!section) return fromLines(appendSection(file, [RULES_HEADING, "", bullet]));
  const items = listItems(file.lines, section.start, section.end);
  const placeholder = items.find((item) => item.placeholder);
  if (placeholder && items.every((item) => item.placeholder)) {
    // The rule takes the placeholder's line, so removing it again gives back the same file.
    file.lines.splice(placeholder.start, placeholder.end - placeholder.start, bullet + file.cr);
    return fromLines(file);
  }
  insertBullet(file, section, bullet);
  return fromLines(file);
}

/**
 * AGENTS.md without the rule at `index`, which must still read `expected`; null when the file
 * changed under it. The last rule leaves the "None yet" placeholder in its place.
 */
export function withRuleRemoved(agents: string, index: number, expected: string): string | null {
  const file = toLines(agents);
  const section = findSection(file.lines, RULES_HEADING);
  if (!section) return null;
  const rules = listItems(file.lines, section.start, section.end).filter(
    (item) => !item.placeholder,
  );
  const target = rules[index]?.text === expected ? rules[index] : undefined;
  if (!target) return null;
  const hasPlaceholder = rules.length < listItems(file.lines, section.start, section.end).length;
  const replacement = rules.length === 1 && !hasPlaceholder ? [EMPTY_RULES_BULLET + file.cr] : [];
  file.lines.splice(target.start, target.end - target.start, ...replacement);
  return fromLines(file);
}

/** Keep matching ends even when the middle is too large for a longest common subsequence. */
function commonPairs(a: readonly (string | null)[], b: readonly string[]): [number, number][] {
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < a.length && a[start] === b[start]) {
    pairs.push([start, start]);
    start += 1;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  if (endA > start && endB > start && (endA - start + 1) * (endB - start + 1) <= 250_000) {
    for (const [i, j] of matchingMiddle(a.slice(start, endA), b.slice(start, endB))) {
      pairs.push([start + i, start + j]);
    }
  }
  while (endA < a.length) pairs.push([endA++, endB++]);
  return pairs;
}

function matchingMiddle(a: readonly (string | null)[], b: readonly string[]) {
  const longest = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      longest[i]![j] =
        a[i] === b[j]
          ? longest[i + 1]![j + 1]! + 1
          : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) i += 1;
    else j += 1;
  }
  return pairs;
}

/**
 * AGENTS.md with the rules from the full editor, one per line, in place of the current ones. A
 * rule that stays keeps its lines; only the lines of rules that changed, went or came are
 * written, so prose or an example between two rules stays as it is. With no rules the
 * placeholder goes back.
 */
export function withRulesReplaced(agents: string, rulesText: string): string {
  const rules = rulesText.split(/\r?\n/).map(oneLine).filter(Boolean);
  const bullets = rules.map((rule) => `- ${rule}`);
  const file = toLines(agents);
  const section = findSection(file.lines, RULES_HEADING);
  if (!section) {
    return rules.length > 0
      ? fromLines(appendSection(file, [RULES_HEADING, "", ...bullets]))
      : agents;
  }
  const items = listItems(file.lines, section.start, section.end);
  const current = items.filter((item) => !item.placeholder).map((item) => item.text);
  if (current.length === rules.length && current.every((text, index) => text === rules[index])) {
    return agents;
  }
  if (items.length === 0) {
    for (const bullet of bullets)
      insertBullet(file, findSection(file.lines, RULES_HEADING)!, bullet);
    return fromLines(file);
  }
  const wanted = (bullets.length > 0 ? bullets : [EMPTY_RULES_BULLET]).map(
    (line) => line + file.cr,
  );
  // The placeholder never counts as a kept rule; with no rules nothing is kept.
  const kept = commonPairs(
    items.map((item) => (item.placeholder ? null : item.text)),
    bullets.length > 0 ? rules : [],
  );
  const edits: { start: number; end: number; lines: string[] }[] = [];
  let item = 0;
  let line = 0;
  for (const [nextItem, nextLine] of [...kept, [items.length, wanted.length] as const]) {
    const gone = items.slice(item, nextItem);
    const added = wanted.slice(line, nextLine);
    gone.forEach((old, index) => {
      const replacement = added[index];
      edits.push({
        start: old.start,
        end: old.end,
        lines: replacement === undefined ? [] : [replacement],
      });
    });
    if (added.length > gone.length) {
      const at = gone.at(-1)?.end ?? items[item - 1]?.end ?? items[nextItem]!.start;
      edits.push({ start: at, end: at, lines: added.slice(gone.length) });
    }
    item = nextItem + 1;
    line = nextLine + 1;
  }
  for (const edit of edits.toSorted((a, b) => b.start - a.start)) {
    file.lines.splice(edit.start, edit.end - edit.start, ...edit.lines);
  }
  return fromLines(file);
}

export interface BotReference {
  readonly label: string;
  /** The link or the file's path inside the bot's folder; null for a plain bullet. */
  readonly target: string | null;
  readonly kind: "link" | "file" | "note";
}

const LINK = /^\[((?:\\.|[^\]\\])*)\]\((\S*)\)$/;

function referenceOf(text: string): BotReference {
  const link = LINK.exec(text);
  if (!link) return { label: text, target: null, kind: "note" };
  const label = link[1]!.replace(/\\(.)/g, "$1");
  const target = link[2]!;
  return { label, target, kind: /^[a-z][a-z0-9+.-]*:/i.test(target) ? "link" : "file" };
}

/** The items under "## References". */
export function parseReferences(agents: string | null): BotReference[] {
  if (!agents) return [];
  const { lines } = toLines(agents);
  const section = findSection(lines, REFERENCES_HEADING);
  if (!section) return [];
  return listItems(lines, section.start, section.end).map((item) => referenceOf(item.text));
}

/** A markdown link on one line that reads back as the same label and target. */
function referenceBullet(label: string, target: string): string {
  const shown = oneLine(label).replace(/[\\[\]]/g, "\\$&");
  const href = target.trim().replace(/[\s()<>]/g, (char) => encodeURIComponent(char));
  return `- [${shown}](${href})`;
}

/** AGENTS.md with one more reference; a missing "## References" section is added at the end. */
export function withReferenceAdded(agents: string, label: string, target: string): string | null {
  if (!oneLine(label) || !target.trim()) return null;
  const bullet = referenceBullet(label, target);
  const file = toLines(agents);
  const section = findSection(file.lines, REFERENCES_HEADING);
  if (!section) {
    return fromLines(appendSection(file, [REFERENCES_HEADING, "", REFERENCES_INTRO, "", bullet]));
  }
  insertBullet(file, section, bullet);
  return fromLines(file);
}

/**
 * AGENTS.md without the reference at `index`, which must still read `expected`; null when the
 * file changed under it. Taking out the last one takes out the section this tab added with it.
 */
export function withReferenceRemoved(
  agents: string,
  index: number,
  expected: BotReference,
): string | null {
  const file = toLines(agents);
  const section = findSection(file.lines, REFERENCES_HEADING);
  if (!section) return null;
  const items = listItems(file.lines, section.start, section.end);
  const target = items[index];
  if (!target) return null;
  const found = referenceOf(target.text);
  if (found.label !== expected.label || found.target !== expected.target) return null;
  file.lines.splice(target.start, target.end - target.start);
  const end = section.end - (target.end - target.start);
  const rest = file.lines
    .slice(section.start + 1, end)
    .map((line) => content(line).trim())
    .filter(Boolean);
  if (rest.length === 0 || (rest.length === 1 && rest[0] === REFERENCES_INTRO)) {
    // At the end of the file the blank line written before the heading goes too.
    const from =
      end === file.lines.length && section.start > 0 && isBlank(file.lines[section.start - 1]!)
        ? section.start - 1
        : section.start;
    file.lines.splice(from, end - from);
  }
  return fromLines(file);
}

/** A file name safe to keep in the references folder. */
export function referenceFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const safe = base
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+/, "")
    .slice(-80);
  return safe || "file";
}

const MAX_REFERENCE_NAME_TRIES = 100;

/**
 * `references/name`, or `references/name-2.ext` and up when `taken` says the name is used. Null
 * when `taken` could not tell (null), or after so many names that something else is wrong.
 */
export async function freeReferencePath(
  name: string,
  taken: (path: string) => Promise<boolean | null>,
): Promise<string | null> {
  const file = referenceFileName(name);
  const dot = file.lastIndexOf(".");
  const [stem, extension] = dot > 0 ? [file.slice(0, dot), file.slice(dot)] : [file, ""];
  for (let attempt = 1; attempt <= MAX_REFERENCE_NAME_TRIES; attempt += 1) {
    const path = `${REFERENCES_FOLDER}/${attempt === 1 ? file : `${stem}-${attempt}${extension}`}`;
    const used = await taken(path);
    if (used === null) return null;
    if (!used) return path;
  }
  return null;
}
