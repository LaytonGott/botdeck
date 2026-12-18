import { markdownReferenceDefinitions, markdownTree } from "~/markdown/wordsHast";

/** `separator` is the source text between the previous block and this one; empty for the first. */
export type BubbleBlock = { kind: "text" | "table" | "code"; markdown: string; separator: string };

// A CRLF line is matched without its CR; `body` follows the `indent` columns of indentation.
type Line = { text: string; indent: number; body: string };
type Special = { kind: "table" | "code"; from: number; to: number };
type HtmlBlock = { closer: RegExp; from: number } | "blank";

const BLANK = /^[ \t]*$/;
const FENCE_OPEN = /^(?:`{3,}|~{3,})/;
const FENCE_CLOSE = /^(`{3,}|~{3,})[ \t]*$/;
const LIST_MARKER = /^(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$)/;
// Only these list items may interrupt a paragraph.
const INTERRUPTING_MARKER = /^(?:[-+*]|0*1[.)])$/;
const ATX_HEADING = /^#{1,6}(?:[ \t]|$)/;
const THEMATIC_BREAK = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const DELIMITER_CELL = /^[ \t]*:?-+:?[ \t]*$/;
// CommonMark HTML blocks 1-5 run to their closer, across blank lines. "<!-->" closes itself, so
// the comment closer is searched from just after "<!".
const HTML_UNTIL_CLOSER: ReadonlyArray<readonly [open: RegExp, closer: RegExp]> = [
  [/^<(?:script|pre|style|textarea)(?=[ \t>]|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^<!(?=--)/, /-->/],
  [/^<\?/, /\?>/],
  [/^<![A-Za-z]/, />/],
  [/^<!\[CDATA\[/, /\]\]>/],
];
// HTML blocks 6 and 7 run to a blank line. Only 6 can interrupt a paragraph; 7 is a lone tag, so
// an autolink or a tag followed by text is not one.
const HTML_BLOCK_TAG =
  /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[ \t>]|\/>|$)/i;
