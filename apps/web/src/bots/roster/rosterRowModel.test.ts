import { describe, expect, it } from "vite-plus/test";

import { makeBot } from "../testing/fixtures";
import { rosterRowModel } from "./rosterRowModel";

const preview = (text: string, role: "assistant" | "user" = "assistant") => ({
  text,
  role,
  at: null,
});

describe("rosterRowModel", () => {
  it("distinguishes unresolved and resolved missing chats", () => {
    expect(
      rosterRowModel({ bot: makeBot({ chat: "pending" }), preview: null, reason: null }),
    ).toMatchObject({ kind: "looking", text: "Finds AI posts worth writing about" });
    expect(
      rosterRowModel({ bot: makeBot({ chat: "none" }), preview: null, reason: null }),
    ).toMatchObject({ kind: "no-chat", text: null });
    expect(
      rosterRowModel({ bot: makeBot({ chat: "none" }), preview: null, reason: "approval" }),
    ).toMatchObject({ kind: "no-chat", reason: "approval", needsYou: false });
  });

  it("shows waiting with assistant mention text ahead of working", () => {
    expect(
      rosterRowModel({
        bot: makeBot({ chat: "working" }),
        preview: preview("@user: pick one of these"),
        reason: "mention",
      }),
    ).toMatchObject({
      kind: "waiting",
      text: "pick one of these",
      needsYou: true,
      reason: "mention",
    });
  });

  it("strips Markdown and cuts a long mention body to 120 chars", () => {
    const row = rosterRowModel({
      bot: makeBot(),
      preview: preview(`intro\n@user: **pick** one ${"x".repeat(300)}`),
      reason: "mention",
    });
    expect(row.text).toBe(`pick one ${"x".repeat(110)}…`);
    expect(Array.from(row.text ?? "")).toHaveLength(120);
  });

  it("uses the whole assistant preview line when there is no mention", () => {
    expect(
      rosterRowModel({
        bot: makeBot(),
        preview: preview("## Approve **this** change?"),
        reason: "question",
      }),
    ).toMatchObject({ kind: "waiting", text: "Approve this change?", needsYou: true });
  });

  it("has no waiting text for a bare mention", () => {
    expect(
      rosterRowModel({ bot: makeBot(), preview: preview("@user"), reason: "mention" }).text,
    ).toBeNull();
  });

  it.each([null, preview("question", "user")])(
    "has no waiting text without assistant preview",
    (item) => {
      expect(rosterRowModel({ bot: makeBot(), preview: item, reason: "question" })).toMatchObject({
        kind: "waiting",
        text: null,
        needsYou: true,
      });
    },
  );

  it("shows working before preview", () => {
    expect(
      rosterRowModel({
        bot: makeBot({ chat: "working" }),
        preview: preview("hello"),
        reason: null,
      }),
    ).toMatchObject({ kind: "working", text: null });
  });

  it("shows a stripped preview and identifies user messages", () => {
    expect(
      rosterRowModel({ bot: makeBot(), preview: preview("## **Hello**", "user"), reason: null }),
    ).toMatchObject({ kind: "preview", text: "Hello", fromUser: true });
    expect(
      rosterRowModel({ bot: makeBot(), preview: preview("a".repeat(300)), reason: null }).text,
    ).toBe("a".repeat(119) + "…");
  });

  it("falls back to the role title", () => {
    expect(rosterRowModel({ bot: makeBot(), preview: undefined, reason: null })).toMatchObject({
      kind: "role",
      text: "Finds AI posts worth writing about",
      fromUser: false,
    });
  });
});
