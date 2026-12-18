import { Schema, Effect } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { createElement, useEffect } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { AppAtomRegistryProvider, appAtomRegistry } from "~/rpc/atomRegistry";
import type { Bot } from "../botRoster";
import { makeBot } from "../testing/fixtures";
import { useBots } from "../useBots";
import { addRoom, advanceLastSeen, setRoomNeedsYou, storedRoomKey } from "./roomStore";
import { encodeRoomsFile, ROOMS_FILE_PATH } from "./roomTypes";
import { roomFiles, useRooms, type RoomsApi } from "./useRooms";

vi.mock("../useBots", () => ({ useBots: vi.fn() }));
class WriteError extends Schema.TaggedError<WriteError>()("WriteError", {
  message: Schema.String,
}) {}
const disk = new Map<string, string>();
const read = vi.fn((path: string) => disk.get(path));
const write = vi.fn(async (path: string, contents: string) => {
  disk.set(path, contents);
});
type Request = {
  environmentId: string;
  input: { cwd: string; relativePath: string; allowMissing?: boolean };
};
const pathOf = ({ environmentId, input }: Request) =>
  [environmentId, input.cwd, input.relativePath].join("/");
vi.mock("~/state/projects", () => {
  const reads = Atom.family((key: string) =>
    Atom.make(() => {
      const request = JSON.parse(key) as Request;
      const contents = read(pathOf(request));
      if (!request.input.allowMissing && contents === undefined)
        return AsyncResult.fail(new Error("missing"));
      const bytes = new TextEncoder().encode(contents ?? "");
      const limit = 1024 * 1024;
      return AsyncResult.success({
        exists: contents !== undefined,
        contents: new TextDecoder().decode(bytes.subarray(0, limit)),
        truncated: bytes.length > limit,
      });
    }),
  );
  return {
    projectEnvironment: {
      readFile: (request: Request) => reads(JSON.stringify(request)),
      writeFile: {
        run: (_registry: unknown, request: Request & { input: { contents: string } }) =>
          Effect.tryPromise({
            try: () => write(pathOf(request), request.input.contents),
            catch: (error) => new WriteError({ message: String(error) }),
          }),
      },
    },
  };
});

function bot(handle: string, environmentId = "env") {
  return makeBot({ handle, name: handle, environmentId });
}
const a = bot("alpha"),
  b = bot("beta"),
  c = bot("gamma");
const path = (host: Bot) =>
  pathOf({
    environmentId: host.ref.environmentId,
    input: { cwd: host.project.workspaceRoot, relativePath: ROOMS_FILE_PATH },
  });
function seed(host: Bot, createdAt: string) {
  disk.set(
    path(host),
    encodeRoomsFile(
      addRoom({ version: 1, rooms: [] }, { id: "r", name: "Shared", members: [], createdAt }),
    ),
  );
}
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return { ...react, useEffect: vi.fn(react.useEffect) };
});

function renderRooms() {
  const observed = vi.fn<(api: RoomsApi) => void>();
  function Probe() {
    observed(useRooms());
    return null;
  }
  renderToStaticMarkup(createElement(AppAtomRegistryProvider, {}, createElement(Probe)));
  return observed.mock.lastCall![0];
}
beforeEach(() => {
  appAtomRegistry.reset();
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { setInterval: vi.fn(), setTimeout: vi.fn() }),
  );
  vi.mocked(useBots).mockReturnValue({ bots: [a, b, c], isPending: false, hasFailedReads: false });
  disk.clear();
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllGlobals());

it("lists hosted rooms, creates in the first member's folder and allows duplicate names", async () => {
  seed(a, "1");
  seed(b, "2");
  const api = renderRooms();
  expect(api.rooms.map(({ host, hostCwd, key }) => [host, hostCwd, key])).toEqual(
    [b, a].map((host) => [host.ref, host.project.workspaceRoot, storedRoomKey(host.ref, "r")]),
  );
  for (const input of [
    { name: "", members: [a, b] },
    { name: "a".repeat(61), members: [a, b] },
    { name: "x", members: [a] },
    { name: "x", members: [a, bot("away", "other")] },
  ]) {
    expect(await api.createRoom(input)).toMatchObject({ ok: false });
  }
  expect(write).not.toHaveBeenCalled();
  expect(await api.createRoom({ name: " Shared ", members: [b, a] })).toMatchObject({ ok: true });
  expect(write).toHaveBeenCalledWith(path(b), expect.any(String));
  expect(
    renderRooms().rooms.filter(
      ({ room, host }) => host.projectId === b.ref.projectId && room.name === "Shared",
    ),
  ).toHaveLength(2);
});

it("serializes overlapping updates and keeps a failed write out of the list", async () => {
  seed(a, "1");
  const api = renderRooms();
  const key = storedRoomKey(a.ref, "r");
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  write.mockImplementationOnce(async (file, contents) => {
    started.resolve();
    await release.promise;
    disk.set(file, contents);
  });
  const first = api.updateRoom(key, (file, id) => setRoomNeedsYou(file, id, true));
  const second = api.updateRoom(key, (file, id) => advanceLastSeen(file, id, "beta", "m"));
  await started.promise;
  expect(write).toHaveBeenCalledTimes(1);
  release.resolve();
  await Promise.all([first, second]);
  expect(renderRooms().rooms[0]?.room).toMatchObject({ needsYou: true, lastSeen: { beta: "m" } });
  write.mockRejectedValueOnce(new Error("disk full"));
  await expect(api.deleteRoom(key)).rejects.toThrow("disk full");
  expect(renderRooms().rooms).toHaveLength(1);
});