const HTML_LONE_TAG =
  /^(?:<[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t]*=[ \t]*(?:[^ \t"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t]*\/?>|<\/[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$/;
// Raw <details> and <table> wrap the Markdown up to their end tag, across blank lines.
const WRAPPER_TAG = /<(\/?)(?:details|table)(?=[\s/>]|$)/gi;

/** Moves past spaces and tabs from `offset`, with tab stops every 4 columns. */
function skipIndent(text: string, offset: number, column: number) {
  while (offset < text.length) {
    if (text[offset] === " ") column += 1;
    else if (text[offset] === "\t") column += 4 - (column % 4);
    else break;
    offset += 1;
  }
  return { offset, column };
}

function readLine(source: string): Line {
  const text = source.endsWith("\r") ? source.slice(0, -1) : source;
  const { offset, column } = skipIndent(text, 0, 0);
  return { text, indent: column, body: text.slice(offset) };
}

function fenceMarker(body: string): string | null {
  const marker = FENCE_OPEN.exec(body)?.[0];
  if (marker === undefined) return null;
  // A backtick fence's info string cannot hold a backtick; such a line is inline code.
  return marker.startsWith("`") && body.includes("`", marker.length) ? null : marker;
}

function closesFence(body: string, marker: string): boolean {
  const close = FENCE_CLOSE.exec(body)?.[1];
  return close !== undefined && close[0] === marker[0] && close.length >= marker.length;
}

function htmlBlock(body: string, afterParagraph: boolean): HtmlBlock | null {
  for (const [open, closer] of HTML_UNTIL_CLOSER) {
    const opener = open.exec(body)?.[0];
    if (opener !== undefined) return { closer, from: opener.length };
  }
  if (HTML_BLOCK_TAG.test(body)) return "blank";
  return !afterParagraph && HTML_LONE_TAG.test(body) ? "blank" : null;
}

/** Whether `body` starts a block other than a paragraph or table. */
function opensBlock(body: string, afterParagraph: boolean): boolean {
  return (
    fenceMarker(body) !== null ||
    ATX_HEADING.test(body) ||
    THEMATIC_BREAK.test(body) ||
    body.startsWith(">") ||
    LIST_MARKER.test(body) ||
    htmlBlock(body, afterParagraph) !== null
  );
}

function tableCells(row: string): string[] {
  let cells = row.trim();
  if (cells.startsWith("|")) cells = cells.slice(1);
  if (cells.endsWith("|") && !cells.endsWith("\\|")) cells = cells.slice(0, -1);
  return cells.split(/(?<!\\)\|/);
}

function startsTable(header: string, delimiter: string): boolean {
  if (!header.includes("|") || !delimiter.includes("|")) return false;
  const delimiterCells = tableCells(delimiter);
  return (
    delimiterCells.every((cell) => DELIMITER_CELL.test(cell)) &&
    delimiterCells.length === tableCells(header).length
  );
}

function endsTableBody(line: Line): boolean {
  return BLANK.test(line.text) || line.indent >= 4 || opensBlock(line.body, false);
}

/** The index after a fence whose body starts at `from`, inside a container indented `base`. */
function fenceEnd(lines: ReadonlyArray<Line>, from: number, marker: string, base: number) {
  for (let index = from; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (BLANK.test(line.text)) continue;
    if (line.indent < base) return index;
    if (line.indent - base < 4 && closesFence(line.body, marker)) return index + 1;
  }
  return lines.length;
}

/** The index after an HTML block that opens with `body` on line `from`. */
function htmlBlockEnd(
  lines: ReadonlyArray<Line>,
  from: number,
  body: string,
  block: HtmlBlock,
  base: number,
) {
  if (block !== "blank" && block.closer.test(body.slice(block.from))) return from + 1;
  for (let index = from + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (BLANK.test(line.text)) {
      if (block === "blank") return index;
      continue;
    }
    if (line.indent < base) return index;
    if (block !== "blank" && block.closer.test(line.text)) return index + 1;
  }
  return lines.length;
}

function openedWrappers(text: string): number {
  let opened = 0;
  for (const [, closing] of text.matchAll(WRAPPER_TAG)) opened += closing ? -1 : 1;
  return opened;
}

/**
 * The tables and fences at the top level, following CommonMark's container rules closely enough
 * that one inside a list item, a quote's lazy line or raw HTML is left with its prose.
 */
function findSpecialBlocks(lines: ReadonlyArray<Line>): Special[] {
  const specials: Special[] = [];
  // Content columns of the open list items, innermost last.
  const items: number[] = [];
  // Whether the previous line was paragraph text, so this one may continue it lazily. Cast so
  // narrowing leaves it open; `blockAt` sets it too.
  let paragraph = "none" as "none" | "open" | "quote";
  let wrappers = 0;

  const blockAt = (index: number, body: string, column: number): number => {
    const base = items.at(-1) ?? 0;
    if (column - base >= 4) {
      if (paragraph !== "open") paragraph = "none";
      return index + 1;
    }
    const afterParagraph = paragraph === "open";
    paragraph = "none";
    if (THEMATIC_BREAK.test(body)) return index + 1;

    const marker = LIST_MARKER.exec(body)?.[0];
    if (marker !== undefined) {
      const markerEnd = column + marker.length;
      const after = skipIndent(body, marker.length, markerEnd);
      const rest = body.slice(after.offset);
      if (afterParagraph && (rest === "" || !INTERRUPTING_MARKER.test(marker))) {
        paragraph = "open";
        return index + 1;
      }
      const opensWithCode = after.column - markerEnd >= 5;
      items.push(rest === "" || opensWithCode ? markerEnd + 1 : after.column);
      return rest === "" || opensWithCode ? index + 1 : blockAt(index, rest, after.column);
    }

    const topLevel = base === 0 && wrappers === 0;
    const fence = fenceMarker(body);
    if (fence !== null) {
      const end = fenceEnd(lines, index + 1, fence, base);
      if (topLevel) specials.push({ kind: "code", from: index, to: end });
      return end;
    }
    const html = htmlBlock(body, afterParagraph);
    if (html !== null) {
      const end = htmlBlockEnd(lines, index, body, html, base);
      if (html === "blank") {
        for (const line of lines.slice(index, end)) {
          wrappers = Math.max(0, wrappers + openedWrappers(line.text));
        }
      }
      return end;
    }
    if (ATX_HEADING.test(body)) return index + 1;
    if (body.startsWith(">")) {
      if (/[^> \t]/.test(body)) paragraph = "quote";
      return index + 1;
    }
    const delimiter = lines[index + 1];
    if (topLevel && delimiter !== undefined && startsTable(body, delimiter.body)) {
      let end = index + 2;
      while (end < lines.length && !endsTableBody(lines[end]!)) end += 1;
      specials.push({ kind: "table", from: index, to: end });
      return end;
    }
    paragraph = "open";
    return index + 1;
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (BLANK.test(line.text)) {
      paragraph = "none";
      index += 1;
      continue;
    }
    const quoted = line.body.startsWith(">");
    const leaves = line.indent < (items.at(-1) ?? 0) || (paragraph === "quote" && !quoted);
    if (leaves && paragraph !== "none") {
      // A line that opens no block of its own continues the paragraph, even outside its container.
      const fit = items.findLast((content) => content <= line.indent) ?? 0;
      if (line.indent - fit >= 4 || !opensBlock(line.body, true)) {
        index += 1;
        continue;
      }
    }
    while (items.length > 0 && line.indent < items.at(-1)!) {
      items.pop();
      paragraph = "none";
    }
    if (!quoted && paragraph === "quote") paragraph = "none";
    index = blockAt(index, line.body, line.indent);
  }
  return specials;
}

/**
 * Splits a message at its top-level GFM tables and fences, keeping the prose around them together.
 * Blocks never start or end with a blank line, and leading spaces and tabs are kept since they can
 * make a line code. `joinBubbleBlocks` gives back the message without its outer blank lines.
 */
export function splitBubbleBlocks(markdown: string): BubbleBlock[] {
  const sources = markdown.split("\n");
  const lines = sources.map(readLine);
  const lineStarts: number[] = [];
  let offset = 0;
  for (const source of sources) {
    lineStarts.push(offset);
    offset += source.length + 1;
  }
  const ranges: Array<{ kind: BubbleBlock["kind"]; from: number; to: number }> = [];
  let start = 0;
  for (const special of findSpecialBlocks(lines)) {
    ranges.push({ kind: "text", from: start, to: special.from });
    ranges.push(special);
    start = special.to;
  }
  ranges.push({ kind: "text", from: start, to: lines.length });

  const blocks: BubbleBlock[] = [];
  let previousEnd: number | null = null;
  for (const { kind, from, to } of ranges) {
    let first = from;
    while (first < to && BLANK.test(lines[first]!.text)) first += 1;
    let last = to - 1;
    while (last >= first && BLANK.test(lines[last]!.text)) last -= 1;
    if (last < first) continue;
    const blockStart = lineStarts[first]!;
    const blockEnd = lineStarts[last]! + lines[last]!.text.length;
    blocks.push({
      kind,
      markdown: markdown.slice(blockStart, blockEnd),
      separator: previousEnd === null ? "" : markdown.slice(previousEnd, blockStart),
    });
    previousEnd = blockEnd;
  }
  return blocks;
}

/** The message `splitBubbleBlocks` read, without its leading and trailing blank lines. */
export function joinBubbleBlocks(blocks: ReadonlyArray<BubbleBlock>): string {
  return blocks.map((block) => block.separator + block.markdown).join("");
}

/**
 * The message's link reference definitions, to put before a block rendered on its own so a link
 * in one bubble still finds a definition written in another. Empty when there are none.
 */
export function messageDefinitions(markdown: string): string {
  if (!markdown.includes("]:")) return "";
  return markdownReferenceDefinitions(markdown)
    .map((definition) => `${definition}\n\n`)
    .join("");
}

/** Whether `markdown` renders nothing, as a block holding only reference definitions does. */
export function rendersNothing(markdown: string): boolean {
  return markdownTree(markdown).children.every((node) => node.type !== "element");
}

export type TextPart = { kind: "text" | "link"; text: string };

const URL_PATTERN = /https?:\/\/[^\s<>"']+/g;
const URL_TRAILING_PUNCTUATION = ".,;:!?";
const URL_CLOSERS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

/** Drops trailing punctuation and closing brackets that have no opening partner in the URL. */
function trimUrl(url: string): string {
  let end = url.length;
  while (end > 0) {
    const char = url[end - 1]!;
    const opener = URL_CLOSERS[char];
    const unmatched =
      opener !== undefined && count(url.slice(0, end), opener) < count(url.slice(0, end), char);
    if (!URL_TRAILING_PUNCTUATION.includes(char) && !unmatched) break;
    end -= 1;
  }
  return url.slice(0, end);
}

/** Splits plain text into prose and http(s) links, leaving trailing punctuation outside a link. */
export function splitTextLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimUrl(match[0]);
    if (url.length <= "https://".length) continue;
    if (match.index > last) parts.push({ kind: "text", text: text.slice(last, match.index) });
    parts.push({ kind: "link", text: url });
    last = match.index + url.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}
