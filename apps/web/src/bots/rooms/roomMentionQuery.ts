import type { RoomMember } from "./roomTypes";

// The prefix may match a display name, so it takes any letter, mark or number. A word, email or
// URL character right before "@" means the "@" is not a mention.
const MENTION_BEFORE_CARET = /(?:^|[^\p{L}\p{M}\p{N}_.+\-@/])@([\p{L}\p{M}\p{N}_-]*)$/u;
const NEVER_SUGGESTED = new Set(["user", "everyone", "all"]);

/** The active "@prefix" ending at the caret ({ start, query }), or null when the caret is not in a mention (e.g. inside an email address). */
export function mentionQueryAt(
  text: string,
  caret: number,
): { readonly start: number; readonly query: string } | null {
  if (caret < 1 || caret > text.length) return null;
  const match = MENTION_BEFORE_CARET.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[1]!;
  return { start: caret - query.length - 1, query };
}

/** Members matching query, case-insensitive: handle prefix matches first, then name prefix, then handle or name containing it; ties keep the given member order. */
export function filterMentionOptions<M extends RoomMember>(
  members: ReadonlyArray<M>,
  query: string,
): M[] {
  const needle = query.toLowerCase();
  const rank = (member: M) => {
    const handle = member.handle.toLowerCase();
    const name = member.name.toLowerCase();
    if (handle.startsWith(needle)) return 0;
    if (name.startsWith(needle)) return 1;
    if (handle.includes(needle) || name.includes(needle)) return 2;
    return null;
  };
  return members
    .filter((member) => !NEVER_SUGGESTED.has(member.handle.toLowerCase()))
    .flatMap((member) => {
      const score = rank(member);
      return score === null ? [] : [{ member, score }];
    })
    .sort((a, b) => a.score - b.score)
    .map(({ member }) => member);
}
