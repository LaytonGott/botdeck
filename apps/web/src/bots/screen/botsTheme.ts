import { cn } from "~/lib/utils";

import type { BotAvatarColor, BotManifest } from "../botManifest";
import { resolveBotAvatar } from "../avatar/botAvatar.logic";
import { BOT_PALETTE_CLASSES } from "../avatar/botPaletteClasses";

/** 15 px body text: the theme has no step between `text-sm` (14) and `text-base` (16). */
const TEXT_BODY = "text-(length:--bots-text-body,0.9375rem)";

/** Static class strings for the Bots mode surfaces; later passes tune values, never keys. */
export const BOTS_THEME = {
  shell: "flex h-full min-h-0 min-w-0 flex-1 bg-background text-foreground dark:bg-zinc-800",
  rosterColumn: "flex min-h-0 w-full shrink-0 flex-col bg-accent/70 md:w-72 dark:bg-zinc-900",
  rosterHeader: "gap-2",
  chatColumn: "mx-auto w-full max-w-3xl px-4 md:px-5",
  /** Its dark fill is `--bots-chat-surface`, so what must melt into the chat (the send veil) reads it. */
  chatSurface:
    "relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background dark:[--bots-chat-surface:var(--color-zinc-800)] dark:bg-(--bots-chat-surface)",
  detailsColumn:
    "flex min-h-0 w-80 shrink-0 flex-col border-l border-border bg-accent/70 dark:border-white/6 dark:bg-zinc-900",
  /** Wraps the details pill tabs: the selected one gets a soft grey pill, solid zinc in dark. */
  detailsTabs:
    "*:aria-selected:bg-foreground/7 *:aria-selected:text-foreground dark:*:aria-selected:bg-zinc-700",
  /** Settings content on the chat tone; its bordered cards (not plain layout groups) lift off it in dark. */
  settingsContent:
    "bg-background dark:bg-zinc-800 dark:[&_[data-slot=settings-group].border]:border-white/6 dark:[&_[data-slot=settings-group].border]:bg-zinc-700/70",
  sectionLabel: "px-1 text-sm text-muted-foreground",
  card: "rounded-2xl border border-border/60 bg-card text-card-foreground dark:border-white/6 dark:bg-zinc-800",
  /** A clickable card on the dark chat (empty-state examples): lifted to the bubble tone. */
  liftedCard:
    "rounded-2xl border border-border/60 bg-card text-card-foreground hover:bg-accent dark:border-white/8 dark:bg-zinc-700/70 dark:hover:bg-zinc-600/70",
  /** Cards in the transcript (questions, approvals): a lighter tint of the bot bubble. */
  chatCard:
    "rounded-2xl border border-zinc-300 bg-message/50 text-message-foreground dark:border-white/6 dark:bg-zinc-700/70 not-dark:[--contrast-muted-foreground:var(--contrast-muted-foreground-strong)]",
  /** The letter or number key on a question option. */
  optionKey:
    "border border-zinc-300 bg-white text-zinc-600 dark:border-white/10 dark:bg-zinc-800 dark:text-zinc-300",
  cardRow: `flex min-h-11 min-w-0 items-center justify-between gap-3 py-2.5 ${TEXT_BODY} leading-6`,
  usageTrack: "bg-zinc-200 dark:bg-white/12",
  /** Wraps the routine rows: the enabled switch keeps a white thumb, ringed so it holds on light accent tracks. */
  routineList:
    "**:data-[slot=switch-thumb]:data-checked:bg-white **:data-[slot=switch-thumb]:data-checked:ring-1 **:data-[slot=switch-thumb]:data-checked:ring-black/10 **:data-[slot=switch-thumb]:data-checked:ring-inset",
  pill: "rounded-full border border-border/50 bg-card shadow-sm dark:border-white/16 dark:bg-zinc-700/70",
  rosterRow:
    "flex min-h-16 w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-foreground/4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
  rosterRowSelected: "bg-foreground/7 hover:bg-foreground/7 dark:bg-white/8 dark:hover:bg-white/8",
  bubble: `max-w-[85%] rounded-2xl px-3.5 py-2.5 ${TEXT_BODY} leading-6 wrap-break-word`,
  bubbleBot: "self-start bg-message text-message-foreground dark:bg-zinc-700/70",
  bubbleUser: "self-end text-white",
  /** The X writer's draft card: the post as it will read, and the same box while editing. */
  xDraftText: `rounded-xl bg-background/70 px-3 py-2 ${TEXT_BODY} leading-6 whitespace-pre-wrap wrap-break-word dark:bg-zinc-800/70`,
  /** The draft card's "Ask for a change" line, and the small chips for the card's own messages. */
  xDraftAsk: `flex min-w-0 items-center gap-1 rounded-full border border-border bg-background py-1 ps-2 pe-1 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring dark:border-white/10 dark:bg-zinc-800`,
  xDraftChip: `inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-border bg-background/60 px-3 py-1 text-xs text-muted-foreground dark:border-white/10 dark:bg-zinc-800/60 [&_svg]:size-3.5 [&_svg]:shrink-0`,
  xDraftField: `field-sizing-content min-h-24 w-full resize-none rounded-xl border border-border bg-background px-3 py-2 font-[inherit] ${TEXT_BODY} leading-6 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:border-white/10 dark:bg-zinc-800`,
  /** A bot file open for editing in the Settings tab: the card itself is the text box. */
  envField:
    "field-sizing-content max-h-[65vh] min-h-40 w-full resize-none overflow-y-auto rounded-2xl border border-border/60 bg-card px-4 py-3 text-card-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:border-white/6 dark:bg-zinc-800",
  composerPill:
    "flex min-w-0 items-end gap-2 rounded-full border border-border/70 bg-card p-1.25 shadow-sm dark:border-white/8 dark:bg-zinc-700/50",
  composerField: `min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 ${TEXT_BODY} leading-5 outline-none placeholder:text-muted-foreground`,
  chip: "inline-flex min-w-0 items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-xs dark:border-white/8 dark:bg-transparent",
  /** Wraps the roster search: a quieter focus glow in dark; the ring-colored border stays. */
  rosterSearch: "dark:*:has-[input:focus-visible]:ring-ring/10",
  /** Wraps an empty state: its icon tile sits on the zinc chat instead of near-black. */
  emptyState: "dark:**:data-[slot=empty-media]:*:bg-zinc-700",
  /** The bot page window: off-white, near-black in dark so its cards lift off it. */
  pageWindow: "bg-zinc-50 text-foreground dark:bg-[#111111]",
  /** The soft grey banner the avatar overlaps. */
  pageBanner: "bg-linear-to-b from-[#eef1f3] to-[#f3f4f5] dark:from-zinc-800 dark:to-[#161616]",
  /** The bot page's two tabs: the selected one is a grey pill. */
  pageTabs:
    "*:aria-selected:bg-[#e8e8e8] *:aria-selected:font-medium *:aria-selected:text-foreground dark:*:aria-selected:bg-white/14",
  /** A bot page card: white with a hairline, rows divided by a fainter one. */
  pageCard:
    "rounded-[18px] bg-white ring-1 ring-[#eeeeee] dark:bg-[#1b1b1b] dark:ring-white/6 *:not-first:border-t *:not-first:border-[#f2f2f2] dark:*:not-first:border-white/6",
  /** A bot page row: 15.5 px text, 13 x 18 px padding. */
  pageRow: "flex min-w-0 items-center gap-3 px-4.5 py-[13px] text-[15.5px] leading-[19px]",
  /** A row that opens something: the same row, with a hover tint. */
  pageRowAction:
    "w-full text-left first:rounded-t-[18px] last:rounded-b-[18px] hover:bg-black/2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/4",
  /** Wraps the connector rows: 36 x 22 switches, black, white in dark. */
  pageSwitches:
    "**:data-[slot=switch]:[--thumb-size:20px] **:data-[slot=switch]:data-checked:bg-zinc-950 dark:**:data-[slot=switch]:data-checked:bg-white dark:**:data-[slot=switch-thumb]:data-checked:bg-zinc-900",
  /** A connector or app logo's tile. */
  logoTile:
    "inline-grid size-8 shrink-0 place-items-center overflow-hidden rounded-[9px] bg-white ring-1 ring-[#ececec] dark:bg-white/6 dark:ring-white/8",
  /** The bot's name on its page: 26 px, semibold, drawn a touch tight. */
  pageName: "text-[26px] leading-tight font-semibold tracking-[-0.02em]",
  /** The grey role line under the name, and other 15 px grey text on the page. */
  pageText: "text-[15px] text-muted-foreground",
  /** One of the page's two tabs. */
  pageTab:
    "inline-flex h-9 items-center rounded-full px-3.75 text-[15px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
  /** The small grey note under a card. */
  pageNote: "mx-1.5 mt-2.25 text-[13.5px] text-muted-foreground wrap-break-word",
  /** The pale chevron at the end of a row that opens something. */
  pageChevron: "-me-1 size-4.5 shrink-0 text-zinc-300 dark:text-zinc-600",
  /** The grey circle that holds your initials. */
  ownerCircle:
    "inline-grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-linear-135 from-[#6b7a8f] to-[#3f4a5a] text-xs font-semibold text-white",
} as const satisfies Record<string, string>;

