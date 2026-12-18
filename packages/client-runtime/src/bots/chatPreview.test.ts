import {
  EnvironmentId,
  MessageId,
  type OrchestrationV2ThreadTranscript,
  ThreadId,
  RunId,
  TurnItemId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";

import { scopedThreadKey } from "../environment/scoped.ts";
import {
  createBotPreviewStore,
  hasUserMention,
  latestMessage,
  previewLine,
  previewTargetsForBots,
  userMentionBody,
  type PreviewTarget,
} from "./chatPreview.ts";

const threadId = ThreadId.make("streaming-thread");
const updatedAt = DateTime.makeUnsafe("2026-09-04T00:00:01.000Z");
const base = {
  id: TurnItemId.make("item"),
  threadId,
  runId: RunId.make("live-run"),
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "completed",
  title: null,
  startedAt: updatedAt,
  completedAt: updatedAt,
  updatedAt,
} as const;
const messageId = MessageId.make("message");
const user = {
  ...base,
  type: "user_message",
  messageId,
  createdBy: "user",
  creationSource: "web",
  inputIntent: "turn_start",
  text: "question",
  attachments: [],
} as const;
const assistant = {
  ...base,
  type: "assistant_message",
  messageId,
  text: "answer",
  streaming: false,
} as const;
const streaming = { ...assistant, text: "partial", streaming: true };
const tool = { ...base, type: "command_execution", input: "command", output: "output" } as const;

function transcript(
  ...items: Array<OrchestrationV2ThreadTranscript["items"][number]["item"]>
): OrchestrationV2ThreadTranscript {
  return {
    threadId,
    title: "Bot Chat",
    updatedAt,
    items: items.map((item, position) => ({
      item,
      position,
      visibility: "local",
      sourceThreadId: threadId,
      sourceItemId: item.id,
    })),
  };
}

describe("latestMessage", () => {
  it.each([
    [transcript(user, assistant, tool, streaming), "answer", "assistant"],
    [transcript(assistant, user, streaming), "question", "user"],
    [transcript(user, { ...assistant, text: "" }), "", "assistant"],
  ] as const)("reads the last settled message %#", (input, text, role) => {
    expect(latestMessage(input)).toEqual({ role, text, at: DateTime.formatIso(updatedAt) });
  });

  it.each([transcript(), transcript(tool, streaming)])(
    "returns null without a settled message %#",
    (input) => {
      expect(latestMessage(input)).toBeNull();
    },
  );
});

describe("previewLine", () => {
  it.each([
    [
      "## Status\n> - **See** [the plan](https://example.org/plan) and `code`.",
      undefined,
      "Status See the plan and code.",
    ],
    ["# Check #42\n1. follow-up\n*   done", undefined, "Check #42 follow-up done"],
    ["a".repeat(121), undefined, "a".repeat(119) + "…"],
    ["😀abc", 3, "😀a…"],
    ["  Just\n this  ", 9, "Just this"],
    ["word", 1, "…"],
    ["word", 0, ""],
  ] as const)("formats a single line %#", (text, max, expected) => {
    expect(previewLine(text, max)).toBe(expected);
  });
});

describe("hasUserMention", () => {
  it.each([
    ["@user can you approve?", true],
    ["progress\n \t@USER, please review", true],
    ["first line\r\n@user", true],
    ["@user—ready?", true],
    ["email @username", false],
    ["@username", false],
    ["please ask @user", false],
    ["@user2", false],
  ] as const)("checks %j", (text, expected) => {
    expect(hasUserMention(text)).toBe(expected);
  });
});

describe("userMentionBody", () => {
  it.each([
    ["@user: choose", "choose"],
    ["@user - choose", "choose"],
    ["@user", ""],
    ["normal\n@user! choose\n@user second", "choose"],
    ["@username nope", null],
    ["no mention", null],
  ] as const)("extracts %j", (text, expected) => {
    expect(userMentionBody(text)).toBe(expected);
  });
});

function target(key: string, revision = "1", working = false): PreviewTarget {
  return {
    key,
    revision,
    working,
    threadId: ThreadId.make(key),
    environmentId: EnvironmentId.make("local"),
  };
}

it("targets only bot chats and scopes their keys and revisions", () => {
  const at = DateTime.formatIso(updatedAt);
  const chat = {
    latestRun: {
      runId: RunId.make("run"),
      status: "completed",
      requestedAt: at,
      startedAt: at,
      completedAt: at,
      assistantMessageId: null,
    },
  } as const;
  const chatRef = { environmentId: EnvironmentId.make("local"), threadId };
  const bot = { chat, chatRef, lastActivityAt: at, working: false };
  const remoteRef = { ...chatRef, environmentId: EnvironmentId.make("remote") };
  expect(
    previewTargetsForBots([
      bot,
      { ...bot, chat: null, chatRef: null },
      {
        ...bot,
        chat: { latestRun: null },
        chatRef: remoteRef,
        working: true,
      },
    ]),
  ).toEqual([
    { ...chatRef, key: scopedThreadKey(chatRef), revision: `${at}:${at}`, working: false },
    { ...remoteRef, key: scopedThreadKey(remoteRef), revision: `${at}:`, working: true },
  ]);
});

function setup() {
  const requests: Array<PromiseWithResolvers<OrchestrationV2ThreadTranscript | null>> = [];
  const fetch = vi.fn((_target: PreviewTarget) => {
    const request = Promise.withResolvers<OrchestrationV2ThreadTranscript | null>();
    requests.push(request);
    return request.promise;
  });
  const store = createBotPreviewStore(fetch);
  async function resolve(index: number, result: OrchestrationV2ThreadTranscript | null) {
    const request = requests[index]!;
    request.resolve(result);
    await request.promise;
  }
  return { store, fetch, requests, resolve };
}

describe("createBotPreviewStore", () => {
  it("deduplicates reads and publishes only changed previews", async () => {
    const { store, fetch, resolve } = setup();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const empty = store.getSnapshot();
    const targets = [target("a"), target("b")];
    store.want(targets);
    store.want(targets);
    expect(fetch.mock.calls.flat()).toEqual(targets);
    expect(store.getSnapshot()).toBe(empty);
    expect(store.peek("a")).toBeUndefined();
    await resolve(0, transcript(assistant));
    await resolve(1, transcript());
    const loaded = store.getSnapshot();
    expect(loaded).not.toBe(empty);
    expect(empty.size).toBe(0);
    expect(loaded.get("a")?.text).toBe("answer");
    expect(store.peek("b")).toBeNull();
    store.want(targets);
    expect(fetch).toHaveBeenCalledTimes(2);

    store.want([target("a", "2"), target("b")]);
    expect(store.getSnapshot()).toBe(loaded);
    await resolve(2, transcript(user));
    expect(store.peek("a")?.text).toBe("question");
    expect(loaded.get("a")?.text).toBe("answer");
    const refreshed = store.getSnapshot();
    store.want([target("a", "3"), target("b")]);
    await resolve(3, transcript(user));
    expect(store.getSnapshot()).toBe(refreshed);
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    store.want([]);
    expect(store.getSnapshot().size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("caps active reads at three and skips working and dropped queued targets", async () => {
    const { store, fetch, resolve } = setup();
    const ready = ["a", "b", "c", "d", "e"].map((key) => target(key));
    store.want([target("working", "1", true), ...ready]);
    expect(fetch.mock.calls.flat()).toEqual(ready.slice(0, 3));
    store.want([target("working", "1", true), ...ready.filter(({ key }) => key !== "d")]);
    await resolve(1, transcript());
    expect(fetch.mock.calls.flat()).toEqual([...ready.slice(0, 3), target("e")]);
    await resolve(0, transcript());
    store.want([target("working"), target("e")]);
    expect(fetch).toHaveBeenLastCalledWith(target("working"));
    await resolve(2, transcript(user));
    expect(store.peek("c")).toBeUndefined();
    await resolve(3, transcript());
    await resolve(4, transcript(assistant));
    expect(store.peek("working")?.text).toBe("answer");
  });

  it.each(["superseded", "dropped and re-added"])(
    "ignores a %s request, serializing reads per key",
    async (reason) => {
      const { store, fetch, resolve } = setup();
      const first = target("a");
      const next = reason === "superseded" ? target("a", "2") : first;
      store.want([first]);
      if (reason === "dropped and re-added") store.want([]);
      store.want([next]);
      expect(fetch).toHaveBeenCalledTimes(1);
      const before = store.getSnapshot();
      await resolve(0, transcript(assistant));
      expect(store.getSnapshot()).toBe(before);
      expect(fetch.mock.calls.flat()).toEqual([first, next]);
      await resolve(1, transcript(user));
      expect(store.peek("a")?.text).toBe("question");
    },
  );

  it("retains previous previews on failures and retries only a new revision", async () => {
    const { store, fetch, requests, resolve } = setup();
    store.want([target("a")]);
    await resolve(0, transcript(assistant));
    const before = store.getSnapshot();
    const targets = [target("a", "2"), target("b")];
    store.want(targets);
    await resolve(1, null);
    const rejected = requests[2]!;
    rejected.reject(new Error("offline"));
    await expect(rejected.promise).rejects.toThrow("offline");
    store.want(targets);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(store.getSnapshot()).toBe(before);
    expect(store.peek("b")).toBeUndefined();
    store.want([target("a", "3"), target("b", "2")]);
    await resolve(3, transcript(user));
    await resolve(4, transcript());
    expect(store.peek("a")?.role).toBe("user");
    expect(store.peek("b")).toBeNull();
  });
});
