import {
  DEFAULT_SERVER_SETTINGS,
  MessageId,
  ProviderInstanceId,
  RunId,
  type ServerProvider,
  ThreadId,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { expect, it, vi } from "vite-plus/test";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { serverEnvironment } from "~/state/server";
import { CODEX, EFFORT_PROVIDERS, OPUS_HIGH } from "../details/effortProviders.fixture";
import { makeBot, makeBotProject } from "../testing/fixtures";
import {
  askRoomMember,
  createRoomTurnDeps,
  ROOM_TURN_TIMEOUT_MS,
  type RoomTurnDeps,
} from "./roomTurn";
import type { RoomsFile, StoredRoom } from "./roomTypes";

type Event = Parameters<Parameters<RoomTurnDeps["observe"]>[1]>[0];
const bot = makeBot();
const threadId = ThreadId.make("saved");
const thread = { environmentId: bot.ref.environmentId, threadId };
const messageId = MessageId.make("submission");
const runId = RunId.make("run");
const running = { id: runId, userMessageId: messageId, status: "running" } as const;
const active: Event = {
  runs: [running],
  activeRunId: runId,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
};
const completed: Event = { ...active, runs: [{ ...running, status: "completed" }] };
const stored: StoredRoom = {
  host: makeBot({ handle: "host" }).ref,
  hostCwd: "/host",
  key: "room",
  room: {
    id: "a",
    name: "Planning",
    members: [],
    messages: [],
    needsYou: false,
    createdAt: "now",
    memberThreads: { scout: threadId },
    lastSeen: {},
  },
};

function setup(initial = active) {
  const controller = new AbortController();
  const observed = Promise.withResolvers<void>();
  let emit: (event: Event) => void = () => {};
  let connection: (connected: boolean) => void = () => {};
  let deadline = Infinity;
  let fire = () => {};
  let allocated = 0;
  let file: RoomsFile = { version: 1, rooms: [stored.room, { ...stored.room, id: "b" }] };
  const cleanup = vi.fn();
  const deps = {
    model: vi
      .fn<RoomTurnDeps["model"]>()
      .mockReturnValue(createModelSelection(ProviderInstanceId.make("codex"), "gpt-test")),
    newThreadId: () => ThreadId.make("fresh-" + ++allocated),
    newMessageId: () => messageId,
    now: () => "2026-12-05T00:00:00.000Z",
    timer(delay, callback) {
      deadline = delay;
      fire = callback;
      return () => {
        deadline = Infinity;
      };
    },
    exists: vi.fn<RoomTurnDeps["exists"]>().mockResolvedValue(true),
    start: vi.fn<RoomTurnDeps["start"]>().mockResolvedValue(undefined),
    interrupt: vi.fn<RoomTurnDeps["interrupt"]>().mockResolvedValue(undefined),
    observe(_thread, notify) {
      emit = notify;
      notify(initial);
      observed.resolve();
      return cleanup;
    },
    connection(_env, notify) {
      connection = notify;
      notify(true);
      return () => {};
    },
    transcript: vi.fn<RoomTurnDeps["transcript"]>().mockResolvedValue([]),
    update: vi.fn<RoomTurnDeps["update"]>(async (_host, _cwd, change) => {
      file = change(file);
      return file;
    }),
  } satisfies RoomTurnDeps;
  const ask = (room = stored, member = bot) =>
    askRoomMember(deps, { stored: room, bot: member, prompt: "prompt", signal: controller.signal });
  return {
    deps,
    ask,
    observed: observed.promise,
    emit: (e: Event) => emit(e),
    controller,
    disconnect: () => connection(false),
    advanceTo: (ms: number) => {
      if (ms >= deadline) fire();
    },
    file: () => file,
    cleanup,
  };
}

function reply(text: string, sourceThreadId = threadId, id = runId, streaming = false) {
  return {
    sourceThreadId,
    item: { type: "assistant_message", runId: id, text, streaming },
  } as Awaited<ReturnType<RoomTurnDeps["transcript"]>>[number];
}

it("reads an already completed submission and returns its last settled local reply", async () => {
  const s = setup(completed);
  s.deps.transcript.mockResolvedValue([
    reply("first"),
    reply("answer"),
    reply("inherited", ThreadId.make("parent")),
    reply("another", threadId, RunId.make("another")),
    reply("partial", threadId, runId, true),
  ]);
  await expect(s.ask()).resolves.toEqual({ kind: "reply", text: "answer" });
  expect(s.deps.start).toHaveBeenCalledExactlyOnceWith(
    thread.environmentId,
    expect.objectContaining({
      threadId,
      dispatchMode: "queue",
      message: { messageId, text: "prompt", attachments: [], role: "user" },
    }),
  );
  expect(s.deps.start.mock.calls[0]![1]).not.toHaveProperty("bootstrap");
  expect(s.deps.update).not.toHaveBeenCalled();
  expect(s.cleanup).toHaveBeenCalledOnce();
});

it("ignores earlier queued and unrelated turns finishing or requesting input", async () => {
  const other = {
    ...running,
    id: RunId.make("earlier"),
    userMessageId: MessageId.make("earlier"),
    status: "completed",
  } as const;
  const s = setup({
    ...active,
    runs: [other, { ...running, status: "queued" }],
    activeRunId: other.id,
    hasPendingUserInput: true,
  });
  s.deps.transcript.mockResolvedValue([reply("own")]);
  const result = s.ask();
  await s.observed;
  s.emit({ ...active, runs: [{ ...other, id: RunId.make("unrelated") }] });
  await Promise.resolve();
  expect(s.deps.transcript).not.toHaveBeenCalled();
  s.emit(completed);
  await expect(result).resolves.toEqual({ kind: "reply", text: "own" });
});

it.each(["approval", "question"] as const)(
  "leaves a pending %s in the member thread",
  async (reason) => {
    const s = setup();
    const result = s.ask();
    await s.observed;
    s.emit({
      ...active,
      hasPendingApprovals: reason === "approval",
      hasPendingUserInput: reason === "question",
    });
    await expect(result).resolves.toEqual({ kind: "waiting", reason, thread });
    expect(s.deps.interrupt).not.toHaveBeenCalled();
  },
);

it.each(["disconnected", "aborted", "timeout", "failed"] as const)(
  "reports %s and releases the observer",
  async (reason) => {
    const s = setup();
    const result = s.ask();
    await s.observed;
    switch (reason) {
      case "disconnected":
        s.disconnect();
        break;
      case "aborted":
        s.controller.abort();
        break;
      case "timeout":
        expect(ROOM_TURN_TIMEOUT_MS).toBe(600_000);
        s.advanceTo(599_999);
        expect(s.deps.interrupt).not.toHaveBeenCalled();
        s.advanceTo(600_000);
        break;
      case "failed":
        s.emit({ ...active, runs: [{ ...running, status: "failed" }] });
        break;
    }
    await expect(result).rejects.toMatchObject({ reason });
    if (reason === "aborted" || reason === "timeout")
      expect(s.deps.interrupt).toHaveBeenCalledExactlyOnceWith(thread, messageId, runId);
    else expect(s.deps.interrupt).not.toHaveBeenCalled();
    expect(s.cleanup).toHaveBeenCalledOnce();
    expect(s.deps.start).toHaveBeenCalledOnce();
  },
);

it("rejects a completed turn without a settled local assistant reply", async () => {
  const s = setup(completed);
  await expect(s.ask()).rejects.toMatchObject({ reason: "no-reply" });
});

it("creates and persists distinct member threads for identically named rooms", async () => {
  const s = setup({ ...active, hasPendingApprovals: true });
  s.deps.exists.mockResolvedValue(false);
  for (const [index, id] of ["a", "b"].entries()) {
    const room = {
      ...stored.room,
      id,
      memberThreads: index === 0 ? {} : stored.room.memberThreads,
    };
    await s.ask({ ...stored, room });
    const input = s.deps.start.mock.calls[index]![1];
    expect(input.bootstrap?.createThread).toMatchObject({
      projectId: bot.ref.projectId,
      title: "Group Planning @scout",
      modelSelection: { instanceId: "codex", model: "gpt-test" },
      runtimeMode: "full-access",
    });
    expect(input).not.toHaveProperty("titleSeed");
    expect(s.file().rooms[index]?.memberThreads.scout).toBe(input.threadId);
    expect(s.deps.update).toHaveBeenCalledWith(stored.host, stored.hostCwd, expect.any(Function));
  }
  expect(s.file().rooms[0]!.memberThreads.scout).not.toBe(s.file().rooms[1]!.memberThreads.scout);
});

it("retries a rejected save with the submitted thread id and returns the reply", async () => {
  const s = setup(completed);
  s.deps.exists.mockResolvedValue(false);
  s.deps.update.mockRejectedValueOnce(new Error("write failed"));
  const fresh = ThreadId.make("fresh-1");
  s.deps.transcript.mockResolvedValue([reply("answer", fresh)]);

  await expect(s.ask()).resolves.toEqual({ kind: "reply", text: "answer" });
  expect(s.deps.start).toHaveBeenCalledOnce();
  expect(s.deps.update).toHaveBeenCalledTimes(2);
  for (const [, , change] of s.deps.update.mock.calls) {
    expect(change({ version: 1, rooms: [stored.room] }).rooms[0]?.memberThreads.scout).toBe(fresh);
  }
  expect(s.file().rooms[0]?.memberThreads.scout).toBe(fresh);
});

it.each(["reply", "approval", "failed", "aborted"] as const)(
  "reports a persistent save failure and preserves the %s outcome",
  async (outcome) => {
    const s = setup();
    s.deps.exists.mockResolvedValue(false);
    const error = new Error("write failed");
    s.deps.update.mockRejectedValue(error);
    const reported = Promise.withResolvers<void>();
    using warn = vi.spyOn(console, "warn").mockImplementation(() => reported.resolve());
    const fresh = ThreadId.make("fresh-1");
    s.deps.transcript.mockResolvedValue([reply("actual reply", fresh)]);
    const result = s.ask();
    await s.observed;
    await reported.promise;
    switch (outcome) {
      case "reply":
        s.emit(completed);
        await expect(result).resolves.toEqual({ kind: "reply", text: "actual reply" });
        break;
      case "approval":
        s.emit({ ...active, hasPendingApprovals: true });
        await expect(result).resolves.toEqual({
          kind: "waiting",
          reason: "approval",
          thread: { ...thread, threadId: fresh },
        });
        break;
      case "failed":
        s.emit({ ...active, runs: [{ ...running, status: "failed" }] });
        await expect(result).rejects.toMatchObject({ reason: "failed" });
        break;
      case "aborted":
        s.controller.abort();
        await expect(result).rejects.toMatchObject({ reason: "aborted" });
        break;
    }
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "Could not save room member thread",
      stored.room.id,
      bot.manifest.handle,
      fresh,
      error,
    );
    expect(s.deps.update).toHaveBeenCalledTimes(2);
    expect(s.deps.start).toHaveBeenCalledOnce();
  },
);

