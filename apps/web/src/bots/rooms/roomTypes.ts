import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";
import { Effect, Option, Schema } from "effect";

export const ROOM_MIN_MEMBERS = 2;
export const ROOM_MAX_MEMBERS = 6;
export const ROOM_MAX_ROUNDS = 3;
export const ROOM_MAX_BOT_MESSAGES = 10;
export const ROOM_MAX_STORED_MESSAGES = 200;
export const ROOM_MAX_MESSAGE_CHARS = 2000;
export const ROOM_NAME_MAX_LENGTH = 60;
export const ROOMS_FILE_PATH = ".bot/rooms.json";

const ROOMS_FILE_MAX_BYTES = 1024 * 1024;
const utf8 = new TextEncoder();

function storedStruct<Fields extends Schema.Struct.Fields>(fields: Fields) {
  return Schema.StructWithRest(Schema.Struct(fields), [
    Schema.Record(Schema.String, Schema.Unknown),
  ]);
}

const MemberSchema = storedStruct({ handle: Schema.String, name: Schema.String });
export type RoomMember = typeof MemberSchema.Type;
const MessageSchema = storedStruct({
  id: Schema.String,
  author: Schema.String,
  text: Schema.String,
  at: Schema.String,
});
export type RoomMessage = typeof MessageSchema.Type;
const memberMap = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.withDecodingDefaultKey(Effect.sync(() => ({}))),
);
const RoomSchema = storedStruct({
  id: Schema.String,
  name: Schema.String,
  members: Schema.Array(MemberSchema),
  messages: Schema.Array(MessageSchema),
  needsYou: Schema.Boolean,
  createdAt: Schema.String,
  memberThreads: memberMap,
  lastSeen: memberMap,
});
export type Room = typeof RoomSchema.Type;
export const RoomsFile = storedStruct({
  version: Schema.Literal(1),
  rooms: Schema.Array(RoomSchema),
});
export type RoomsFile = typeof RoomsFile.Type;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(RoomsFile));

export function parseRoomsFile(contents: string | null | undefined): RoomsFile | null {
  if (contents == null || contents === "") return { version: 1, rooms: [] };
  return Option.getOrNull(decode(contents));
}

export function decodeRoomsFile(contents: string | null | undefined): RoomsFile {
  return parseRoomsFile(contents) ?? { version: 1, rooms: [] };
}

export function encodeRoomsFile(file: RoomsFile): string {
  const rooms = file.rooms.map((room) => ({
    ...room,
    messages: room.messages.slice(-ROOM_MAX_STORED_MESSAGES),
  }));
  const serialize = (savedRooms: RoomsFile["rooms"]) =>
    JSON.stringify({ ...file, rooms: savedRooms }, null, 2) + "\n";
  const full = serialize(rooms);
  if (utf8.encode(full).byteLength <= ROOMS_FILE_MAX_BYTES) return full;

  let fitting = serialize(rooms.map((room) => ({ ...room, messages: [] })));
  if (utf8.encode(fitting).byteLength > ROOMS_FILE_MAX_BYTES) {
    throw new Error(
      "Room metadata exceeds 1 MiB. Reduce the metadata in .bot/rooms.json before saving.",
    );
  }

  const oldestFirst = rooms
    .flatMap((room, roomIndex) => room.messages.map(({ at }, index) => ({ at, roomIndex, index })))
    .sort((a, b) => a.at.localeCompare(b.at));
  const ranks = rooms.map((room) => room.messages.map(() => 0));
  oldestFirst.forEach(({ roomIndex, index }, rank) => {
    ranks[roomIndex]![index] = rank;
  });

  // Find the smallest eviction count whose full pretty-printed payload fits.
  let tooLarge = 0;
  let fits = oldestFirst.length;
  while (fits - tooLarge > 1) {
    const count = Math.floor((fits + tooLarge) / 2);
    const candidate = serialize(
      rooms.map((room, roomIndex) => ({
        ...room,
        messages: room.messages.filter((_, index) => ranks[roomIndex]![index]! >= count),
      })),
    );
    if (utf8.encode(candidate).byteLength <= ROOMS_FILE_MAX_BYTES) {
      fitting = candidate;
      fits = count;
    } else {
      tooLarge = count;
    }
  }
  return fitting;
}

export interface StoredRoom {
  readonly key: string;
  readonly room: Room;
  readonly host: ScopedProjectRef;
  readonly hostCwd: string;
}

export function roomThreadTitle(roomName: string, handle: string): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Persisted room thread titles are always English.
  return `Group ${roomName.trim()} @${handle}`;
}

export function validateRoomDraft(name: string, memberHandles: ReadonlyArray<string>) {
  const trimmed = name.trim();
  if (!trimmed) return "name-required";
  if (Array.from(trimmed).length > ROOM_NAME_MAX_LENGTH) return "name-too-long";
  const count = new Set(memberHandles).size;
  if (count < ROOM_MIN_MEMBERS) return "too-few-members";
  if (count > ROOM_MAX_MEMBERS) return "too-many-members";
  return null;
}

export type RoomRunEndReason =
  | "all-passed"
  | "no-speakers"
  | "needs-you"
  | "max-rounds"
  | "max-messages"
  | "aborted";
export type RoomRunNotice =
  | {
      readonly kind: "failed";
      readonly handle: string;
      readonly message: string;
      readonly timedOut: boolean;
      readonly afterMessageId: string | null;
    }
  | {
      readonly kind: "waiting";
      readonly handle: string;
      readonly reason: "approval" | "question";
      readonly thread: ScopedThreadRef;
      readonly afterMessageId: string | null;
    };
