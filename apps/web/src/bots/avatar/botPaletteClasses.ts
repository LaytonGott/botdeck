import type { BotAvatarColor } from "../botManifest";

/** Ink on the face color: white where it keeps 3:1, else near-black. Eyes and text on solid both follow it. */
type BotInk = "white" | "dark";

interface BotFaceTone {
  readonly fillClassName: string;
  readonly swatchClassName: string;
  /**
   * User-bubble fill: the face hue at no more than 62% HSL saturation (flat, easy on the eyes), dark enough for white text at 4.5:1.
   * Bright faces (gold, yellow, lime) go muddy when darkened that far, so their bubble is the face color itself with
   * `LIGHT_BUBBLE_INK` text instead (the user, 2026-12-12).
   */
  readonly bubbleClassName?: string;
  /** The face color as a border, with a stand-in only where the face would melt into the surface. */
  readonly borderClassName: string;
  /** For a wrapper: its checked switches' track in the face color, their thumb in `ink`. */
  readonly checkedClassName: string;
  readonly ink: BotInk;
  /** A thin outline for faces that would melt into a light or dark background. */
  readonly edgeClassName?: string;
  /** The same edge for the bot's solid surfaces (bubbles, buttons, usage fill), in the mode it melts into. */
  readonly surfaceEdgeClassName?: string;
  /** Eye stroke in the ink, for a dark face whose gloss would gray out its eyes under 24 px. */
  readonly smallEyeStrokeClassName?: string;
  /**
   * A see-through glass face (Clear): the face draws a glass body instead of `fillClassName`, the
   * picker shows this glass swatch, and the eyes follow the page (dark in light mode, light in
   * dark). The flat shade above stays the bot's accent for buttons, switches and the usage bar.
   */
  readonly glass?: GlassClasses;
}

/** Classes for the glass body's layers; stops paint `currentColor`, so each sets a text color. */
interface GlassClasses {
  readonly swatchClassName: string;
  /** Body tint stops, center to rim: a faint blue-white that thickens toward the rim. */
  readonly tintClassNames: readonly [string, string, string];
  /** The iridescent sheen inside the edge, top left to bottom right. */
  readonly sheenClassNames: readonly [string, string, string, string];
  /** The sheen's strength per mode, on its stroke. */
  readonly sheenStrokeClassName: string;
  /** The soft shadow along the bottom. */
  readonly floorClassName: string;
  /** The thin outer edge. */
  readonly edgeClassName: string;
}

export interface BotPaletteEntry extends BotFaceTone {
  /** Blade eye fill, from `ink`. */
  readonly eyeClassName: string;
  /** Text and icons on the face color, from `ink`. */
  readonly onSolidClassName: string;
}

const WHITE_EYES = "fill-white";
const DARK_EYES = "fill-zinc-900";
/** On glass the page shows through, so the eyes take the page's ink, not the accent's. */
const GLASS_EYES = "fill-zinc-900 dark:fill-white";
/**
 * A light track (dark ink) leaves the white thumb's 10% ring faint: a firmer ring there only. The
 * track-to-thumb selector outranks `BOTS_THEME.routineList`'s thumb ring whatever the CSS order.
 */
const LIGHT_TRACK_THUMB =
  "**:data-[slot=switch]:data-checked:*:data-[slot=switch-thumb]:ring-black/15";

/** Text on a user bubble that keeps a bright face color: near-black, like the eyes on that face. */
export const LIGHT_BUBBLE_INK = "text-neutral-950";

function withInk(tone: BotFaceTone): BotPaletteEntry {
  const dark = tone.ink === "dark";
  return {
    ...tone,
    eyeClassName: tone.glass ? GLASS_EYES : dark ? DARK_EYES : WHITE_EYES,
    onSolidClassName: dark ? "text-neutral-950" : "text-white",
    checkedClassName: dark
      ? `${tone.checkedClassName} ${LIGHT_TRACK_THUMB}`
      : tone.checkedClassName,
  };
}

