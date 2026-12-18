import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { countHostedRooms, hostedRoomsWarning } from "./hostedRooms";
import { roomFiles } from "./useRooms";

vi.mock("./useRooms", () => ({ roomFiles: { read: vi.fn() } }));

it("sums hosted rooms across projects despite missing, unreadable or stalled files", async () => {
  const members = ["a", "b", "missing", "unreadable", "stalled"].map((name) => ({
    environmentId: EnvironmentId.make(name),
    id: ProjectId.make(name),
    workspaceRoot: `/work/${name}`,
  }));
  const room = {
    id: "room",
    name: "Group",
    members: [],
    createdAt: "2026-01-01T00:00:00Z",
    messages: [],
    memberThreads: {},
    lastSeen: {},
    needsYou: false,
  };
  vi.mocked(roomFiles.read)
    .mockResolvedValueOnce({ version: 1, rooms: [room] })
    .mockResolvedValueOnce({ version: 1, rooms: [room, { ...room, id: "second" }] })
    .mockResolvedValueOnce({ version: 1, rooms: [] })
    .mockRejectedValueOnce(new Error("Read failed"))
    .mockReturnValueOnce(new Promise<never>(() => {}));

  vi.useFakeTimers();
  try {
    const onCount = vi.fn();
    void countHostedRooms(members).then(onCount);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onCount).toHaveBeenCalledWith(3);
  } finally {
    vi.useRealTimers();
  }
  for (const { environmentId, id, workspaceRoot } of members) {
    expect(roomFiles.read).toHaveBeenCalledWith({ environmentId, projectId: id }, workspaceRoot);
  }
});

it("warns only for hosted rooms and uses the matching plural form", () => {
  expect(hostedRoomsWarning(0)).toBeNull();
  expect(hostedRoomsWarning(1)).toBe(
    "This bot hosts 1 group chat. Removing it removes that chat from Bots.",
  );
  expect(hostedRoomsWarning(3)).toBe(
    "This bot hosts 3 group chats. Removing it removes those chats from Bots.",
  );
});
