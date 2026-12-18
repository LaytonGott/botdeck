import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { runRoomTurn, type RoomRunnerDeps, type RoomRunEvent } from "./roomRunner";
import { RoomTurnError, type RoomTurnResult } from "./roomTurn";
import type { Room } from "./roomTypes";

function reply(text: string): RoomTurnResult {
  return { kind: "reply", text };
}
function setup(handles = ["editor", "scout"]) {
  const room: Room = {
    id: "r",
    name: "Planning",
    members: handles.map((handle) => ({ handle, name: handle })),
    messages: [],
    needsYou: false,
    createdAt: "now",
    lastSeen: {},
    memberThreads: {},
  };
  let id = 0;
  const deps = {
    askMember: vi.fn<RoomRunnerDeps["askMember"]>().mockResolvedValue(reply("(pass)")),
    isAvailable: vi.fn<RoomRunnerDeps["isAvailable"]>().mockReturnValue(true),
    advanceLastSeen: vi.fn<RoomRunnerDeps["advanceLastSeen"]>().mockResolvedValue(undefined),
    append: vi.fn<RoomRunnerDeps["append"]>().mockResolvedValue(undefined),
    newId: () => String(++id),
    now: () => "now",
  };
  const events: RoomRunEvent[] = [];
  const controller = new AbortController();
  const run = (text = "hello", initial = room) =>
    runRoomTurn(deps, initial, text, controller.signal, (e) => events.push(e));
  const asked = () => deps.askMember.mock.calls.map(([{ member }]) => member.handle);
  return { deps, room, events, controller, run, asked };
}

it("saves the clamped user message first and waits for each speaker, in order", async () => {
  const { deps, events, run, asked } = setup();
  const started = Promise.withResolvers<void>();
  const first = Promise.withResolvers<RoomTurnResult>();
  deps.askMember.mockImplementationOnce(() => {
    started.resolve();
    return first.promise;
  });
  const done = run("a".repeat(2500));
  await started.promise;
  expect(deps.append.mock.calls).toEqual([
    [[{ id: "1", author: "user", text: "a".repeat(2000), at: "now" }], false],
  ]);
  expect(asked()).toEqual(["editor"]);
  first.resolve(reply("(pass)"));
  expect(await done).toBe("all-passed");
  expect(asked()).toEqual(["editor", "scout"]);
  expect(deps.append).toHaveBeenCalledTimes(1);
  expect(deps.advanceLastSeen.mock.calls).toEqual([
    ["editor", "1"],
    ["scout", "1"],
  ]);
  expect(events.map((e) => e.type)).toEqual(["speaking", "passed", "speaking", "passed", "done"]);
});

it.each([
  [2, 6, "max-rounds"],
  [6, 10, "max-messages"],
] as const)("caps a run with %i chatty members", async (count, posts, reason) => {
  const { deps, run, events } = setup(Array.from({ length: count }, (_, i) => String(i)));
  deps.askMember.mockResolvedValue(reply("b".repeat(2500)));
  expect(await run()).toBe(reason);
  expect(deps.askMember).toHaveBeenCalledTimes(posts);
  expect(events.filter((e) => e.type === "posted")).toHaveLength(posts);
  expect(
    deps.append.mock.calls.slice(1).every(([[message]]) => message?.text === "b".repeat(2000)),
  ).toBe(true);
});

it("routes a user mention and then a teammate mention, with per-member deltas", async () => {
  const { deps, run, room, asked } = setup();
  deps.askMember.mockResolvedValueOnce(reply("ask @scout"));
  const old = { id: "old", author: "user", text: "already seen", at: "then" };
  expect(
    await run("@editor start", { ...room, messages: [old], lastSeen: { editor: "old" } }),
  ).toBe("all-passed");
  expect(asked()).toEqual(["editor", "scout"]);
  const prompts = deps.askMember.mock.calls.map(
    ([{ prompt }]) => prompt.split("New room messages:\n")[1],
  );
  expect(prompts).toEqual([
    "user: @editor start",
    "user: already seen\nuser: @editor start\neditor: ask @scout",
  ]);
  expect(deps.advanceLastSeen.mock.calls).toEqual([
    ["editor", "2"],
    ["scout", "2"],
  ]);
});

it("does not repeat a lone poster or flag a mid-line user mention", async () => {
  const { deps, run, asked } = setup();
  deps.askMember.mockResolvedValue(reply("thanks @user"));
  expect(await run("@editor start")).toBe("no-speakers");
  expect(asked()).toEqual(["editor"]);
  expect(deps.append.mock.calls[1]?.[1]).toBeUndefined();
});

it("flags a line-start user mention before asking the next speaker, then finishes the round", async () => {
  const { deps, run, asked } = setup();
  deps.askMember.mockResolvedValueOnce(reply("next\n@user decide"));
  deps.askMember.mockImplementationOnce(async () => {
    expect(deps.append.mock.calls.at(-1)?.[1]).toBe(true);
    return reply("ok");
  });
  expect(await run()).toBe("needs-you");
  expect(asked()).toEqual(["editor", "scout"]);
  expect(deps.append.mock.calls.at(-1)?.[1]).toBeUndefined();
});

it("skips unavailable, waiting, failed and timed out bots while the others continue", async () => {
  const { deps, run, asked, events } = setup([
    "gone",
    "waiting",
    "failed",
    "timeout",
    "editor",
    "scout",
  ]);
  const thread = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("room") };
  deps.isAvailable.mockImplementation((handle) => handle !== "gone");
  deps.askMember
    .mockResolvedValueOnce({ kind: "waiting", reason: "approval", thread })
    .mockRejectedValueOnce(new RoomTurnError({ reason: "failed" }))
    .mockRejectedValueOnce(new RoomTurnError({ reason: "timeout" }))
    .mockResolvedValueOnce(reply("hello"))
    .mockResolvedValueOnce(reply("hi"));
  expect(await run()).toBe("all-passed");
  expect(asked()).toEqual(["waiting", "failed", "timeout", "editor", "scout", "editor", "scout"]);
  expect(deps.append.mock.calls[1]).toEqual([[], true]);
  expect(events.filter((e) => e.type === "notice").map((e) => e.notice)).toEqual([
    { kind: "waiting", handle: "waiting", reason: "approval", thread, afterMessageId: "1" },
    { kind: "failed", handle: "failed", timedOut: false, message: "failed", afterMessageId: "1" },
    { kind: "failed", handle: "timeout", timedOut: true, message: "timeout", afterMessageId: "1" },
  ]);
  expect(deps.advanceLastSeen.mock.calls).toEqual([
    ["editor", "2"],
    ["scout", "3"],
    ["editor", "3"],
    ["scout", "3"],
  ]);
});

it("aborts the in-flight ask without posting or moving its cursor", async () => {
  const { deps, controller, run, asked, events } = setup();
  const started = Promise.withResolvers<void>();
  deps.askMember.mockImplementation(
    ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new RoomTurnError({ reason: "aborted" })), {
          once: true,
        });
        started.resolve();
      }),
  );
  const done = run();
  await started.promise;
  controller.abort();
  expect(await done).toBe("aborted");
  expect(asked()).toEqual(["editor"]);
  expect(deps.append).toHaveBeenCalledTimes(1);
  expect(deps.advanceLastSeen).not.toHaveBeenCalled();
  expect(events).toEqual([
    { type: "speaking", handle: "editor" },
    { type: "done", reason: "aborted" },
  ]);
});