export interface BotAccentClasses {
  /** Filled surfaces in the avatar's exact color: send and mic buttons, usage fill. */
  readonly solid: string;
  /** User bubble fill with at least 4.5:1 contrast against its text: white, or near-black on bright faces (gold, yellow, lime); Clear's frosted glass brings its own ink. */
  readonly bubble: string;
  /** Text and icons on `solid`: white where it keeps 3:1 on the face color, else near-black (as the eyes). */
  readonly onSolid: string;
  /** A switch's checked track in the avatar's exact color. */
  readonly checked: string;
  /** Tinted background, e.g. the selected option of a choice card. */
  readonly soft: string;
  /** Accent text readable on the roster and chat surfaces. */
  readonly text: string;
  /** The needs-you dot. */
  readonly dot: string;
  /** Accent ring or outline. */
  readonly ring: string;
  /** SVG fill, the avatar's exact color. */
  readonly fill: string;
  /** Affirmative buttons, when `solid` would read as destructive: a soft tint instead. */
  readonly confirm?: string;
}

/** The face-colored keys come from the avatar face, so the accent always matches the face (its edge and eyes too). */
function withFace(
  color: BotAvatarColor,
  rest: Omit<BotAccentClasses, "solid" | "bubble" | "onSolid" | "checked" | "fill">,
): BotAccentClasses {
  const face = BOT_PALETTE_CLASSES[color];
  return {
    solid: cn(face.swatchClassName, face.surfaceEdgeClassName),
    // A bubble fill of its own stands off the chat, so only the swatch fallback keeps the edge.
    bubble: face.bubbleClassName ?? cn(face.swatchClassName, face.surfaceEdgeClassName),
    onSolid: face.onSolidClassName,
    checked: face.checkedClassName,
    fill: face.fillClassName,
    ...rest,
  };
}

