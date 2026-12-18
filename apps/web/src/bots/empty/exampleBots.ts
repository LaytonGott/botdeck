import type { BotAvatarFaceColor, BotAvatarFaceShape } from "../avatar/BotAvatarFace";
import type { NewBotPreset } from "../screen/botsScreenStore";

// These fields are written into the bot's own files, so they stay English.
const SCOUT: NewBotPreset = {
  name: "Scout",
  // oxlint-disable-next-line t3code/no-untranslated-copy -- bot identity text written to the bot's files
  title: "Finds AI posts worth writing about",
  description:
    // oxlint-disable-next-line t3code/no-untranslated-copy -- bot identity text written to the bot's files
    "Looks for AI news and posts doing well this week and reports the best ones with links.",
};

const editor = (owner: string): NewBotPreset => ({
  name: "Editor",
  // oxlint-disable-next-line t3code/no-untranslated-copy -- bot identity text written to the bot's files
  title: "Turns findings into short summaries",
  description:
    // oxlint-disable-next-line t3code/no-untranslated-copy -- bot identity text written to the bot's files
    `Takes research from other bots and writes a tight summary ${owner || "your person"} can read in 30 seconds.`,
});

export const EXAMPLE_BOTS: ReadonlyArray<NewBotPreset> = [SCOUT, editor("")];

export function exampleBotCards(owner: string): ReadonlyArray<{
  readonly preset: NewBotPreset;
  readonly shape: BotAvatarFaceShape;
  readonly color: BotAvatarFaceColor;
}> {
  return [
    { preset: SCOUT, shape: "hexagon", color: "teal" },
    { preset: editor(owner), shape: "squircle", color: "violet" },
  ];
}
