import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { randomUUID } from "../../lib/utils";

import { ROOM_KEY_MAX_LENGTH, decodeRoomKey, encodeRoomKey, validateRoomKeyParam } from "./roomKey";

const parts = (environmentId: string, projectId: string, roomId: string) => ({
  environmentId: EnvironmentId.make(environmentId),
  projectId: ProjectId.make(projectId),
  roomId,
});

describe("roomKey", () => {
  it("round-trips a key built from three UUIDs", () => {
    const input = parts(randomUUID(), randomUUID(), randomUUID());
    const key = encodeRoomKey(input);
    expect(key).toHaveLength(110);
    expect(ROOM_KEY_MAX_LENGTH).toBe(160);
    expect(decodeRoomKey(key)).toEqual(input);
    expect(validateRoomKeyParam(key)).toBe(key);
  });

  it("accepts 160 characters and rejects 161", () => {
    const ok = `a~b~${"c".repeat(160 - 4)}`;
    expect(ok).toHaveLength(160);
    expect(decodeRoomKey(ok)).not.toBeNull();
    expect(decodeRoomKey(`${ok}c`)).toBeNull();
    expect(() => encodeRoomKey(parts("a", "b", "c".repeat(156)))).not.toThrow();
    expect(() => encodeRoomKey(parts("a", "b", "c".repeat(157)))).toThrow();
  });

  it("rejects malformed keys", () => {
    for (const key of [
      "a~~c",
      "~b~c",
      "a~b~",
      "a~b~c~d",
      "a~b~c~",
      "a~b",
      "abc",
      "",
      "a~b~c%",
      "a~b~c d",
    ]) {
      expect(decodeRoomKey(key)).toBeNull();
      expect(validateRoomKeyParam(key)).toBeUndefined();
    }
  });

  it("encode throws on empty or separator parts", () => {
    expect(() => encodeRoomKey(parts("a", "b", ""))).toThrow();
    expect(() => encodeRoomKey(parts("a~x", "b", "c"))).toThrow();
  });

  it("validateRoomKeyParam ignores non-strings", () => {
    expect(validateRoomKeyParam(42)).toBeUndefined();
    expect(validateRoomKeyParam(undefined)).toBeUndefined();
  });
});
