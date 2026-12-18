// @effect-diagnostics nodeBuiltinImport:off - reads the real theme CSS the contrast checks resolve.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";

import { describe, expect, it } from "vite-plus/test";

import { cn } from "~/lib/utils";
import { avatarFromHandle } from "../avatar/botAvatar.logic";
import { BOT_PALETTE_CLASSES, LIGHT_BUBBLE_INK } from "../avatar/botPaletteClasses";
import { BOT_AVATAR_COLORS } from "../botManifest";
import { makeBotManifest } from "../testing/fixtures";
import { BOT_ACCENT_CLASSES, BOTS_THEME, botAccent } from "./botsTheme";

/** Faces whose user bubble keeps the face color with dark text (Layton, 2026-12-12). */
const BRIGHT_BUBBLE_COLORS: readonly string[] = ["gold", "yellow", "lime"];

const ACCENT_KEYS = [
  "solid",
  "bubble",
  "onSolid",
  "checked",
  "soft",
  "text",
  "dot",
  "ring",
  "fill",
] as const;

describe("BOT_ACCENT_CLASSES", () => {
  it("covers every avatar color with all required keys", () => {
    expect(Object.keys(BOT_ACCENT_CLASSES).toSorted()).toEqual([...BOT_AVATAR_COLORS].toSorted());
    for (const color of BOT_AVATAR_COLORS) {
      const accent = BOT_ACCENT_CLASSES[color];
      expect(
        Object.keys(accent)
          .filter((key) => key !== "confirm")
          .toSorted(),
      ).toEqual([...ACCENT_KEYS].toSorted());
      for (const key of ACCENT_KEYS) expect(accent[key].trim(), `${color}.${key}`).not.toBe("");
    }
  });

  it("tints affirmative buttons for the red identities instead of filling them", () => {
    const tinted = BOT_AVATAR_COLORS.filter((color) => BOT_ACCENT_CLASSES[color].confirm);
    expect(tinted.toSorted()).toEqual(["maroon", "red"]);
    for (const color of tinted) {
      expect(BOT_ACCENT_CLASSES[color].confirm).not.toContain(BOT_ACCENT_CLASSES[color].solid);
    }
  });

  it("fills solid surfaces with the avatar face's exact color in light and dark", () => {
    for (const color of BOT_AVATAR_COLORS) {
      const { solid, fill } = BOT_ACCENT_CLASSES[color];
      const face = BOT_PALETTE_CLASSES[color];
      expect(solid.split(" ")[0], color).toBe(face.swatchClassName);
      expect(fill, color).toBe(face.fillClassName);
      for (const mode of ["light", "dark"] as const) {
        expect(classColor(solid, "bg", mode), `${color} ${mode}`).toEqual({
          color: hexToSrgb(face.swatchClassName.slice(4, -1)),
          alpha: 1,
        });
      }
    }
    expect(BOT_ACCENT_CLASSES.orange.solid).toBe("bg-[#f97316]");
  });

  it("edges only the white solid in light and the black solid in dark", () => {
    const edged = BOT_AVATAR_COLORS.filter((color) =>
      BOT_ACCENT_CLASSES[color].solid.includes(" "),
    );
    expect(edged).toEqual(["black", "white"]);
    expect(BOT_ACCENT_CLASSES.black.solid).toBe(
      "bg-[#18181b] dark:inset-ring dark:inset-ring-white/25",
    );
    expect(BOT_ACCENT_CLASSES.white.solid).toBe(
      "bg-[#f4f4f5] not-dark:inset-ring not-dark:inset-ring-zinc-900/20",
    );
  });

  it("leaves the white bot's zinc bubble unedged, and edges the black bubble in dark", () => {
    expect(BOT_ACCENT_CLASSES.white.bubble).toBe("bg-[#71717a]");
    expect(BOT_ACCENT_CLASSES.black.bubble).toBe(BOT_ACCENT_CLASSES.black.solid);
  });

  it("puts white text on solid where it keeps 3:1, near-black elsewhere", () => {
    for (const color of BOT_AVATAR_COLORS) {
      const solid = classColor(BOT_ACCENT_CLASSES[color].solid, "bg", "light").color;
      expect(BOT_ACCENT_CLASSES[color].onSolid, color).toBe(
        contrast(PALETTE.get("white")!, solid) >= 3 ? "text-white" : "text-neutral-950",
      );
    }
    expect(BOT_ACCENT_CLASSES.black.onSolid).toBe("text-white");
    expect(BOT_ACCENT_CLASSES.white.onSolid).toBe("text-neutral-950");
  });

  it("gives each face the eyes that match its text on solid", () => {
    const eyesFor = { "text-white": "fill-white", "text-neutral-950": "fill-zinc-900" };
    for (const color of BOT_AVATAR_COLORS) {
      const { onSolid } = BOT_ACCENT_CLASSES[color];
      expect(onSolid === "text-white" || onSolid === "text-neutral-950", color).toBe(true);
      // The page shows through glass, so its eyes follow the page instead (see the palette test).
      if (BOT_PALETTE_CLASSES[color].glass) continue;
      expect(BOT_PALETTE_CLASSES[color].eyeClassName, color).toBe(
        eyesFor[onSolid as keyof typeof eyesFor],
      );
    }
    for (const color of ["orange", "gold", "green", "mint", "cyan", "lavender", "white"] as const) {
      expect(BOT_PALETTE_CLASSES[color].eyeClassName, color).toBe("fill-zinc-900");
    }
  });

  it("tracks a checked switch in the face's exact color", () => {
    for (const color of BOT_AVATAR_COLORS) {
      const { checked, solid } = BOT_ACCENT_CLASSES[color];
      expect(checked.split(" ")[0], color).toBe(
        `**:data-[slot=switch]:data-checked:${solid.split(" ")[0]}`,
      );
    }
    expect(BOT_ACCENT_CLASSES.blue.checked).toBe("**:data-[slot=switch]:data-checked:bg-[#3b82f6]");
  });

  it("keeps every checked routine thumb white, ringed instead of inked dark", () => {
    expect(BOTS_THEME.routineList).toBe(
      "**:data-[slot=switch-thumb]:data-checked:bg-white **:data-[slot=switch-thumb]:data-checked:ring-1 **:data-[slot=switch-thumb]:data-checked:ring-black/10 **:data-[slot=switch-thumb]:data-checked:ring-inset",
    );
  });
});

