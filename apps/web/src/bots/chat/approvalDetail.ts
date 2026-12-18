const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;
// The same set the shared approval text names: controls, separators, format and default-ignorable
// characters. Tabs are drawn too, so a command reads the same in the card and in a terminal.
const HIDDEN = /\r\n|[\0-\x1F\x7F-\x9F\p{Zl}\p{Zp}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

export function detailHasLineBreak(detail: string): boolean {
  return LINE_BREAK.test(detail);
}

/**
 * The approval detail with control and invisible formatting characters drawn as visible marks,
 * so nothing in a command hides from the person approving it. Only `\n` and `\r\n` stay real line
 * breaks, and only when `keepLineBreaks`; a bare `\r` could hide text in a terminal, so it shows.
 */
export function visibleDetail(detail: string, keepLineBreaks: boolean): string {
  return detail.replace(HIDDEN, (match) => {
    if (match === "\n" || match === "\r\n") return keepLineBreaks ? "\n" : "\u2424";
    const code = match.codePointAt(0) ?? 0;
    if (code < 0x20) return String.fromCharCode(0x2400 + code);
    if (code === 0x7f) return "\u2421";
    return `<U+${code.toString(16).toUpperCase().padStart(4, "0")}>`;
  });
}
