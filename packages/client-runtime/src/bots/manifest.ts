import { Effect, Option, Schema, SchemaGetter } from "effect";

export const BOT_AVATAR_SHAPES = [
  "circle",
  "squircle",
  "hexagon",
  "diamond",
  "blob",
  "triangle",
  "pill",
  "drop",
  "cloud",
  "arch",
  "shield",
  "bubble",
  "play",
] as const;
export type BotAvatarShape = (typeof BOT_AVATAR_SHAPES)[number];

/** Picker order: rainbow, then neutrals, then the see-through Clear. */
export const BOT_AVATAR_COLORS = [
  "red",
  "maroon",
  "orange",
  "gold",
  "yellow",
  "lime",
  "green",
  "mint",
  "teal",
  "cyan",
  "blue",
  "navy",
  "violet",
  "lavender",
  "fuchsia",
  "pink",
  "brown",
  "black",
  "gray",
  "white",
  "clear",
] as const;
export type BotAvatarColor = (typeof BOT_AVATAR_COLORS)[number];

/** Colors no longer offered, and the color a saved bot on one now shows and saves. */
export const RETIRED_BOT_AVATAR_COLORS = {
  rose: "red",
  emerald: "green",
  sky: "cyan",
  indigo: "violet",
  amber: "gold",
  coral: "orange",
} as const satisfies Record<string, BotAvatarColor>;
type RetiredBotAvatarColor = keyof typeof RETIRED_BOT_AVATAR_COLORS;

export function isRetiredBotAvatarColor(color: string): color is RetiredBotAvatarColor {
  return Object.hasOwn(RETIRED_BOT_AVATAR_COLORS, color);
}

const BotAvatarColorSchema = Schema.Literals([
  ...BOT_AVATAR_COLORS,
  ...(Object.keys(RETIRED_BOT_AVATAR_COLORS) as RetiredBotAvatarColor[]),
]).pipe(
  Schema.decodeTo(Schema.Literals(BOT_AVATAR_COLORS), {
    decode: SchemaGetter.transform((color) =>
      isRetiredBotAvatarColor(color) ? RETIRED_BOT_AVATAR_COLORS[color] : color,
    ),
    encode: SchemaGetter.transform((color) => color),
  }),
);

const BotAvatar = Schema.Struct({
  shape: Schema.Literals(BOT_AVATAR_SHAPES),
  color: BotAvatarColorSchema,
});
export type BotAvatarSpec = typeof BotAvatar.Type;

export const BotManifest = Schema.Struct({
  version: Schema.Literal(1),
  name: Schema.String,
  handle: Schema.String,
  title: Schema.String,
  description: Schema.String,
  provider: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  homeThreadTitle: Schema.String,
  createdAt: Schema.String,
  avatar: Schema.optional(BotAvatar).pipe(Schema.catchDecoding(() => Effect.succeedNone)),
});
export type BotManifest = typeof BotManifest.Type;

const decodeManifestJson = Schema.decodeUnknownOption(Schema.fromJsonString(BotManifest));

export function decodeBotManifest(contents: string | null | undefined): BotManifest | null {
  return Option.getOrNull(decodeManifestJson(contents));
}

export function botChatTitle(handle: string): string {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Matches the thread title stored by create-bot.mjs.
  return `Bot Chat @${handle}`;
}
