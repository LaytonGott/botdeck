import { EnvironmentId, MessageId, type RunId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import { makeStreamingTimelineFixture, makeThreadFixture } from "~/test-fixtures";
import { orchestrationEnvironment } from "../../state/orchestration";
import { botPreviewStore } from "../preview/useBotChatPreviews";
import { roomThreadTitle } from "../rooms/roomTypes";
import {
  botCopyForThread,
  botHandleFromChatTitle,
  botNotificationCopy,
  isRoomThreadTitle,
} from "./botNotification";

it.each([
  [roomThreadTitle("Launch plan", "scout"), true],
  ["Group Team @scout", true],
  ["Bot Chat @scout", false],
  ["My thread", false],
  ["Group chat", false],
  ["Group Team @Scout!", false],
] as const)("recognizes room thread title %j", (title, expected) => {
  expect(isRoomThreadTitle(title)).toBe(expected);
});

vi.mock("../../state/orchestration", () => ({
  orchestrationEnvironment: { threadTranscript: { label: "transcript", run: vi.fn() } },
}));

it.each([
  ["Bot Chat @scout", "scout"],
  ["Bot Chat @scout-2", "scout-2"],
  ["Bot Chat @scout extra", null],
  ["Bot Chat @scout\n", null],
  ["My thread", null],
  ["Group Team @scout", null],
] as const)("recognizes the exact bot chat title %j", (title, handle) => {
  expect(botHandleFromChatTitle(title)).toBe(handle);
});

const completion = {
  threadTitle: "Bot Chat @scout",
  kind: "completion",
  fallbackTitle: "Thread completed",
  latestText: null,
} as const;

it("keeps T3 copy for ordinary threads and identifies the bot for input requests", () => {
  const input = { ...completion, kind: "input", fallbackTitle: "Approval needed" } as const;
  expect(botNotificationCopy({ ...input, threadTitle: "My thread" })).toBeNull();
  expect(botNotificationCopy(input)).toEqual({
    title: "Your turn: @scout",
    body: "Approval needed",
  });
});

it.each([
  [null, "@scout replied", "Thread completed"],
  ["**Done**\nwith the draft.", "@scout replied", "Done with the draft."],
  ["Posted.\n  @user approve the draft?  \nThanks!", "Your turn: @scout", "approve the draft?"],
  ["@user: approve the draft?", "Your turn: @scout", "approve the draft?"],
  ["@user", "Your turn: @scout", "@user"],
  ["Posted.\n@user", "Your turn: @scout", "Posted. @user"],
  ["one\n@user " + "a".repeat(141), "Your turn: @scout", "a".repeat(140)],
  ["a".repeat(141), "@scout replied", "a".repeat(139) + "…"],
] as const)("formats the completion body %#", (latestText, title, body) => {
  expect(botNotificationCopy({ ...completion, latestText })).toEqual({ title, body });
});

it.each([
  ["@user approve the draft?", "Your turn: @scout", "approve the draft?"],
  ["Draft ready.", "@scout replied", "Draft ready."],
  [null, "@scout replied", "Thread completed"],
] as const)(
  "reads only the completed bot turn with the roster closed %#",
  async (reply, title, body) => {
    using cached = vi
      .spyOn(botPreviewStore, "peek")
      .mockReturnValue(
        reply?.startsWith("@user")
          ? undefined
          : { role: "assistant", text: "@user stale preview", at: null },
      );
    const { base, threadId, runId, historyRunId, time } = makeStreamingTimelineFixture();
    const environmentId = EnvironmentId.make("remote");
    const thread = makeThreadFixture({
      id: threadId,
      environmentId,
      title: completion.threadTitle,
      latestRun: {
        runId,
        status: "completed",
        requestedAt: time(0),
        startedAt: time(1),
        completedAt: time(5),
        assistantMessageId: null,
      },
    });
    const assistant = (turn: RunId, position: number, text: string) => {
      const item = {
        ...base("reply-" + position, turn, position),
        type: "assistant_message",
        messageId: MessageId.make("message-" + position),
        streaming: false,
        text,
      } as const;
      return {
        item,
        position,
        sourceThreadId: threadId,
        sourceItemId: item.id,
        visibility: "local",
      } as const;
    };
    const items = [assistant(historyRunId, 1, "@user earlier turn")];
    if (reply !== null)
      items.push(assistant(runId, 2, "@user superseded"), assistant(runId, 3, reply));
    const run = vi.mocked(orchestrationEnvironment.threadTranscript.run).mockClear();
    run.mockReturnValue(
      Effect.succeed({ threadId, title: thread.title, updatedAt: items[0]!.item.updatedAt, items }),
    );
    const registry = AtomRegistry.make();
    try {
      await expect(
        botCopyForThread(registry, thread, "completion", completion.fallbackTitle),
      ).resolves.toEqual({ title, body });
      expect(run).toHaveBeenCalledExactlyOnceWith(registry, { environmentId, input: { threadId } });
      expect(cached).not.toHaveBeenCalled();
    } finally {
      registry.dispose();
    }
  },
);
