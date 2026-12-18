import { hasUserMention } from "../preview/botChatPreview";
import {
  ROOM_MAX_BOT_MESSAGES,
  ROOM_MAX_MESSAGE_CHARS,
  ROOM_MAX_ROUNDS,
  type RoomMember,
  type RoomMessage,
} from "./roomTypes";

export const PASS_REPLY = "(pass)";

export function mentionedMembers(text: string, members: ReadonlyArray<RoomMember>): string[] {
  const handles = new Map(members.map(({ handle }) => [handle.toLowerCase(), handle]));
  handles.delete("user");
  const found = new Set<string>();
  for (const match of text.matchAll(/@([a-z0-9_-]+)/gi)) {
    const handle = handles.get(match[1]!.toLowerCase());
    if (handle) found.add(handle);
  }
  return [...found];
}

export function mentionsUser(text: string): boolean {
  return hasUserMention(text);
}

export function isPass(reply: string): boolean {
  return /^\(pass\)\.?$/i.test(reply.trim());
}

export function clampRoomText(text: string): string {
  return Array.from(text.trim()).slice(0, ROOM_MAX_MESSAGE_CHARS).join("");
}

export interface RoundReply {
  readonly handle: string;
  readonly outcome: "posted" | "passed" | "skipped";
  readonly text: string;
}

export function speakersForRound({
  round,
  members,
  userText,
  previousRounds,
  skipped,
}: {
  round: number;
  members: ReadonlyArray<RoomMember>;
  userText: string;
  previousRounds: ReadonlyArray<ReadonlyArray<RoundReply>>;
  skipped: ReadonlySet<string>;
}): string[] {
  const roster = members.map(({ handle }) => handle);
  const named = mentionedMembers(userText, members);
  const initial = named.length ? named : roster;
  if (round === 1) return initial.filter((handle) => !skipped.has(handle));

  const active = new Set(initial);
  const excluded = new Set(skipped);
  const nextMentions = new Set<string>();
  const passed = new Set<string>();
  const posters = new Set<string>();
  for (const [index, replies] of previousRounds.entries()) {
    const latest = index === previousRounds.length - 1;
    for (const reply of replies) {
      if (reply.outcome === "skipped") excluded.add(reply.handle);
      if (latest && reply.outcome === "passed") passed.add(reply.handle);
      if (reply.outcome !== "posted") continue;
      if (latest) posters.add(reply.handle);
      for (const handle of mentionedMembers(reply.text, members)) {
        if (handle === reply.handle) continue;
        if (latest) nextMentions.add(handle);
        else active.add(handle);
      }
    }
  }
  const continuing = roster.filter(
    (handle) =>
      active.has(handle) && !passed.has(handle) && !(posters.size === 1 && posters.has(handle)),
  );
  return [...new Set([...continuing, ...nextMentions])].filter((handle) => !excluded.has(handle));
}

export interface RoundState {
  readonly round: number;
  readonly botMessages: number;
  readonly done: boolean;
  readonly reason: "all-passed" | "needs-you" | "max-rounds" | "max-messages" | null;
}
export const INITIAL_ROUND_STATE: RoundState = {
  round: 0,
  botMessages: 0,
  done: false,
  reason: null,
};

export function advanceRound(state: RoundState, replies: ReadonlyArray<RoundReply>): RoundState {
  if (state.done) return state;
  const posted = replies.filter((reply) => reply.outcome === "posted");
  const round = state.round + 1;
  const botMessages = state.botMessages + posted.length;
  let reason: RoundState["reason"] = null;
  if (botMessages >= ROOM_MAX_BOT_MESSAGES) reason = "max-messages";
  else if (posted.some((reply) => mentionsUser(reply.text))) reason = "needs-you";
  else if (!posted.length) reason = "all-passed";
  else if (round >= ROOM_MAX_ROUNDS) reason = "max-rounds";
  return { round, botMessages, done: reason !== null, reason };
}

export function remainingBotMessages(state: RoundState, postedThisRound: number): number {
  return Math.max(0, ROOM_MAX_BOT_MESSAGES - state.botMessages - postedThisRound);
}

export function deltaForMember(
  messages: ReadonlyArray<RoomMessage>,
  lastSeenId: string | undefined,
): RoomMessage[] {
  return messages.slice(messages.findIndex((message) => message.id === lastSeenId) + 1);
}

export function buildRoomTurnPrompt({
  roomName,
  members,
  viewer,
  delta,
}: {
  roomName: string;
  members: ReadonlyArray<RoomMember>;
  viewer: RoomMember;
  delta: ReadonlyArray<RoomMessage>;
}): string {
  return [
    `Room: ${roomName}`,
    `Members: ${members.map((member) => `${member.name} (@${member.handle})`).join(", ")} and the user`,
    `You are ${viewer.name} (@${viewer.handle}).`,
    `Answer in 1-3 sentences, at most ${ROOM_MAX_MESSAGE_CHARS} characters. If you have nothing to add, reply with exactly "${PASS_REPLY}".`,
    "Use @handle to pull in a teammate. Start a line with @user only when the user must decide.",
    "New room messages:",
    ...delta.map((message) => `${message.author}: ${message.text}`),
  ].join("\n");
}
