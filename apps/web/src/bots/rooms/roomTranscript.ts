import { hasUserMention } from "../preview/botChatPreview";
import type { RoomMessage, RoomRunNotice } from "./roomTypes";

/** Messages by one author this close together share one avatar and name. */
const ROOM_GROUP_WINDOW_MS = 2 * 60 * 1000;

export type RoomTranscriptItem =
  | { readonly kind: "message"; readonly message: RoomMessage; readonly startsGroup: boolean }
  | { readonly kind: "notice"; readonly notice: RoomRunNotice; readonly key: string };

function sameGroup(previous: RoomMessage, next: RoomMessage): boolean {
  if (previous.author !== next.author) return false;
  const gap = Date.parse(next.at) - Date.parse(previous.at);
  return gap >= 0 && gap <= ROOM_GROUP_WINDOW_MS;
}

/** Messages oldest first with this run's notices after the message each names (unknown ids last). */
export function roomTranscriptItems(
  messages: ReadonlyArray<RoomMessage>,
  notices: ReadonlyArray<RoomRunNotice>,
): RoomTranscriptItem[] {
  const ids = new Set(messages.map((message) => message.id));
  const placed = new Map<string | null, RoomTranscriptItem[]>();
  const trailing: RoomTranscriptItem[] = [];
  notices.forEach((notice, index) => {
    const item: RoomTranscriptItem = { kind: "notice", notice, key: `notice-${index}` };
    const { afterMessageId } = notice;
    if (afterMessageId !== null && !ids.has(afterMessageId)) {
      trailing.push(item);
      return;
    }
    placed.set(afterMessageId, [...(placed.get(afterMessageId) ?? []), item]);
  });

  const items = [...(placed.get(null) ?? [])];
  let previous: RoomMessage | null = null;
  for (const message of messages) {
    const startsGroup =
      previous === null || items.at(-1)?.kind === "notice" || !sameGroup(previous, message);
    items.push({ kind: "message", message, startsGroup });
    items.push(...(placed.get(message.id) ?? []));
    previous = message;
  }
  items.push(...trailing);
  return items;
}

export interface RoomTextSegment {
  readonly kind: "text" | "mention";
  readonly text: string;
}

/**
 * Splits out lines that start with `@user`, as the runner reads them, so they can be highlighted.
 * Code fences stay whole inside a text segment; their `@user` lines are marked once rendered.
 */
export function splitUserMentionLines(text: string): RoomTextSegment[] {
  const segments: RoomTextSegment[] = [];
  let buffer: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (buffer.length > 0) segments.push({ kind: "text", text: buffer.join("\n") });
    buffer = [];
  };
  for (const line of text.split(/\r?\n/)) {
    const [, marker, rest] = /^\s*(`{3,}|~{3,})([\s\S]*)/.exec(line) ?? [];
    if (fence !== null) {
      if (marker?.startsWith(fence) && /^[ \t]*$/.test(rest ?? "")) fence = null;
      buffer.push(line);
    } else if (marker) {
      fence = marker;
      buffer.push(line);
    } else if (hasUserMention(line)) {
      flush();
      segments.push({ kind: "mention", text: line.trimStart() });
    } else {
      buffer.push(line);
    }
  }
  flush();
  return segments;
}
