import { Predicate } from "effect";
import {
  advanceRound,
  buildRoomTurnPrompt,
  clampRoomText,
  deltaForMember,
  INITIAL_ROUND_STATE,
  isPass,
  mentionsUser,
  remainingBotMessages,
  speakersForRound,
  type RoundReply,
} from "./roomRounds";
import type { RoomTurnResult } from "./roomTurn";
import type { Room, RoomMember, RoomMessage, RoomRunEndReason, RoomRunNotice } from "./roomTypes";

export interface RoomRunnerDeps {
  askMember(input: {
    member: RoomMember;
    prompt: string;
    signal: AbortSignal;
  }): Promise<RoomTurnResult>;
  append(messages: ReadonlyArray<RoomMessage>, needsYou?: boolean): Promise<void>;
  advanceLastSeen(handle: string, messageId: string): Promise<void>;
  isAvailable(handle: string): boolean;
  now(): string;
  newId(): string;
}
export type RoomRunEvent =
  | { type: "speaking"; handle: string }
  | { type: "posted"; message: RoomMessage }
  | { type: "passed"; handle: string }
  | { type: "notice"; notice: RoomRunNotice }
  | { type: "done"; reason: RoomRunEndReason };

export async function runRoomTurn(
  deps: RoomRunnerDeps,
  room: Room,
  userText: string,
  signal: AbortSignal,
  onEvent?: (event: RoomRunEvent) => void,
): Promise<RoomRunEndReason> {
  const messages = [...room.messages];
  const lastSeen = new Map(Object.entries(room.lastSeen));
  const skipped = new Set<string>();
  const previousRounds: RoundReply[][] = [];
  const user = makeMessage("user", userText);

  function makeMessage(author: string, text: string): RoomMessage {
    return { id: deps.newId(), at: deps.now(), author, text: clampRoomText(text) };
  }

  async function run(): Promise<RoomRunEndReason> {
    await deps.append([user], false);
    messages.push(user);
    let state = INITIAL_ROUND_STATE;
    while (!signal.aborted) {
      const members = room.members.filter(({ handle }) => {
        const available = deps.isAvailable(handle);
        if (!available) skipped.add(handle);
        return available;
      });
      const speakers = speakersForRound({
        round: state.round + 1,
        members,
        userText: user.text,
        previousRounds,
        skipped,
      });
      if (!speakers.length) return "no-speakers";
      const replies: RoundReply[] = [];
      let posted = 0;
      for (const handle of speakers) {
        if (signal.aborted) return "aborted";
        if (!remainingBotMessages(state, posted)) return "max-messages";
        if (!deps.isAvailable(handle)) {
          skipped.add(handle);
          continue;
        }
        const member = members.find((m) => m.handle === handle)!;
        const prompt = buildRoomTurnPrompt({
          roomName: room.name,
          members,
          viewer: member,
          delta: deltaForMember(messages, lastSeen.get(handle)),
        });
        const afterMessageId = messages.at(-1)!.id;
        onEvent?.({ type: "speaking", handle });
        if (signal.aborted) return "aborted";
        let result: RoomTurnResult;
        try {
          result = await deps.askMember({ member, prompt, signal });
        } catch (error) {
          const failure =
            Predicate.isTagged(error, "RoomTurnError") && "reason" in error
              ? error.reason
              : undefined;
          if (signal.aborted || failure === "aborted") return "aborted";
          skipped.add(handle);
          onEvent?.({
            type: "notice",
            notice: {
              kind: "failed",
              handle,
              afterMessageId,
              message: error instanceof Error ? error.message : String(error),
              timedOut: failure === "timeout",
            },
          });
          continue;
        }
        if (signal.aborted) return "aborted";
        if (result.kind === "waiting") {
          await deps.append([], true);
          skipped.add(handle);
          onEvent?.({ type: "notice", notice: { ...result, handle, afterMessageId } });
          continue;
        }
        let cursor = afterMessageId;
        if (isPass(result.text)) {
          replies.push({ handle, outcome: "passed", text: "" });
          onEvent?.({ type: "passed", handle });
        } else {
          const message = makeMessage(handle, result.text);
          await deps.append([message], mentionsUser(message.text) || undefined);
          messages.push(message);
          replies.push({ handle, outcome: "posted", text: message.text });
          posted++;
          cursor = message.id;
          onEvent?.({ type: "posted", message });
        }
        await deps.advanceLastSeen(handle, cursor);
        lastSeen.set(handle, cursor);
      }
      if (signal.aborted) return "aborted";
      previousRounds.push(replies);
      state = advanceRound(state, replies);
      if (state.reason) return state.reason;
    }
    return "aborted";
  }

  let reason: RoomRunEndReason = "aborted";
  try {
    reason = await run();
    return reason;
  } finally {
    onEvent?.({ type: "done", reason });
  }
}