describe("botAccent", () => {
  it("follows the manifest avatar override", () => {
    const manifest = makeBotManifest({
      handle: "scout",
      avatar: { shape: "circle", color: "lime" },
    });
    expect(botAccent(manifest)).toBe(BOT_ACCENT_CLASSES.lime);
  });

  it("derives the color from the handle without an override", () => {
    for (const handle of ["scout", "inbox", "coder", "bookkeeper"]) {
      const manifest = makeBotManifest({ handle });
      expect(botAccent(manifest)).toBe(BOT_ACCENT_CLASSES[avatarFromHandle(handle).color]);
    }
  });
});

describe("BOTS_THEME", () => {
  it("fills the dark chat from --bots-chat-surface, the variable the disabled send veil reads", () => {
    expect(BOTS_THEME.chatSurface.split(" ")).toContain("dark:bg-(--bots-chat-surface)");
    expect(classColor(BOTS_THEME.chatSurface, "bg", "dark").color).toEqual(PALETTE.get("zinc-800"));
  });

  it("has every shell token", () => {
    expect(Object.keys(BOTS_THEME).toSorted()).toEqual(
      [
        "shell",
        "rosterColumn",
        "rosterHeader",
        "chatColumn",
        "chatSurface",
        "detailsColumn",
        "detailsTabs",
        "settingsContent",
        "sectionLabel",
        "card",
        "liftedCard",
        "chatCard",
        "optionKey",
        "cardRow",
        "usageTrack",
        "routineList",
        "pill",
        "rosterRow",
        "rosterRowSelected",
        "bubble",
        "bubbleBot",
        "bubbleUser",
        "composerPill",
        "composerField",
        "chip",
        "rosterSearch",
        "emptyState",
        "xDraftText",
        "envField",
        "xDraftField",
        "xDraftAsk",
        "xDraftChip",
        "pageWindow",
        "pageBanner",
        "pageTabs",
        "pageCard",
        "pageRow",
        "pageRowAction",
        "pageSwitches",
        "logoTile",
        "ownerCircle",
        "pageName",
        "pageText",
        "pageTab",
        "pageNote",
        "pageChevron",
      ].toSorted(),
    );
  });
});

type Rgb = readonly [number, number, number];
type Mode = "light" | "dark";

const require = NodeModule.createRequire(import.meta.url);
const TAILWIND_THEME = NodeFS.readFileSync(require.resolve("tailwindcss/theme.css"), "utf8");
const APP_CSS = NodeFS.readFileSync(new URL("../../index.css", import.meta.url), "utf8");

