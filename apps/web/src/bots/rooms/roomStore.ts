// Writes for one host are queued in this window. Every update reads, modifies and writes a fresh
// file. appendRoomMessages de-duplicates by message id so a lost race can be re-applied.
// Two windows running the same room at once is accepted (no lock).
import type { ScopedProjectRef } from "@t3tools/contracts";
import { encodeRoomKey } from "./roomKey";
import { ROOM_MAX_STORED_MESSAGES, type Room, type RoomMessage, type RoomsFile } from "./roomTypes";

export function storedRoomKey(host: ScopedProjectRef, roomId: string) {
  return encodeRoomKey({ ...host, roomId });
}

export function addRoom(
  file: RoomsFile,
  input: Pick<Room, "id" | "name" | "members" | "createdAt">,
): RoomsFile {
  const room: Room = {
    ...input,
    name: input.name.trim(),
    memberThreads: {},
    lastSeen: {},
    needsYou: false,
    messages: [],
  };
  return { ...file, rooms: [...file.rooms, room] };
}

export function removeRoom(file: RoomsFile, roomId: string): RoomsFile {
  const rooms = file.rooms.filter((room) => room.id !== roomId);
  return rooms.length === file.rooms.length ? file : { ...file, rooms };
}

function changeRoom(file: RoomsFile, roomId: string, change: (room: Room) => Room): RoomsFile {
  const index = file.rooms.findIndex((room) => room.id === roomId);
  const room = file.rooms[index];
  if (!room) return file;
  const next = change(room);
  return next === room ? file : { ...file, rooms: file.rooms.with(index, next) };
}

export function appendRoomMessages(
  file: RoomsFile,
  roomId: string,
  messages: ReadonlyArray<RoomMessage>,
  needsYou?: boolean,
) {
  return changeRoom(file, roomId, (room) => {
    const ids = new Set(room.messages.map((message) => message.id));
    const added = messages.filter(({ id }) => {
      if (ids.has(id)) return false;
      ids.add(id);
      return true;
    });
    const flag = needsYou ?? room.needsYou;
    if (!added.length && flag === room.needsYou) return room;
    return {
      ...room,
      needsYou: flag,
      messages: [...room.messages, ...added].slice(-ROOM_MAX_STORED_MESSAGES),
    };
  });
}

export function setRoomNeedsYou(file: RoomsFile, roomId: string, needsYou: boolean) {
  return changeRoom(file, roomId, (room) =>
    room.needsYou === needsYou ? room : { ...room, needsYou },
  );
}

export function setMemberThread(file: RoomsFile, roomId: string, handle: string, threadId: string) {
  return changeRoom(file, roomId, (room) => ({
    ...room,
    memberThreads: { ...room.memberThreads, [handle]: threadId },
  }));
}

export function advanceLastSeen(
  file: RoomsFile,
  roomId: string,
  handle: string,
  messageId: string,
) {
  return changeRoom(file, roomId, (room) => ({
    ...room,
    lastSeen: { ...room.lastSeen, [handle]: messageId },
  }));
}
