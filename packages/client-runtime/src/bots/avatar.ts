import {
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  RETIRED_BOT_AVATAR_COLORS,
  isRetiredBotAvatarColor,
  type BotAvatarColor,
  type BotAvatarSpec,
  type BotManifest,
} from "./manifest.ts";

export { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES };

// Faces derived from a handle use only the first six shapes and these sixteen colors, frozen in
// their first order, so adding or reordering either never changes them. A retired color shows its
// replacement.
const HANDLE_SHAPES = BOT_AVATAR_SHAPES.slice(0, 6);
const HANDLE_COLORS = [
  "red",
  "orange",
  "amber",
  "green",
  "teal",
  "blue",
  "violet",
  "pink",
  "yellow",
  "lime",
  "emerald",
  "cyan",
  "sky",
  "indigo",
  "fuchsia",
  "rose",
] as const;

function currentColor(color: (typeof HANDLE_COLORS)[number]): BotAvatarColor {
  return isRetiredBotAvatarColor(color) ? RETIRED_BOT_AVATAR_COLORS[color] : color;
}

export function avatarFromHandle(handle: string): BotAvatarSpec {
  let hash = 0x811c9dc5;
  for (let index = 0; index < handle.length; index++) {
    hash = Math.imul(hash ^ handle.charCodeAt(index), 0x01000193);
  }
  const face = hash >>> 0;
  return {
    shape: HANDLE_SHAPES[face % HANDLE_SHAPES.length]!,
    color: currentColor(
      HANDLE_COLORS[Math.floor(face / HANDLE_SHAPES.length) % HANDLE_COLORS.length]!,
    ),
  };
}

export function resolveBotAvatar(manifest: Pick<BotManifest, "handle" | "avatar">): BotAvatarSpec {
  return manifest.avatar ?? avatarFromHandle(manifest.handle);
}