/** Tailwind's palette plus the app's own steps (zinc-25), as sRGB channels in 0..1. */
const PALETTE = new Map<string, Rgb>([
  ["white", [1, 1, 1]],
  ["black", [0, 0, 0]],
]);
for (const css of [TAILWIND_THEME, APP_CSS]) {
  for (const [, name, l, c, h] of css.matchAll(
    /--color-([a-z]+-\d+): oklch\(([\d.]+)% ([\d.]+) ([\d.]+|none)\)/g,
  )) {
    PALETTE.set(name!, oklchToSrgb(Number(l) / 100, Number(c), h === "none" ? 0 : Number(h)));
  }
}

function oklchToSrgb(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const [r, g, bl] = linear.map((channel) => {
    const clipped = Math.min(1, Math.max(0, channel));
    return clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055;
  });
  return [r!, g!, bl!];
}

/** A light-mode theme token (`--background: var(--color-zinc-25)`) as its palette color. */
function lightToken(token: string): Rgb {
  const match = new RegExp(`--${token}: var[(]--color-([a-z0-9-]+)[)];`).exec(APP_CSS);
  const color = match ? PALETTE.get(match[1]!) : undefined;
  if (!color) throw new Error(`No light value for --${token}`);
  return color;
}

function hexToSrgb(hex: string): Rgb {
  return [1, 3, 5].map(
    (start) => parseInt(hex.slice(start, start + 2), 16) / 255,
  ) as unknown as Rgb;
}

/**
 * The color a `bg-*`, `text-*`, `inset-ring-*` or `from-*` class names in `mode`, with its alpha: `dark:` or
 * `not-dark:` first, then the unprefixed class.
 */
function classColor(classes: string, utility: "bg" | "text" | "inset-ring" | "from", mode: Mode) {
  const pattern = new RegExp(`^${utility}-([a-z]+(?:-[0-9]+)?|\\[#[0-9a-f]{6}\\])(?:/([0-9]+))?$`);
  const tokens = classes.split(/\s+/).map((token) => withVariable(token, classes));
  const find = (prefix: string) =>
    tokens
      .filter((token) => token.startsWith(prefix) && !token.slice(prefix.length).includes(":"))
      .map((token) => pattern.exec(token.slice(prefix.length)))
      .find((match) => match !== null);
  const match = find(mode === "dark" ? "dark:" : "not-dark:") ?? find("");
  if (!match) throw new Error(`No ${mode} ${utility} color in "${classes}"`);
  const name = match[1]!;
  if (name.startsWith("[#")) {
    return {
      color: hexToSrgb(name.slice(1, -1)),
      alpha: match[2] === undefined ? 1 : Number(match[2]) / 100,
    };
  }
  const color = PALETTE.get(name) ?? (mode === "light" ? lightToken(name) : undefined);
  if (!color) throw new Error(`${mode} ${utility}-${name} is not a palette color`);
  return { color, alpha: match[2] === undefined ? 1 : Number(match[2]) / 100 };
}

/** `dark:bg-(--name)` as the color its sibling `dark:[--name:var(--color-x)]` sets: `dark:bg-x`. */
function withVariable(token: string, classes: string): string {
  const use = /^(.*?)([a-z-]+)-\((--[a-z-]+)\)$/.exec(token);
  if (!use) return token;
  const [, prefix, utility, name] = use;
  const set = new RegExp(`(?:^|\\s)${prefix}\\[${name}:var\\(--color-([a-z]+-\\d+)\\)\\]`).exec(
    classes,
  );
  return set ? `${prefix}${utility}-${set[1]}` : token;
}

function over(classes: string, mode: Mode, under: Rgb): Rgb {
  const { color, alpha } = classColor(classes, "bg", mode);
  return [0, 1, 2].map((i) => color[i]! * alpha + under[i]! * (1 - alpha)) as unknown as Rgb;
}

