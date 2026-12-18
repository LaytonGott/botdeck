import {
  EnvironmentId,
  MessageId,
  PlanId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import type { TimelineEntry, WorkLogEntry } from "~/session-logic";
import { makeStreamingTimelineFixture } from "~/test-fixtures";
import type { ChatMessage } from "~/types";
import { toBotChatItems } from "./botChatItems";

const at = "2026-12-04T04:59:00.000Z";
const options = { timeZone: "America/New_York" };

function message(
  id: string,
  role: ChatMessage["role"],
  overrides: Partial<ChatMessage> = {},
): TimelineEntry {
  const data = {
    id: MessageId.make(id),
    role,
    text: id,
    runId: null,
    streaming: false,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
  return { id, kind: "message", createdAt: data.createdAt, message: data };
}

function work(id: string, overrides: Partial<WorkLogEntry> = {}): TimelineEntry {
  return {
    id,
    kind: "work",
    createdAt: at,
    entry: { id, createdAt: at, tone: "tool", label: id, ...overrides },
  };
}

it("preserves bubble fields and attributes each message to its sender", () => {
  const threadId = ThreadId.make("sender");
  const linkedSender = { threadId, environmentId: EnvironmentId.make("remote"), title: "@bob" };
  const attachments = [
    {
      type: "image",
      id: "img",
      name: "a.png",
      mimeType: "image/png",
      sizeBytes: 42,
      previewUrl: "blob:img",
    },
  ] as const;
  const items = toBotChatItems(
    [
      message("plain", "user", { text: "", attachments }),
      message("routine", "user", {
        scheduledTaskId: ScheduledTaskId.make("timer"),
        senderThreadId: threadId,
      }),
      message("local", "user", { senderThreadId: threadId }),
      message("linked", "user", { linkedSender }),
      message("system", "system", { text: "!" }),
      message("dropped", "assistant", { text: "" }),
      message("stream", "assistant", { text: "", streaming: true }),
      message("reply", "assistant"),
    ],
    options,
  );
  expect(items.map((item) => item.id)).toEqual([
    "day:2026-12-03",
    "plain",
    "routine",
    "local",
    "linked",
    "details:system",
    "stream",
    "reply",
  ]);
  expect(items[1]).toEqual({
    kind: "message",
    id: "plain",
    role: "user",
    source: "you",
    text: "",
    at,
    streaming: false,
    attachments,
  });
  expect(items.filter((item) => item.kind === "message").map((item) => item.source)).toEqual([
    "you",
    "routine",
    "other",
    "other",
    "bot",
    "bot",
  ]);
  expect(items[5]).toMatchObject({
    steps: [{ id: "system", kind: "system", label: null, detail: "!" }],
  });
  expect(items[6]).toEqual({
    kind: "message",
    id: "stream",
    role: "bot",
    source: "bot",
    text: "",
    at,
    streaming: true,
    attachments: [],
  });
});

it("groups consecutive work, preserving lifecycle status, file order and failure tone", () => {
  const items = toBotChatItems(
    [
      message("before", "user"),
      work("a", { toolLifecycleStatus: "inProgress", changedFiles: ["b", "a"], command: "cmd" }),
      work("b", {
        toolLifecycleStatus: "completed",
        changedFiles: ["a", "c", "b"],
        command: "cmd",
        detail: "output",
      }),
      work("c", { toolLifecycleStatus: "failed" }),
      work("d", { toolLifecycleStatus: "declined" }),
      work("e", { toolLifecycleStatus: "stopped" }),
      work("f", { toolLifecycleStatus: "idle" }),
      message("after", "assistant"),
      work("g", { tone: "error" }),
    ],
    options,
  );
  expect(items.map((item) => item.id)).toEqual([
    "day:2026-12-03",
    "before",
    "details:a",
    "after",
    "details:g",
  ]);
  expect(items[2]).toMatchObject({
    at,
    running: true,
    failed: true,
    filesChanged: ["b", "a", "c"],
    steps: [
      {
        id: "a",
        kind: "work",
        status: "running",
        label: "a",
        detail: "cmd",
        tone: "tool",
        changedFiles: ["b", "a"],
      },
      { id: "b", status: "done", detail: "output" },
      { id: "c", status: "failed" },
      { id: "d", status: "failed" },
      { id: "e", status: "failed" },
      { id: "f", status: null, detail: null, changedFiles: [] },
    ],
  });
  expect(items[4]).toMatchObject({
    running: false,
    failed: true,
    steps: [{ status: null, tone: "error" }],
  });
});

it("keeps non-work steps in order and leaves their presentation labels to the UI", () => {
  const items = toBotChatItems(
    [
      {
        id: "p",
        kind: "proposed-plan",
        createdAt: at,
        proposedPlan: {
          id: PlanId.make("p"),
          runId: null,
          planMarkdown: "\n \n  # Uno\r\nDos",
          status: "active",
          createdAt: at,
          updatedAt: at,
        },
      },
      {
        id: "h",
        kind: "html-render",
        createdAt: at,
        runId: null,
        htmlRender: { attachmentId: "html", title: "", height: 100 },
      },
      {
        id: "a",
        kind: "mcp-app",
        createdAt: at,
        runId: null,
        sourceThreadId: ThreadId.make("t"),
        itemId: TurnItemId.make("i"),
        revision: "1",
        mcpApp: { attachmentId: "app", server: "s", tool: "t", resourceUri: "ui://a" },
      },
      { id: "s", kind: "sent-message", createdAt: at, runId: null, text: "Hola" },
      {
        id: "e",
        kind: "event",
        createdAt: at,
        projectedItem: makeStreamingTimelineFixture().visibleTurnItems[0]!,
      },
    ],
    options,
  );
  const step = { label: null, detail: null, status: null, tone: "info", changedFiles: [] };
  expect(items).toEqual([
    { kind: "day", id: "day:2026-12-03", at },
    {
      kind: "details",
      id: "details:p",
      at,
      running: false,
      failed: false,
      filesChanged: [],
      steps: [
        { ...step, id: "p", kind: "plan", detail: "# Uno" },
        { ...step, id: "h", kind: "html" },
        { ...step, id: "a", kind: "app" },
        { ...step, id: "s", kind: "sent", detail: "Hola" },
        { ...step, id: "e", kind: "event" },
      ],
    },
  ]);
});

it("inserts separators at local midnight only for days with a visible item", () => {
  const midnight = "2026-12-04T05:00:00.000Z";
  const empty = message("empty", "assistant", { createdAt: "2026-12-02T09:00:00.000Z", text: "" });
  expect(toBotChatItems([empty], options)).toEqual([]);
  const items = toBotChatItems(
    [
      empty,
      work("first"),
      message("late", "assistant"),
      message("sys", "system", { createdAt: midnight }),
      message("early", "user", { createdAt: midnight }),
    ],
    options,
  );
  expect(items.map((item) => item.id)).toEqual([
    "day:2026-12-03",
    "details:first",
    "late",
    "day:2026-12-04",
    "details:sys",
    "early",
  ]);
  expect(items[3]?.at).toBe(midnight);
});

it("folds commentary only into a following tool in the same run", () => {
  const projected = makeStreamingTimelineFixture().visibleTurnItems.find(
    (row) => row.item.type === "assistant_message",
  )!;
  if (projected.item.type !== "assistant_message") throw new Error("Expected an assistant fixture");
  const original = message("progress", "assistant");
  if (original.kind !== "message") throw new Error("Expected a message");
  const note = {
    ...original,
    projectedItem: { ...projected, item: { ...projected.item, phase: "commentary" as const } },
  };
  const tool = work("read", { runId: projected.item.runId, command: "read" });
  const answer = message("answer", "assistant");
  const items = toBotChatItems([note, tool, answer], options);
  expect(items.map((row) => row.id)).toEqual(["day:2026-12-03", "details:read", "answer"]);
  expect(items[1]).toMatchObject({ steps: [{ id: "read", progress: "progress" }] });
  expect(toBotChatItems([note, work("other")], options)[1]?.kind).toBe("message");
  expect(toBotChatItems([note], options)[1]?.kind).toBe("message");
  const final = {
    ...note,
    projectedItem: { ...projected, item: { ...projected.item, phase: "final_answer" as const } },
  };
  expect(toBotChatItems([final, tool], options)[1]?.kind).toBe("message");
});
