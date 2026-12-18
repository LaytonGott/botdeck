import { EnvironmentId, ProjectId } from "@t3tools/contracts";

export const ROOM_KEY_MAX_LENGTH = 160;

const SEPARATOR = "~";
const PART_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface RoomKeyParts {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly roomId: string;
}

/** `${environmentId}~${projectId}~${roomId}`. Throws if any part is empty, contains "~", or the result is longer than ROOM_KEY_MAX_LENGTH. */
export function encodeRoomKey(parts: RoomKeyParts): string {
  const values = [parts.environmentId, parts.projectId, parts.roomId];
  for (const value of values) {
    if (value.length === 0 || value.includes(SEPARATOR)) {
      throw new Error("Invalid room key part");
    }
  }
  const key = values.join(SEPARATOR);
  if (key.length > ROOM_KEY_MAX_LENGTH) {
    throw new Error(`Room key longer than ${ROOM_KEY_MAX_LENGTH} characters`);
  }
  return key;
}

/** Inverse of encodeRoomKey; null for anything else. */
export function decodeRoomKey(key: string): RoomKeyParts | null {
  if (key.length > ROOM_KEY_MAX_LENGTH) return null;
  const parts = key.split(SEPARATOR);
  if (parts.length !== 3) return null;
  const [environmentId, projectId, roomId] = parts as [string, string, string];
  if (![environmentId, projectId, roomId].every((part) => PART_PATTERN.test(part))) return null;
  return {
    environmentId: EnvironmentId.make(environmentId),
    projectId: ProjectId.make(projectId),
    roomId,
  };
}

/** For the route's validateSearch: the key when decodeRoomKey accepts it, else undefined. */
export function validateRoomKeyParam(value: unknown): string | undefined {
  return typeof value === "string" && decodeRoomKey(value) !== null ? value : undefined;
}