function saturation([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
}

function oklabDistance(a: Rgb, b: Rgb): number {
  const [l1, a1, b1] = oklab(a);
  const [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function oklab(color: Rgb): Rgb {
  const [r, g, b] = color.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!);
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!);
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The surfaces accent text and dots sit on: the chat, the roster, and a selected roster row. */
function surfaces(mode: Mode) {
  const shell = over(BOTS_THEME.shell, mode, [0, 0, 0]);
  const chat = over(BOTS_THEME.chatSurface, mode, shell);
  const roster = over(BOTS_THEME.rosterColumn, mode, shell);
  const selectedRow = over(BOTS_THEME.rosterRowSelected, mode, roster);
  return { chat, roster, selectedRow };
}

describe("accent contrast", () => {
  const MODES = ["light", "dark"] as const;

  it.each(MODES)("keeps accent text at 4.5:1 on the roster and chat in %s mode", (mode) => {
    const { chat, roster, selectedRow } = surfaces(mode);
    for (const color of BOT_AVATAR_COLORS) {
      const text = classColor(BOT_ACCENT_CLASSES[color].text, "text", mode).color;
      for (const [surface, background] of Object.entries({ chat, roster, selectedRow })) {
        expect(contrast(text, background), `${color} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(MODES)(
    "keeps user-bubble text at 4.5:1 on every solid fill in %s mode: white, near-black on bright faces",
    (mode) => {
      expect(classColor(BOTS_THEME.bubbleUser, "text", mode)).toEqual({
        color: [1, 1, 1],
        alpha: 1,
      });
      for (const color of BOT_AVATAR_COLORS) {
        if (BOT_PALETTE_CLASSES[color].glass) continue;
        const { bubble } = BOT_ACCENT_CLASSES[color];
        const bright = BRIGHT_BUBBLE_COLORS.includes(color);
        const ink = classColor(cn(BOTS_THEME.bubbleUser, bubble), "text", mode);
        expect(ink, color).toEqual(
          bright ? classColor(LIGHT_BUBBLE_INK, "text", mode) : { color: [1, 1, 1], alpha: 1 },
        );
        const fill = classColor(bubble, "bg", mode);
        expect(fill.alpha, color).toBe(1);
        // A bright face keeps its own color in the bubble instead of a muddy dark shade.
        if (bright)
          expect(fill, color).toEqual(classColor(BOT_ACCENT_CLASSES[color].solid, "bg", mode));
        expect(contrast(ink.color, fill.color), color).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each(MODES)(
    "frosts the Clear bubble over the chat, its own ink at 4.5:1 even under the sheen, in %s mode",
    (mode) => {
      const { chat } = surfaces(mode);
      const { bubble } = BOT_ACCENT_CLASSES.clear;
      expect(classColor(bubble, "bg", mode).alpha).toBeLessThan(1);
      const fill = over(bubble, mode, chat);
      const sheen = classColor(bubble, "from", mode);
      const top = [0, 1, 2].map(
        (i) => sheen.color[i]! * sheen.alpha + fill[i]! * (1 - sheen.alpha),
      ) as unknown as Rgb;
      const ink = classColor(cn(BOTS_THEME.bubbleUser, bubble), "text", mode);
      expect(ink.alpha).toBe(1);
      expect(ink.color).toEqual(mode === "light" ? PALETTE.get("zinc-900") : [1, 1, 1]);
      for (const [where, under] of Object.entries({ fill, top })) {
        expect(contrast(ink.color, under), where).toBeGreaterThanOrEqual(4.5);
      }
      // A visible tint off the chat, so it never melts into the page.
      expect(contrast(fill, chat)).toBeGreaterThanOrEqual(1.05);
      expect(bubble).toContain("inset-ring");
    },
  );

  it.each(MODES)(
    "preserves passing accents and gives the white bot a zinc bubble in %s mode",
    (mode) => {
      for (const color of BOT_AVATAR_COLORS) {
        if (BOT_PALETTE_CLASSES[color].glass) continue;
        const accent = BOT_ACCENT_CLASSES[color];
        const solid = classColor(accent.solid, "bg", mode);
        // Brown's face would sit too close to the gold bubble, so its bubble is a shade darker.
        if (
          contrast([1, 1, 1], solid.color) >= 4.5 &&
          saturation(solid.color) <= 0.62 &&
          color !== "brown"
        ) {
          expect(classColor(accent.bubble, "bg", mode), color).toEqual(solid);
        }
      }
      expect(classColor(BOT_ACCENT_CLASSES.white.bubble, "bg", mode).color).toEqual(
        hexToSrgb("#71717a"),
      );
    },
  );

  it.each(MODES)(
    "keeps every white-text user-bubble fill flat (HSL saturation <= 62%%) in %s mode",
    (mode) => {
      for (const color of BOT_AVATAR_COLORS) {
        // Clear's bubble is a see-through frosted tint, checked on its own above; bright faces keep their own color.
        if (BOT_PALETTE_CLASSES[color].glass || BRIGHT_BUBBLE_COLORS.includes(color)) continue;
        const fill = classColor(BOT_ACCENT_CLASSES[color].bubble, "bg", mode).color;
        expect(saturation(fill), color).toBeLessThanOrEqual(0.625);
      }
    },
  );

  it.each(MODES)("keeps onSolid at 3:1 on solid in %s mode", (mode) => {
    const { chat } = surfaces(mode);
    for (const color of BOT_AVATAR_COLORS) {
      const accent = BOT_ACCENT_CLASSES[color];
      const solid = over(accent.solid, mode, chat);
      const onSolid = classColor(accent.onSolid, "text", mode).color;
      expect(contrast(onSolid, solid), color).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(MODES)("keeps the needs-you dot at 3:1 against its row in %s mode", (mode) => {
    const { roster, selectedRow } = surfaces(mode);
    for (const color of BOT_AVATAR_COLORS) {
      const dot = over(BOT_ACCENT_CLASSES[color].dot, mode, roster);
      for (const [surface, background] of Object.entries({ roster, selectedRow })) {
        expect(contrast(dot, background), `${color} on ${surface}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("resolves the Bots surfaces to soft grays in dark mode, never pure black", () => {
    const { chat, roster } = surfaces("dark");
    const details = over(
      BOTS_THEME.detailsColumn,
      "dark",
      over(BOTS_THEME.shell, "dark", [0, 0, 0]),
    );
    const card = over(BOTS_THEME.card, "dark", details);
    for (const [surface, color] of Object.entries({ chat, roster, details, card })) {
      for (const channel of color) {
        expect(Math.round(channel * 255), surface).toBeGreaterThanOrEqual(20);
        expect(Math.round(channel * 255), surface).toBeLessThanOrEqual(48);
      }
    }
    expect(roster).not.toEqual(chat);
    expect(details).not.toEqual(chat);
  });

  it("lifts the bot bubble, transcript cards and header pill off the dark chat", () => {
    const { chat } = surfaces("dark");
    const bubble = over(BOTS_THEME.bubbleBot, "dark", chat);
    const card = over(BOTS_THEME.chatCard, "dark", chat);
    const pill = over(BOTS_THEME.pill, "dark", chat);
    for (const [surface, color] of Object.entries({ bubble, card, pill })) {
      expect(contrast(color, chat), surface).toBeGreaterThanOrEqual(1.2);
    }
    expect(bubble).toEqual(card);
    const muted = classColor("text-neutral-400", "text", "dark").color;
    for (const [surface, color] of Object.entries({ bubble, card, pill })) {
      expect(contrast(muted, color), `muted text on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the option keys distinct from the dark question card", () => {
    const card = over(BOTS_THEME.chatCard, "dark", surfaces("dark").chat);
    const key = over(BOTS_THEME.optionKey, "dark", card);
    expect(contrast(key, card)).toBeGreaterThanOrEqual(1.2);
    expect(
      contrast(classColor(BOTS_THEME.optionKey, "text", "dark").color, key),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the light option keys distinct from a white card", () => {
    const key = over(BOTS_THEME.optionKey, "light", [1, 1, 1]);
    const outline = PALETTE.get("zinc-300")!;
    expect(contrast(outline, key)).toBeGreaterThanOrEqual(1.4);
    expect(
      contrast(classColor(BOTS_THEME.optionKey, "text", "light").color, key),
    ).toBeGreaterThanOrEqual(4.5);
  });

  // White melts into the light chat and usage track, black into the dark chat: the edge carries it.
  it.each([
    ["white", "light"],
    ["black", "dark"],
  ] as const)(
    "outlines the %s solid against the chat and usage track in %s mode",
    (color, mode) => {
      const { chat } = surfaces(mode);
      const card = over(
        BOTS_THEME.card,
        mode,
        over(BOTS_THEME.detailsColumn, mode, over(BOTS_THEME.shell, mode, [0, 0, 0])),
      );
      const track = over(BOTS_THEME.usageTrack, mode, card);
      const { solid } = BOT_ACCENT_CLASSES[color];
      const edgeRing = classColor(solid, "inset-ring", mode);
      for (const [surface, under] of Object.entries({ chat, track })) {
        const fill = over(solid, mode, under);
        const edge = [0, 1, 2].map(
          (i) => edgeRing.color[i]! * edgeRing.alpha + fill[i]! * (1 - edgeRing.alpha),
        ) as unknown as Rgb;
        const seen = Math.max(contrast(fill, under), contrast(edge, under));
        expect(seen, surface).toBeGreaterThanOrEqual(1.3);
      }
      const fill = over(solid, mode, chat);
      expect(contrast(fill, chat), "fill alone on the chat").toBeLessThan(1.3);
      const otherMode = mode === "light" ? "dark" : "light";
      expect(() => classColor(solid, "inset-ring", otherMode)).toThrow();
    },
  );

  it.each(MODES)("shows the empty usage track against its card in %s mode", (mode) => {
    const shell = over(BOTS_THEME.shell, mode, [0, 0, 0]);
    const details = over(BOTS_THEME.detailsColumn, mode, shell);
    const card = over(BOTS_THEME.card, mode, details);
    const track = over(BOTS_THEME.usageTrack, mode, card);
    expect(contrast(track, card)).toBeGreaterThanOrEqual(1.2);
  });

  it("tints the light details column a visible step away from the chat", () => {
    const shell = over(BOTS_THEME.shell, "light", [0, 0, 0]);
    const details = over(BOTS_THEME.detailsColumn, "light", shell);
    const { chat } = surfaces("light");
    expect(luminance(details)).toBeLessThan(luminance(chat));
    // zinc-50 on the zinc-25 chat (rgb 250 on 252) read as the same surface.
    expect(contrast(details, chat)).toBeGreaterThan(contrast(PALETTE.get("zinc-50")!, chat) * 1.02);
  });

  it("tints the light transcript cards a visible step off the chat, toward the bubble", () => {
    const { chat } = surfaces("light");
    // --message-surface: zinc-200 at 55% over zinc-100.
    const bubble = [0, 1, 2].map(
      (i) => PALETTE.get("zinc-200")![i]! * 0.55 + PALETTE.get("zinc-100")![i]! * 0.45,
    ) as unknown as Rgb;
    const alpha = Number(/(?:^| )bg-message\/(\d+)/.exec(BOTS_THEME.chatCard)![1]) / 100;
    const card = [0, 1, 2].map(
      (i) => bubble[i]! * alpha + chat[i]! * (1 - alpha),
    ) as unknown as Rgb;
    // At /30 the card sat about 1-2% off the canvas and all but vanished.
    expect(contrast(card, chat)).toBeGreaterThanOrEqual(1.06);
    expect(luminance(card)).toBeGreaterThan(luminance(bubble));
  });

  it("gives the dark red and maroon confirm more weight than the outlined decline", () => {
    const card = over(BOTS_THEME.chatCard, "dark", surfaces("dark").chat);
    for (const color of ["red", "maroon"] as const) {
      const accent = BOT_ACCENT_CLASSES[color];
      const confirm = over(accent.confirm!, "dark", card);
      const solid = over(accent.solid, "dark", card);
      expect(contrast(confirm, card), color).toBeGreaterThanOrEqual(1.4);
      // Still a tint, well short of a filled destructive button.
      expect(contrast(confirm, solid), color).toBeGreaterThanOrEqual(1.2);
    }
  });
});

describe("palette distinctness", () => {
  const ZINC = new Set(["black", "gray", "white"]);
  const pairs = BOT_AVATAR_COLORS.flatMap((first, index) =>
    BOT_AVATAR_COLORS.slice(index + 1).map((second) => [first, second] as const),
  );

  it("sets every pair of faces at least 0.075 apart in OKLab", () => {
    const face = (color: (typeof BOT_AVATAR_COLORS)[number]) =>
      hexToSrgb(BOT_PALETTE_CLASSES[color].swatchClassName.slice(4, -1));
    for (const [first, second] of pairs) {
      expect(oklabDistance(face(first), face(second)), `${first}/${second}`).toBeGreaterThanOrEqual(
        0.075,
      );
    }
  });

  it.each(["light", "dark"] as const)(
    "sets every pair of user-bubble fills apart in OKLab in %s mode, the zinc grays at least 0.04",
    (mode) => {
      const bubble = (color: (typeof BOT_AVATAR_COLORS)[number]) =>
        classColor(BOT_ACCENT_CLASSES[color].bubble, "bg", mode).color;
      for (const [first, second] of pairs) {
        const floor = ZINC.has(first) && ZINC.has(second) ? 0.04 : 0.075;
        expect(
          oklabDistance(bubble(first), bubble(second)),
          `${first}/${second}`,
        ).toBeGreaterThanOrEqual(floor);
      }
    },
  );
});
