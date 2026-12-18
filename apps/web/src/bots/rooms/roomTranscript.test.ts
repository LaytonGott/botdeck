import { describe, expect, it } from "vite-plus/test";

import { hasUserMention } from "../preview/botChatPreview";
import { roomTranscriptItems, splitUserMentionLines } from "./roomTranscript";
import type { RoomMessage, RoomRunNotice } from "./roomTypes";

function message(id: string, author: string, at: string): RoomMessage {
  return { id, author, text: id, at: `2026-12-01T${at}.000Z` };
}

function failed(handle: string, afterMessageId: string | null): RoomRunNotice {
  return { kind: "failed", handle, message: "boom", timedOut: false, afterMessageId };
}

function shape(items: ReturnType<typeof roomTranscriptItems>) {
  return items.map((item) =>
    item.kind === "message"
      ? `${item.message.id}${item.startsGroup ? "*" : ""}`
      : `!${item.notice.handle}`,
  );
}

describe("roomTranscriptItems", () => {
  it("groups one author's messages within two minutes", () => {
    const items = roomTranscriptItems(
      [
        message("a", "scout", "10:00:00"),
        message("b", "scout", "10:02:00"),
        message("c", "scout", "10:04:01"),
        message("d", "ledger", "10:04:30"),
        message("e", "user", "10:05:00"),
        message("f", "user", "10:05:10"),
      ],
      [],
    );
    expect(shape(items)).toEqual(["a*", "b", "c*", "d*", "e*", "f"]);
  });

  it("places notices after the message they name, at the top for null, unknown ids last", () => {
    const items = roomTranscriptItems(
      [message("a", "scout", "10:00:00"), message("b", "scout", "10:00:30")],
      [failed("top", null), failed("mid", "a"), failed("gone", "zzz")],
    );
    // A notice between two messages starts a new group after it.
    expect(shape(items)).toEqual(["!top", "a*", "!mid", "b*", "!gone"]);
  });
});

describe("splitUserMentionLines", () => {
  it("splits lines that start with @user", () => {
    expect(splitUserMentionLines("Draft ready.\n  @user pick one\nmore\nask @user later")).toEqual([
      { kind: "text", text: "Draft ready." },
      { kind: "mention", text: "@user pick one" },
      { kind: "text", text: "more\nask @user later" },
    ]);
  });

  it("keeps a code fence holding an @user line whole, in its text segment", () => {
    const text = "Example:\n```\nsetup\n@user approve?\ncleanup\n```\n@user ok?\n~~~\nplain\n~~~";
    expect(splitUserMentionLines(text)).toEqual([
      { kind: "text", text: "Example:\n```\nsetup\n@user approve?\ncleanup\n```" },
      { kind: "mention", text: "@user ok?" },
      { kind: "text", text: "~~~\nplain\n~~~" },
    ]);
  });

  it("closes a fence only when the marker has no trailing content", () => {
    const fenced = ["```", "```js", "@user inside", "```` \t"].join("\n");
    expect(splitUserMentionLines(fenced + "\n@user outside")).toEqual([
      { kind: "text", text: fenced },
      { kind: "mention", text: "@user outside" },
    ]);
  });

  it("splits out every @user line the runner counts except those inside fences", () => {
    for (const [text, expectSplit, expectFenced] of [
      ["hi\n@user ok", true, false],
      ["```\n@user\n```", false, true],
      ["````\n```\n@user\n````", false, true],
      ["```\nunclosed\n@user, help", false, true],
      ["```\nno mention\n```", false, false],
      ["@username hi", false, false],
      ["ask @user later", false, false],
    ] as const) {
      const segments = splitUserMentionLines(text);
      const split = segments.some((segment) => segment.kind === "mention");
      const fenced = segments.some(
        (segment) => segment.kind === "text" && hasUserMention(segment.text),
      );
      expect(segments.map((segment) => segment.text).join("\n"), text).toBe(text);
      expect([split, fenced], text).toEqual([expectSplit, expectFenced]);
      expect(split || fenced, text).toBe(hasUserMention(text));
    }
  });

  it("keeps plain text as one segment and ignores @username", () => {
    expect(splitUserMentionLines("@username hi\nok")).toEqual([
      { kind: "text", text: "@username hi\nok" },
    ]);
  });
});