it("refuses to overwrite malformed room files", async () => {
  disk.set(path(a), "{");
  const api = renderRooms();
  expect(api.rooms).toEqual([]);
  const message = "Could not read .bot/rooms.json of alpha; nothing was written.";
  await expect(api.deleteRoom(storedRoomKey(a.ref, "r"))).rejects.toThrow(message);
  await expect(api.createRoom({ name: "test", members: [a, b] })).rejects.toThrow(message);
  expect(write).not.toHaveBeenCalled();
});

it("keeps all rooms and evicts only the oldest messages across transcripts", async () => {
  seed(a, "1");
  const base = (await roomFiles.read(a.ref, a.project.workspaceRoot)).rooms[0]!;
  const rooms = ["first", "second", "third"].map((id, index) => ({
    ...base,
    id,
    needsYou: true,
    extraMetadata: { archived: false },
    members: [{ handle: "beta", name: "Beta" }],
    memberThreads: { beta: id },
    lastSeen: { beta: "previous" },
    messages: Array.from({ length: 100 }, (_, i) => {
      const at = String(i * 3 + index).padStart(3, "0");
      return { id: at, author: "beta", at, text: "😀".repeat(1000) };
    }),
  }));
  await roomFiles.update(a.ref, a.project.workspaceRoot, (file) => ({ ...file, rooms }));
  const saved = disk.get(path(a))!;
  expect(Buffer.byteLength(saved)).toBeLessThanOrEqual(1024 * 1024);
  const loaded = await roomFiles.read(a.ref, a.project.workspaceRoot);
  const kept = loaded.rooms.flatMap((room) => room.messages.map(({ at }) => at)).sort();
  expect(kept.length).toBeGreaterThan(0);
  expect(kept.length).toBeLessThan(300);
  const oneMore = rooms.map((room) => ({
    ...room,
    messages: room.messages.filter(({ at }) => Number(at) >= Number(kept[0]) - 1),
  }));
  expect(
    Buffer.byteLength(JSON.stringify({ ...loaded, rooms: oneMore }, null, 2) + "\n"),
  ).toBeGreaterThan(1024 * 1024);
  expect(loaded.rooms).toEqual(
    rooms.map((room) => ({
      ...room,
      messages: room.messages.filter(({ at }) => at >= kept[0]!),
    })),
  );
});

it("includes the final newline in the byte limit and refuses oversized metadata", async () => {
  seed(a, "1");
  const file = await roomFiles.read(a.ref, a.project.workspaceRoot);
  const room = file.rooms[0]!;
  const padding = 1024 * 1024 - Buffer.byteLength(encodeRoomsFile(file));
  const exact = { ...file, rooms: [{ ...room, name: room.name + "x".repeat(padding) }] };
  const saved = encodeRoomsFile(exact);
  expect(saved.endsWith("\n")).toBe(true);
  expect(Buffer.byteLength(saved)).toBe(1024 * 1024);
  await expect(
    roomFiles.update(a.ref, a.project.workspaceRoot, () => ({
      ...exact,
      rooms: exact.rooms.map((r) => ({ ...r, name: r.name + "x" })),
    })),
  ).rejects.toThrow(/metadata exceeds 1 MiB/);
  expect(write).not.toHaveBeenCalled();
});

it("refuses a truncated read even when the returned prefix is valid JSON", async () => {
  seed(a, "1");
  disk.set(path(a), disk.get(path(a))!.padEnd(1024 * 1024 + 1));
  const api = renderRooms();
  expect(api.rooms).toEqual([]);
  await expect(roomFiles.read(a.ref, a.project.workspaceRoot)).rejects.toThrow(
    /truncated at 1 MiB/,
  );
  await expect(api.deleteRoom(storedRoomKey(a.ref, "r"))).rejects.toThrow(/truncated at 1 MiB/);
  expect(write).not.toHaveBeenCalled();
});

it("shares one focus refresh across consumers and refreshes only the opened host", () => {
  renderRooms();
  // Attach each consumer's focus effect as a client mount would.
  const first = vi.mocked(useEffect).mock.lastCall![0]();
  const api = renderRooms();
  const second = vi.mocked(useEffect).mock.lastCall![0]();
  const refresh = vi.spyOn(appAtomRegistry, "refresh");
  try {
    read.mockClear();
    seed(c, "3");
    window.dispatchEvent(new Event("focus"));
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(renderRooms().rooms[0]?.host).toEqual(c.ref);
    expect(read.mock.calls.flat().sort()).toEqual([a, b, c].map(path).sort());
    read.mockClear();
    api.refresh(storedRoomKey(c.ref, "r"));
    renderRooms();
    expect(read.mock.calls).toEqual([[path(c)]]);
    expect(window.setInterval).not.toHaveBeenCalled();
    expect(window.setTimeout).not.toHaveBeenCalled();
  } finally {
    refresh.mockRestore();
    first?.();
    second?.();
  }
});