// Bright face tones: one hex per color for the face, its picker swatch and the bot's accent fills.
export const BOT_PALETTE_CLASSES: Record<BotAvatarColor, BotPaletteEntry> = {
  red: withInk({
    fillClassName: "fill-[#ef4444]",
    swatchClassName: "bg-[#ef4444]",
    bubbleClassName: "bg-[#cf3333]",
    borderClassName: "border-[#ef4444]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#ef4444]",
    ink: "white",
  }),
  maroon: withInk({
    fillClassName: "fill-[#9f1d35]",
    swatchClassName: "bg-[#9f1d35]",
    bubbleClassName: "bg-[#982439]",
    borderClassName: "border-[#9f1d35]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#9f1d35]",
    ink: "white",
  }),
  orange: withInk({
    fillClassName: "fill-[#f97316]",
    swatchClassName: "bg-[#f97316]",
    bubbleClassName: "bg-[#ac582d]",
    borderClassName: "border-[#f97316]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#f97316]",
    ink: "dark",
  }),
  gold: withInk({
    fillClassName: "fill-[#d9a520]",
    swatchClassName: "bg-[#d9a520]",
    bubbleClassName: `bg-[#d9a520] ${LIGHT_BUBBLE_INK}`,
    borderClassName: "border-[#d9a520]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#d9a520]",
    ink: "dark",
  }),
  yellow: withInk({
    fillClassName: "fill-[#facc15]",
    swatchClassName: "bg-[#facc15]",
    bubbleClassName: `bg-[#facc15] ${LIGHT_BUBBLE_INK}`,
    borderClassName: "border-[#facc15]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#facc15]",
    ink: "dark",
  }),
  lime: withInk({
    fillClassName: "fill-[#84cc16]",
    swatchClassName: "bg-[#84cc16]",
    bubbleClassName: `bg-[#84cc16] ${LIGHT_BUBBLE_INK}`,
    borderClassName: "border-[#84cc16]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#84cc16]",
    ink: "dark",
  }),
  green: withInk({
    fillClassName: "fill-[#22c55e]",
    swatchClassName: "bg-[#22c55e]",
    bubbleClassName: "bg-[#1a6d39]",
    borderClassName: "border-[#22c55e]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#22c55e]",
    ink: "dark",
  }),
  mint: withInk({
    fillClassName: "fill-[#5ee6b0]",
    swatchClassName: "bg-[#5ee6b0]",
    bubbleClassName: "bg-[#278367]",
    borderClassName: "border-[#5ee6b0]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#5ee6b0]",
    ink: "dark",
  }),
  teal: withInk({
    fillClassName: "fill-[#0f766e]",
    swatchClassName: "bg-[#0f766e]",
    bubbleClassName: "bg-[#165a51]",
    borderClassName: "border-[#0f766e]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#0f766e]",
    ink: "white",
  }),
  cyan: withInk({
    fillClassName: "fill-[#06b6d4]",
    swatchClassName: "bg-[#06b6d4]",
    bubbleClassName: "bg-[#1e6e7d]",
    borderClassName: "border-[#06b6d4]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#06b6d4]",
    ink: "dark",
  }),
  blue: withInk({
    fillClassName: "fill-[#3b82f6]",
    swatchClassName: "bg-[#3b82f6]",
    bubbleClassName: "bg-[#3a73d1]",
    borderClassName: "border-[#3b82f6]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#3b82f6]",
    ink: "white",
  }),
  navy: withInk({
    fillClassName: "fill-[#1e3a8a]",
    swatchClassName: "bg-[#1e3a8a]",
    bubbleClassName: "bg-[#203b88]",
    borderClassName: "border-[#1e3a8a]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#1e3a8a]",
    ink: "white",
  }),
  violet: withInk({
    fillClassName: "fill-[#8b5cf6]",
    swatchClassName: "bg-[#8b5cf6]",
    bubbleClassName: "bg-[#835dd9]",
    borderClassName: "border-[#8b5cf6]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#8b5cf6]",
    ink: "white",
  }),
  lavender: withInk({
    fillClassName: "fill-[#c4b5fd]",
    swatchClassName: "bg-[#c4b5fd]",
    bubbleClassName: "bg-[#6a5fa8]",
    borderClassName: "border-[#c4b5fd]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#c4b5fd]",
    ink: "dark",
  }),
  fuchsia: withInk({
    fillClassName: "fill-[#d946ef]",
    swatchClassName: "bg-[#d946ef]",
    bubbleClassName: "bg-[#b12ec5]",
    borderClassName: "border-[#d946ef]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#d946ef]",
    ink: "white",
  }),
  pink: withInk({
    fillClassName: "fill-[#ec4899]",
    swatchClassName: "bg-[#ec4899]",
    bubbleClassName: "bg-[#c72f7a]",
    borderClassName: "border-[#ec4899]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#ec4899]",
    ink: "white",
  }),
  brown: withInk({
    fillClassName: "fill-[#8b5a2b]",
    swatchClassName: "bg-[#8b5a2b]",
    bubbleClassName: "bg-[#844f2c]",
    borderClassName: "border-[#8b5a2b]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#8b5a2b]",
    ink: "white",
  }),
  black: withInk({
    fillClassName: "fill-[#18181b]",
    swatchClassName: "bg-[#18181b]",
    borderClassName: "border-[#18181b] dark:border-zinc-400",
    checkedClassName:
      "**:data-[slot=switch]:data-checked:bg-[#18181b] dark:**:data-[slot=switch]:data-checked:inset-ring dark:**:data-[slot=switch]:data-checked:inset-ring-white/25",
    ink: "white",
    edgeClassName: "stroke-white/30",
    surfaceEdgeClassName: "dark:inset-ring dark:inset-ring-white/25",
    smallEyeStrokeClassName: "stroke-white",
  }),
  gray: withInk({
    fillClassName: "fill-[#8a8a94]",
    swatchClassName: "bg-[#8a8a94]",
    bubbleClassName: "bg-[#545463]",
    borderClassName: "border-[#8a8a94]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#8a8a94]",
    ink: "white",
  }),
  white: withInk({
    fillClassName: "fill-[#f4f4f5]",
    swatchClassName: "bg-[#f4f4f5]",
    bubbleClassName: "bg-[#71717a]",
    borderClassName: "border-[#f4f4f5] not-dark:border-zinc-300",
    checkedClassName:
      "**:data-[slot=switch]:data-checked:bg-[#f4f4f5] not-dark:**:data-[slot=switch]:data-checked:inset-ring not-dark:**:data-[slot=switch]:data-checked:inset-ring-zinc-900/20",
    ink: "dark",
    edgeClassName: "stroke-zinc-900/20",
    surfaceEdgeClassName: "not-dark:inset-ring not-dark:inset-ring-zinc-900/20",
  }),
  // Glass: a slate accent (white text 4.7:1), a frosted user bubble with ink that follows the mode.
  clear: withInk({
    fillClassName: "fill-[#64748b]",
    swatchClassName: "bg-[#64748b]",
    bubbleClassName: [
      "bg-sky-100/85 bg-linear-to-b from-white/75 to-white/0 text-zinc-900",
      "inset-ring inset-ring-sky-900/15",
      "shadow-[inset_0_1px_0_rgb(255_255_255/0.95),0_1px_3px_rgb(12_74_110/0.12)]",
      "dark:bg-sky-200/18 dark:from-white/14 dark:text-white dark:inset-ring-sky-100/25",
      "dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_3px_rgb(0_0_0/0.3)]",
    ].join(" "),
    borderClassName: "border-[#64748b]",
    checkedClassName: "**:data-[slot=switch]:data-checked:bg-[#64748b]",
    ink: "white",
    glass: {
      swatchClassName: [
        "bg-[radial-gradient(circle_at_33%_28%,rgb(255_255_255/0.95)_0,rgb(255_255_255/0.95)_11%,transparent_24%),radial-gradient(circle_at_45%_40%,rgb(240_249_255/0.1)_0,rgb(186_230_253/0.25)_62%,rgb(56_189_248/0.5)_100%)]",
        "inset-ring-slate-500/50 dark:inset-ring-white/50",
      ].join(" "),
      tintClassNames: [
        "text-sky-100 [stop-opacity:.2] dark:text-sky-50 dark:[stop-opacity:.05]",
        "text-sky-200 [stop-opacity:.3] dark:text-sky-100 dark:[stop-opacity:.1]",
        "text-sky-300 [stop-opacity:.75] dark:text-sky-200 dark:[stop-opacity:.4]",
      ],
      sheenClassNames: ["text-[#67e8f9]", "text-[#a5b4fc]", "text-[#f9a8d4]", "text-[#fde68a]"],
      sheenStrokeClassName: "[stroke-opacity:.7] dark:[stroke-opacity:.5]",
      floorClassName: "text-sky-700 [stop-opacity:.16] dark:text-black dark:[stop-opacity:.45]",
      edgeClassName: "stroke-slate-500/55 dark:stroke-white/45",
    },
  }),
};
