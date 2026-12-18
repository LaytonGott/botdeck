import { createElement, useLayoutEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";
import { makeBot } from "../testing/fixtures";
import { useBots } from "../useBots";
import { RoomRunnerHost, subscribeRoomRunEvents } from "./RoomRunnerHost";
import { askRoomMember, RoomTurnError } from "./roomTurn";
import type { RoomsFile, StoredRoom } from "./roomTypes";
import { useRoomRunner, useRunningRoomKeys } from "./useRoomRunner";
import { roomFiles, useRooms } from "./useRooms";

vi.mock("../useBots", () => ({ useBots: vi.fn() }));
vi.mock("./useRooms", () => ({ roomFiles: { update: vi.fn() }, useRooms: vi.fn() }));
vi.mock("./roomTurn", async (original) => ({
  ...(await original<typeof import("./roomTurn")>()),
  askRoomMember: vi.fn(),
  createRoomTurnDeps: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useLayoutEffect: vi.fn(),
}));

function readHooks(key: string) {
  const read = vi.fn(() => ({ room: useRoomRunner(key), keys: useRunningRoomKeys() }));
  function Probe() {
    read();
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return read.mock.results[0]!.value;
}

it("owns the run across consumers, rejects duplicate sends, and retains notices until the next send", async () => {
  const bot = makeBot();
  const other = makeBot({ handle: "scout", environmentId: "elsewhere" });
  const stored: StoredRoom = {
    key: "key",
    host: bot.ref,
    hostCwd: "/bots",
    room: {
      id: "r",
      name: "Planning",
      members: [bot.manifest],
      messages: [],
      lastSeen: {},
      memberThreads: {},
      needsYou: false,
      createdAt: "now",
    },
  };
  let file: RoomsFile = { version: 1, rooms: [stored.room] };
  vi.mocked(roomFiles.update).mockImplementation(async (_, __, change) => (file = change(file)));
  vi.mocked(useBots).mockReturnValue({
    bots: [other, bot],
    isPending: false,
    hasFailedReads: false,
  });
  vi.mocked(useRooms).mockReturnValue({
    rooms: [stored],
    isPending: false,
    createRoom: vi.fn(),
    deleteRoom: vi.fn(),
    updateRoom: vi.fn(),
    refresh: vi.fn(),
  });
  renderToStaticMarkup(createElement(RoomRunnerHost));
  const cleanup = vi.mocked(useLayoutEffect).mock.lastCall![0]();
  const listener = vi.fn<Parameters<typeof subscribeRoomRunEvents>[0]>();
  let done = Promise.withResolvers<void>();
  const unsubscribe = subscribeRoomRunEvents((envelope) => {
    listener(envelope);
    if (envelope.event.type === "done") done.resolve();
  });
  const started = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<Awaited<ReturnType<typeof askRoomMember>>>();
  vi.mocked(askRoomMember).mockImplementationOnce(() => {
    started.resolve();
    return answer.promise;
  });
  const read = () => readHooks(stored.key);
  try {
    read().room.send("first");
    read().room.send("duplicate");
    await started.promise;
    expect(read().keys.has(stored.key)).toBe(true);
    expect(read().room.speaking).toBe(bot.manifest.handle);
    expect(vi.mocked(askRoomMember).mock.calls[0]?.[1].bot).toBe(bot);
    answer.resolve({ kind: "reply", text: "hello" });
    await done.promise;
    expect(file.rooms[0]?.messages.map((m) => m.text)).toEqual(["first", "hello"]);
    const envelopes = listener.mock.calls.map(([e]) => e);
    expect(envelopes.map((e) => e.event.type)).toEqual(["speaking", "posted", "done"]);
    expect(
      envelopes.every(
        (e) =>
          e.roomKey === stored.key && e.roomName === "Planning" && e.runId === envelopes[0]!.runId,
      ),
    ).toBe(true);
    expect(read().keys.has(stored.key)).toBe(false);

    done = Promise.withResolvers<void>();
    vi.mocked(askRoomMember).mockRejectedValueOnce(new RoomTurnError({ reason: "failed" }));
    read().room.send("second");
    await done.promise;
    expect(read().room.notices).toMatchObject([{ kind: "failed" }]);
    expect(listener.mock.lastCall![0].runId).not.toBe(envelopes[0]!.runId);

    done = Promise.withResolvers<void>();
    const asking = Promise.withResolvers<void>();
    vi.mocked(askRoomMember).mockImplementationOnce(
      (_, { signal }) =>
        new Promise((__, reject) => {
          signal.addEventListener("abort", () => reject(new RoomTurnError({ reason: "aborted" })));
          asking.resolve();
        }),
    );
    read().room.send("third");
    expect(read().room.notices).toEqual([]);
    await asking.promise;
    read().room.stop();
    await done.promise;
    expect(listener.mock.lastCall![0].event).toEqual({ type: "done", reason: "aborted" });
    expect(read().room.running).toBe(false);

    done = Promise.withResolvers<void>();
    vi.mocked(roomFiles.update).mockRejectedValueOnce(new Error("disk full"));
    read().room.send("fourth");
    await done.promise;
    expect(read().room.lastError).toBe("disk full");
  } finally {
    unsubscribe();
    cleanup?.();
  }
});
