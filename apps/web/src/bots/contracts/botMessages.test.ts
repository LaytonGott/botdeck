import { describe, expect, it } from "vite-plus/test";

import { BOT_MESSAGES } from "./botMessages";

const EXPECTED = {
  bots: "Bots",
  working: "Working",
  needsYou: "Your turn",
  needsApproval: "Needs approval",
  hasQuestion: "Has a question",
  mentionedYou: "Mentioned you",
  activeNow: "Active now",
  routines: "Routines",
  routineCount: "{count, plural, one {# routine} other {# routines}}",
  startChat: "Start chat",
  noChatYet: "No chat yet",
  lookingForChat: "Looking for this bot's chat…",
  selectBot: "Select a bot",
  noBotsYet: "No bots yet",
  newBot: "New Bot",
  editBot: "Edit",
  openMemory: "Open memory",
  askTheBot: "Ask the bot",
};

describe("BOT_MESSAGES", () => {
  it("has exactly the frozen keys with non-empty English text", () => {
    expect(Object.keys(BOT_MESSAGES).toSorted()).toEqual(Object.keys(EXPECTED).toSorted());
    for (const [key, text] of Object.entries(EXPECTED)) {
      const value = BOT_MESSAGES[key as keyof typeof BOT_MESSAGES];
      expect(value).toBeTruthy();
      expect(value).toBe(text);
    }
  });
});
