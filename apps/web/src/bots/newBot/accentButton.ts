import { cn } from "~/lib/utils";

import type { BotAccentClasses } from "../screen/botsTheme";

const SIZE = {
  sm: "h-8 rounded-lg px-2.5 text-base font-medium sm:h-7 sm:text-sm",
  "icon-pill": "size-8 rounded-full sm:size-7",
} as const;

/**
 * An affirmative action (Save, Send, Allow) in a bot's accent, sized like the matching `Button`
 * size, with its 44 px touch target. Red identities get a soft tint so it never reads as Delete.
 */
export function accentButtonClassName(
  accent: BotAccentClasses,
  size: keyof typeof SIZE = "sm",
): string {
  return cn(
    "relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 disabled:pointer-events-none disabled:opacity-64 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    SIZE[size],
    accent.confirm ?? cn(accent.solid, accent.onSolid),
  );
}