it("rejects before sending when the bot has no model", async () => {
  const s = setup();
  s.deps.model.mockReturnValue(null);
  const member = makeBot({ manifest: { model: null } });
  await expect(s.ask(stored, member)).rejects.toMatchObject({ reason: "no-model" });
  expect(s.deps.model).toHaveBeenCalledWith(member);
  expect(s.deps.start).not.toHaveBeenCalled();
});

it("only reuses a cached member thread while it is undeleted", async () => {
  using get = vi.spyOn(appAtomRegistry, "get");
  const shell = bot.chat!;
  const deps = createRoomTurnDeps();
  get.mockReturnValueOnce(shell);
  await expect(deps.exists(thread)).resolves.toBe(true);
  get.mockReturnValueOnce({ ...shell, deletedAt: "2026-12-05T00:00:00.000Z" });
  await expect(deps.exists(thread)).resolves.toBe(false);
});

it("resolves a member's model as its chat does: project, then a listed bot.json model, then the default", () => {
  const original = appAtomRegistry.get.bind(appAtomRegistry);
  let providers: ReadonlyArray<ServerProvider> | null = EFFORT_PROVIDERS;
  using _get = vi.spyOn(appAtomRegistry, "get").mockImplementation(((atom: never) => {
    if (atom === serverEnvironment.providersValueAtom(bot.ref.environmentId)) return providers;
    if (atom === serverEnvironment.settingsValueAtom(bot.ref.environmentId)) {
      return DEFAULT_SERVER_SETTINGS;
    }
    return original(atom);
  }) as never);
  const deps = createRoomTurnDeps();
  const listed = makeBot({ manifest: { provider: "codex", model: "gpt-6.3-astra" } });
  const unlisted = makeBot({ manifest: { provider: "codex", model: "gpt-test" } });
  const own = createModelSelection(CODEX, "gpt-6.3-astra", [
    { id: "reasoningEffort", value: "xhigh" },
  ]);
  const pinned = {
    ...unlisted,
    project: makeBotProject({ ...unlisted.project, defaultModelSelection: own }),
  };

  expect(deps.model(pinned)).toEqual(own);
  // Effort is written out as the drawer shows it: the model's default.
  expect(deps.model(listed)).toEqual(
    createModelSelection(CODEX, "gpt-6.3-astra", [{ id: "reasoningEffort", value: "medium" }]),
  );
  expect(deps.model(unlisted)).toEqual(OPUS_HIGH);
  providers = [];
  expect(deps.model(unlisted)).toBeNull();
});
