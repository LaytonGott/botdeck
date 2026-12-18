import { describe, expect, expectTypeOf, it } from "vite-plus/test";

import {
  INITIAL_ROUND_STATE,
  PASS_REPLY,
  advanceRound,
  buildRoomTurnPrompt,
  clampRoomText,
  deltaForMember,
  isPass,
  mentionedMembers,
  mentionsUser,
  remainingBotMessages,
  speakersForRound,
  type RoundReply,
} from "./roomRounds";
import {
  decodeRoomsFile,
  ROOM_MIN_MEMBERS,
  ROOM_MAX_MEMBERS,
  ROOM_MAX_STORED_MESSAGES,
  ROOM_NAME_MAX_LENGTH,
  ROOMS_FILE_PATH,
  encodeRoomsFile,
  parseRoomsFile,
  roomThreadTitle,
  validateRoomDraft,
  type RoomsFile,
} from "./roomTypes";
import { useRoomRunner, useRunningRoomKeys, type RoomRunnerState } from "./useRoomRunner";
import { useRooms, roomFiles, type RoomsApi } from "./useRooms";

it("exposes the v1 storage and runner contracts", () => {
  expectTypeOf(useRooms).toEqualTypeOf<() => RoomsApi>();
  expectTypeOf(useRoomRunner).toEqualTypeOf<(key: string | null) => RoomRunnerState>();
  expectTypeOf(useRunningRoomKeys).returns.toEqualTypeOf<ReadonlySet<string>>();
  expectTypeOf(roomFiles.read).returns.toEqualTypeOf<Promise<RoomsFile>>();
  expectTypeOf(roomFiles.update).returns.toEqualTypeOf<Promise<RoomsFile>>();
  expect(ROOMS_FILE_PATH).toBe(".bot/rooms.json");
  expect([ROOM_MIN_MEMBERS, ROOM_MAX_MEMBERS]).toEqual([2, 6]);
  expect(ROOM_MAX_STORED_MESSAGES).toBe(200);
  expect(ROOM_NAME_MAX_LENGTH).toBe(60);
  expect(PASS_REPLY).toBe("(pass)");
});

const members = ["editor", "scout", "a", "b"].map((handle) => ({
  handle,
  name: handle.toUpperCase(),
}));
const posted = (handle: string, text = "ok"): RoundReply => ({ handle, outcome: "posted", text });
const passed = (handle: string): RoundReply => ({ handle, outcome: "passed", text: "" });
function speakers(
  userText: string,
  previousRounds: RoundReply[][] = [],
  skipped = new Set<string>(),
) {
  return speakersForRound({
    round: previousRounds.length + 1,
    members,
    userText,
    previousRounds,
    skipped,
  });
}

describe("speaker routing", () => {
  it("uses mention order or the saved order for the opening round", () => {
    expect(speakers("@editor")).toEqual(["editor"]);
    expect(speakers("hello")).toEqual(["editor", "scout", "a", "b"]);
    expect(speakers("@SCOUT, @editor @scout")).toEqual(["scout", "editor"]);
    expect(
      mentionedMembers("@editorial @editor-in-chief @user @unknown @everyone @all", members),
    ).toEqual([]);
  });
  it("can bring the first poster back after a teammate's turn", () => {
    const first = [posted("editor", "@scout")];
    expect(speakers("@editor", [first])).toEqual(["scout"]);
    expect(speakers("@editor", [first, [posted("scout")]])).toEqual(["editor"]);
  });
  it("puts continuing speakers first and allows a mentioned passer back", () => {
    expect(
      speakers("", [[posted("editor"), posted("scout", "@b"), passed("a"), passed("b")]]),
    ).toEqual(["editor", "scout", "b"]);
    expect(speakers("@editor", [[posted("editor", "@b then @a then @scout")]])).toEqual([
      "b",
      "a",
      "scout",
    ]);
  });
  it("drops lone posters and never restores skipped members", () => {
    expect(
      speakers("", [
        [
          posted("editor", "@editor @all @unknown @everyone ask @user"),
          passed("scout"),
          passed("a"),
          passed("b"),
        ],
      ]),
    ).toEqual([]);
    expect(speakers("@editor", [[posted("editor", "@scout")]], new Set(["scout"]))).toEqual([]);
    expect(speakers("@editor", [], new Set(["editor"]))).toEqual([]);
  });
});