export const BOT_ACCENT_CLASSES: Record<BotAvatarColor, BotAccentClasses> = {
  red: withFace("red", {
    soft: "bg-red-500/10 dark:bg-red-400/15",
    text: "text-red-700 dark:text-red-300",
    dot: "bg-red-600 dark:bg-red-400",
    ring: "ring-red-500/40",
    confirm:
      "bg-red-500/12 text-red-800 inset-ring inset-ring-red-600/30 dark:bg-red-400/30 dark:text-red-50 dark:inset-ring-red-300/55",
  }),
  maroon: withFace("maroon", {
    soft: "bg-rose-800/10 dark:bg-rose-400/15",
    text: "text-rose-800 dark:text-rose-300",
    dot: "bg-rose-800 dark:bg-rose-400",
    ring: "ring-rose-800/40",
    confirm:
      "bg-rose-700/12 text-rose-900 inset-ring inset-ring-rose-800/30 dark:bg-rose-300/35 dark:text-white dark:inset-ring-rose-200/55",
  }),
  orange: withFace("orange", {
    soft: "bg-orange-500/10 dark:bg-orange-400/15",
    text: "text-orange-800 dark:text-orange-300",
    dot: "bg-orange-700 dark:bg-orange-400",
    ring: "ring-orange-500/40",
  }),
  gold: withFace("gold", {
    soft: "bg-amber-400/10 dark:bg-amber-300/15",
    text: "text-amber-800 dark:text-amber-200",
    dot: "bg-amber-700 dark:bg-amber-300",
    ring: "ring-amber-400/40",
  }),
  yellow: withFace("yellow", {
    soft: "bg-yellow-500/10 dark:bg-yellow-400/15",
    text: "text-yellow-800 dark:text-yellow-300",
    dot: "bg-yellow-700 dark:bg-yellow-400",
    ring: "ring-yellow-500/40",
  }),
  lime: withFace("lime", {
    soft: "bg-lime-500/10 dark:bg-lime-400/15",
    text: "text-lime-800 dark:text-lime-300",
    dot: "bg-lime-700 dark:bg-lime-400",
    ring: "ring-lime-500/40",
  }),
  green: withFace("green", {
    soft: "bg-green-500/10 dark:bg-green-400/15",
    text: "text-green-800 dark:text-green-300",
    dot: "bg-green-700 dark:bg-green-400",
    ring: "ring-green-500/40",
  }),
  mint: withFace("mint", {
    soft: "bg-emerald-400/10 dark:bg-emerald-300/15",
    text: "text-emerald-800 dark:text-emerald-200",
    dot: "bg-emerald-700 dark:bg-emerald-300",
    ring: "ring-emerald-400/40",
  }),
  teal: withFace("teal", {
    soft: "bg-teal-500/10 dark:bg-teal-400/15",
    text: "text-teal-800 dark:text-teal-300",
    dot: "bg-teal-700 dark:bg-teal-400",
    ring: "ring-teal-500/40",
  }),
  cyan: withFace("cyan", {
    soft: "bg-cyan-500/10 dark:bg-cyan-400/15",
    text: "text-cyan-800 dark:text-cyan-300",
    dot: "bg-cyan-700 dark:bg-cyan-400",
    ring: "ring-cyan-500/40",
  }),
  blue: withFace("blue", {
    soft: "bg-blue-500/10 dark:bg-blue-400/15",
    text: "text-blue-700 dark:text-blue-300",
    dot: "bg-blue-600 dark:bg-blue-400",
    ring: "ring-blue-500/40",
  }),
  navy: withFace("navy", {
    soft: "bg-blue-900/10 dark:bg-blue-400/15",
    text: "text-blue-900 dark:text-blue-300",
    dot: "bg-blue-900 dark:bg-blue-400",
    ring: "ring-blue-900/40 dark:ring-blue-400/40",
  }),
  violet: withFace("violet", {
    soft: "bg-violet-500/10 dark:bg-violet-400/15",
    text: "text-violet-700 dark:text-violet-300",
    dot: "bg-violet-600 dark:bg-violet-400",
    ring: "ring-violet-500/40",
  }),
  lavender: withFace("lavender", {
    soft: "bg-violet-300/20 dark:bg-violet-300/15",
    text: "text-violet-700 dark:text-violet-200",
    dot: "bg-violet-500 dark:bg-violet-300",
    ring: "ring-violet-300/60",
  }),
  fuchsia: withFace("fuchsia", {
    soft: "bg-fuchsia-500/10 dark:bg-fuchsia-400/15",
    text: "text-fuchsia-700 dark:text-fuchsia-300",
    dot: "bg-fuchsia-600 dark:bg-fuchsia-400",
    ring: "ring-fuchsia-500/40",
  }),
  pink: withFace("pink", {
    soft: "bg-pink-500/10 dark:bg-pink-400/15",
    text: "text-pink-700 dark:text-pink-300",
    dot: "bg-pink-600 dark:bg-pink-400",
    ring: "ring-pink-500/40",
  }),
  brown: withFace("brown", {
    soft: "bg-[#8b5a2b]/10 dark:bg-[#c8915e]/15",
    text: "text-[#7a4b20] dark:text-[#e0b48a]",
    dot: "bg-[#8b5a2b] dark:bg-[#c8915e]",
    ring: "ring-[#8b5a2b]/40 dark:ring-[#c8915e]/40",
  }),
  black: withFace("black", {
    soft: "bg-zinc-500/10 dark:bg-zinc-400/15",
    text: "text-zinc-900 dark:text-zinc-100",
    dot: "bg-zinc-900 dark:bg-zinc-200",
    ring: "ring-zinc-900/40 dark:ring-zinc-300/40",
  }),
  gray: withFace("gray", {
    soft: "bg-zinc-500/10 dark:bg-zinc-400/15",
    text: "text-zinc-600 dark:text-zinc-400",
    dot: "bg-zinc-600 dark:bg-zinc-400",
    ring: "ring-zinc-500/40",
  }),
  white: withFace("white", {
    soft: "bg-zinc-400/10 dark:bg-white/12",
    text: "text-zinc-600 dark:text-zinc-200",
    dot: "bg-zinc-500 dark:bg-zinc-100",
    ring: "ring-zinc-400/40 dark:ring-white/40",
  }),
  clear: withFace("clear", {
    soft: "bg-slate-500/10 dark:bg-slate-400/15",
    text: "text-slate-700 dark:text-slate-300",
    dot: "bg-slate-600 dark:bg-slate-400",
    ring: "ring-slate-500/40 dark:ring-slate-300/40",
  }),
};

/** The bot's accent, from its avatar color (the manifest override, else derived from its handle). */
export function botAccent(manifest: Pick<BotManifest, "handle" | "avatar">): BotAccentClasses {
  return BOT_ACCENT_CLASSES[resolveBotAvatar(manifest).color];
}
