import { describe, expect, it } from "vite-plus/test";

import { filterMentionOptions, mentionQueryAt } from "./roomMentionQuery";

const member = (handle: string, name: string) => ({ handle, name });

describe("mentionQueryAt", () => {
  it("returns the @ prefix ending at the caret and its start", () => {
    expect(mentionQueryAt("@ed", 3)).toEqual({ start: 0, query: "ed" });
    expect(mentionQueryAt("hi @ed there", 6)).toEqual({ start: 3, query: "ed" });
    expect(mentionQueryAt("hi @", 4)).toEqual({ start: 3, query: "" });
    expect(mentionQueryAt("line\n@sc", 8)).toEqual({ start: 5, query: "sc" });
    expect(mentionQueryAt("(@ed", 4)).toEqual({ start: 1, query: "ed" });
  });

  it("uses only the text before the caret", () => {
    expect(mentionQueryAt("@editor", 3)).toEqual({ start: 0, query: "ed" });
  });

  it("is null outside a mention", () => {
    expect(mentionQueryAt("", 0)).toBeNull();
    expect(mentionQueryAt("hello", 5)).toBeNull();
    expect(mentionQueryAt("@ed now", 7)).toBeNull();
    expect(mentionQueryAt("@ed", 0)).toBeNull();
    expect(mentionQueryAt("@ed", 4)).toBeNull();
  });

  it("is null inside an email address", () => {
    const email = "a@b.com";
    for (let caret = 0; caret <= email.length; caret += 1) {
      expect(mentionQueryAt(email, caret)).toBeNull();
    }
    expect(mentionQueryAt("mail me.x@ed", 12)).toBeNull();
    expect(mentionQueryAt("élodie@b.com", 8)).toBeNull();
  });

  it("accepts non-ASCII letters, marks and numbers in the prefix", () => {
    expect(mentionQueryAt("hi @Él", 6)).toEqual({ start: 3, query: "Él" });
    expect(mentionQueryAt("@Él", 4)).toEqual({ start: 0, query: "Él" });
    expect(mentionQueryAt("@李", 2)).toEqual({ start: 0, query: "李" });
    expect(mentionQueryAt("@٣", 2)).toEqual({ start: 0, query: "٣" });
  });
});

describe("filterMentionOptions", () => {
  const members = [
    member("scout", "Editor Scout"),
    member("writer", "Ed Writer"),
    member("editor", "Copy Desk"),
    member("reader", "Proofed"),
  ];

  it("ranks handle prefix, then name prefix, then contains", () => {
    expect(filterMentionOptions(members, "ed").map(({ handle }) => handle)).toEqual([
      "editor",
      "scout",
      "writer",
      "reader",
    ]);
  });

  it("is case-insensitive and keeps member order on ties", () => {
    expect(filterMentionOptions(members, "").map(({ handle }) => handle)).toEqual([
      "scout",
      "writer",
      "editor",
      "reader",
    ]);
    expect(filterMentionOptions(members, "R").map(({ handle }) => handle)).toEqual([
      "reader",
      "scout",
      "writer",
      "editor",
    ]);
  });

  it("drops members that do not match", () => {
    expect(filterMentionOptions(members, "zzz")).toEqual([]);
  });

  it("never offers @user, @everyone or @all", () => {
    const withReserved = [
      member("user", "You"),
      member("everyone", "Everyone"),
      member("all", "All"),
      member("editor", "Editor"),
    ];
    expect(filterMentionOptions(withReserved, "").map(({ handle }) => handle)).toEqual(["editor"]);
  });
});