describe("round limits", () => {
  it("ends after an entirely silent round", () => {
    expect(advanceRound(INITIAL_ROUND_STATE, [passed("b")])).toEqual({
      round: 1,
      botMessages: 0,
      done: true,
      reason: "all-passed",
    });
  });
  it("stops after the third round", () => {
    const one = advanceRound(INITIAL_ROUND_STATE, [posted("b")]);
    const two = advanceRound(one, [posted("a")]);
    expect(two.done).toBe(false);
    const three = advanceRound(two, [posted("b")]);
    expect(three).toEqual({ round: 3, botMessages: 3, done: true, reason: "max-rounds" });
    expect(advanceRound(three, [])).toEqual(three);
  });
  it("counts the full decision round, with the message cap taking precedence", () => {
    const replies = [posted("b", "@user decide"), posted("a")];
    expect(advanceRound(INITIAL_ROUND_STATE, replies)).toEqual({
      round: 1,
      botMessages: 2,
      done: true,
      reason: "needs-you",
    });
    const state = { ...INITIAL_ROUND_STATE, round: 2, botMessages: 8 };
    expect(remainingBotMessages(state, 1)).toBe(1);
    expect(remainingBotMessages(state, 2)).toBe(0);
    expect(advanceRound(state, replies)).toEqual({
      round: 3,
      botMessages: 10,
      done: true,
      reason: "max-messages",
    });
  });
});

it("recognizes line-leading user mentions and exact pass replies", () => {
  expect(
    ["@user please decide", "ok\n  @USER, pick one", "@username", "ask @user later", "@user2"].map(
      mentionsUser,
    ),
  ).toEqual([true, true, false, false, false]);
  expect(
    ["(pass)", " (Pass) ", "(pass).", "I pass on this (pass)", "pass", ""].map(isPass),
  ).toEqual([true, true, true, false, false, false]);
  expect(clampRoomText("  hello  ")).toBe("hello");
  expect(clampRoomText("💬".repeat(2500))).toBe("💬".repeat(2000));
});

const messages = ["old", "current"].map((text, i) => ({
  id: String(i),
  author: i ? "editor" : "user",
  text,
  at: "2026-12-05T00:00:00Z",
}));
it("uses only unseen messages in the turn prompt", () => {
  expect(deltaForMember(messages, undefined)).toEqual(messages);
  expect(deltaForMember(messages, "expired")).toEqual(messages);
  const delta = deltaForMember(messages, "0");
  expect(delta).toEqual(messages.slice(1));
  expect(deltaForMember(messages, "1")).toEqual([]);
  const prompt = buildRoomTurnPrompt({ roomName: "Launch", members, viewer: members[1]!, delta });
  for (const term of [
    "Launch",
    "(pass)",
    "@user",
    "1-3",
    "2000",
    ...members.map((m) => `@${m.handle}`),
  ])
    expect(prompt).toContain(term);
  expect(prompt.split("\n")).toContain("editor: current");
  expect(prompt).not.toContain("old");
  expect(prompt).not.toContain("@everyone");
});

describe("rooms file", () => {
  const empty = { version: 1, rooms: [] };
  const room = {
    id: "room",
    name: "Launch",
    members,
    messages,
    createdAt: messages[0]!.at,
    needsYou: false,
  };
  it("distinguishes absent files from unreadable ones", () => {
    for (const input of [null, undefined, ""]) expect(parseRoomsFile(input)).toEqual(empty);
    for (const input of [
      "x",
      " ",
      "null",
      '{"version":2,"rooms":[]}',
      '{"version":1,"rooms":[{}]}',
    ]) {
      expect(parseRoomsFile(input)).toBeNull();
      expect(decodeRoomsFile(input)).toEqual(empty);
    }
    for (const input of [null, undefined, ""]) expect(decodeRoomsFile(input)).toEqual(empty);
  });
  it("defaults missing maps and preserves existing entries", () => {
    expect(parseRoomsFile(JSON.stringify({ version: 1, rooms: [room] }))?.rooms[0]).toEqual({
      ...room,
      memberThreads: {},
      lastSeen: {},
    });
    const file: RoomsFile = {
      version: 1,
      rooms: [{ ...room, memberThreads: { editor: "thread" }, lastSeen: { editor: "1" } }],
    };
    expect(parseRoomsFile(encodeRoomsFile(file))).toEqual(file);
  });
  it("keeps the newest 200 messages on write", () => {
    const history = Array.from({ length: 210 }, (_, i) => ({ ...messages[0]!, id: String(i) }));
    const encoded = encodeRoomsFile({
      version: 1,
      rooms: [{ ...room, memberThreads: {}, lastSeen: {}, messages: history }],
    });
    expect(encoded.endsWith("\n")).toBe(true);
    expect(parseRoomsFile(encoded)?.rooms[0]?.messages).toEqual(history.slice(10));
  });
});

it("validates trimmed names and member counts independently of existing rooms", () => {
  const handles = ["a", "b"];
  expect(validateRoomDraft("  ", handles)).toBe("name-required");
  expect(validateRoomDraft("a".repeat(61), handles)).toBe("name-too-long");
  expect(validateRoomDraft("  " + "a".repeat(60) + "  ", handles)).toBeNull();
  expect(validateRoomDraft("Launch", ["a"])).toBe("too-few-members");
  expect(validateRoomDraft("Launch", [..."abcdefg"])).toBe("too-many-members");
  expect(validateRoomDraft("Launch", handles)).toBeNull();
  expect(roomThreadTitle("  Launch ", "scout")).toBe("Group Launch @scout");
});
