import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { randomUUID } from "~/lib/utils";
import { decodeRoomKey } from "./roomKey";
import {
  addRoom,
  advanceLastSeen,
  appendRoomMessages,
  removeRoom,
  setMemberThread,
  setRoomNeedsYou,
  storedRoomKey,
} from "./roomStore";
import type { RoomsFile } from "./roomTypes";

const empty: RoomsFile = { version: 1, rooms: [] };
const draft = {
  id: "1",
  name: " Room ",
  createdAt: "today",
  members: [
    { handle: "a", name: "A" },
    { handle: "b", name: "B" },
  ],
};
const message = { id: "m", author: "a", text: "hello", at: "now" };

describe("room storage", () => {
  it("round-trips UUIDs", () => {
    const host = {
      environmentId: EnvironmentId.make(randomUUID()),
      projectId: ProjectId.make(randomUUID()),
    };
    const roomId = randomUUID();
    expect(decodeRoomKey(storedRoomKey(host, roomId))).toEqual({ ...host, roomId });
  });
  it("keeps membership state separate for identically named rooms", () => {
    const first = addRoom(empty, draft);
    const second = addRoom(first, { ...draft, id: "2" });
    const threaded = setMemberThread(second, "1", "a", "thread");
    const passed = advanceLastSeen(threaded, "1", "a", "m");
    expect(first.rooms[0]).toMatchObject({ name: "Room", memberThreads: {}, lastSeen: {} });
    expect(passed.rooms[0]).toMatchObject({
      memberThreads: { a: "thread" },
      lastSeen: { a: "m" },
      messages: [],
    });
    expect(removeRoom(passed, "1").rooms).toEqual([second.rooms[1]]);
    expect(passed.rooms[1]).toMatchObject({ memberThreads: {}, lastSeen: {} });
  });
  it("de-duplicates appends and changes the flag only when supplied", () => {
    const initial = setRoomNeedsYou(addRoom(empty, draft), "1", true);
    const appended = appendRoomMessages(initial, "1", [message, message]);
    expect(appended.rooms[0]).toMatchObject({ messages: [message], needsYou: true });
    expect(appendRoomMessages(appended, "1", [message])).toBe(appended);
    expect(appendRoomMessages(appended, "1", [message], false).rooms[0]?.needsYou).toBe(false);
    const many = Array.from({ length: 205 }, (_, i) => ({ ...message, id: String(i) }));
    expect(appendRoomMessages(appended, "1", many).rooms[0]?.messages).toEqual(many.slice(-200));
  });
  it("ignores unknown rooms", () => {
    expect(removeRoom(empty, "x")).toBe(empty);
    expect(setMemberThread(empty, "x", "a", "t")).toBe(empty);
    expect(advanceLastSeen(empty, "x", "a", "m")).toBe(empty);
    expect(appendRoomMessages(empty, "x", [message])).toBe(empty);
    expect(setRoomNeedsYou(empty, "x", true)).toBe(empty);
  });
});
