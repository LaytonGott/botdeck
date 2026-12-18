import { describe, expect, it } from "vite-plus/test";

import { botChatDayLabel } from "./botChatDayLabel";

const NOW = new Date(2026, 11, 4, 9, 30).getTime();

function at(year: number, month: number, day: number, hour = 12): string {
  return new Date(year, month, day, hour).toISOString();
}

describe("botChatDayLabel", () => {
  it("names today and yesterday by the local calendar day, not 24 hours", () => {
    expect(botChatDayLabel(at(2026, 11, 4, 0), NOW)).toEqual({ kind: "today" });
    expect(botChatDayLabel(at(2026, 11, 3, 23), NOW)).toEqual({ kind: "yesterday" });
    expect(botChatDayLabel(at(2026, 11, 3, 0), NOW)).toEqual({ kind: "yesterday" });
  });

  it("gives older days a short date, with the year only when it differs", () => {
    expect(botChatDayLabel(at(2026, 11, 1), NOW, "en-US")).toEqual({
      kind: "date",
      text: "Tue, Dec 1",
    });
    expect(botChatDayLabel(at(2025, 11, 1), NOW, "en-US")).toEqual({
      kind: "date",
      text: "Mon, Dec 1, 2025",
    });
  });

  it("gives an unreadable timestamp an empty label", () => {
    expect(botChatDayLabel("not a date", NOW)).toEqual({ kind: "date", text: "" });
  });
});
