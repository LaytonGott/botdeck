import { expect, it } from "vite-plus/test";

import { BOT_AVATAR_COLORS } from "./botAvatar.logic";
import { BOT_PALETTE_CLASSES } from "./botPaletteClasses";

it("gives every palette color one bright shade for its face, swatch, border and checked switch", () => {
  expect(new Set(BOT_AVATAR_COLORS).size).toBe(21);
  const shades = new Set<string>();
  for (const color of BOT_AVATAR_COLORS) {
    const { fillClassName, swatchClassName, borderClassName, checkedClassName } =
      BOT_PALETTE_CLASSES[color];
    const shade = /^fill-\[(#[0-9a-f]{6})\]$/.exec(fillClassName)?.[1];
    expect(shade, color).toBeDefined();
    expect(swatchClassName).toBe(`bg-[${shade}]`);
    expect(borderClassName.split(" ")[0], color).toBe(`border-[${shade}]`);
    expect(checkedClassName.split(" ")[0], color).toBe(
      `**:data-[slot=switch]:data-checked:bg-[${shade}]`,
    );
    shades.add(shade!);
  }
  expect(shades.size).toBe(21);
});

it("keeps a visible stand-in border only where the black and white faces melt into the surface", () => {
  const extra = BOT_AVATAR_COLORS.filter((color) =>
    BOT_PALETTE_CLASSES[color].borderClassName.includes(" "),
  );
  expect(extra).toEqual(["black", "white"]);
  expect(BOT_PALETTE_CLASSES.black.borderClassName).toBe("border-[#18181b] dark:border-zinc-400");
  expect(BOT_PALETTE_CLASSES.white.borderClassName).toBe(
    "border-[#f4f4f5] not-dark:border-zinc-300",
  );
});

it("derives the eyes and the text on solid from the same ink, except on see-through glass", () => {
  for (const color of BOT_AVATAR_COLORS) {
    const { ink, eyeClassName, onSolidClassName, glass } = BOT_PALETTE_CLASSES[color];
    expect(onSolidClassName, color).toBe(ink === "dark" ? "text-neutral-950" : "text-white");
    expect(eyeClassName, color).toBe(
      glass ? "fill-zinc-900 dark:fill-white" : ink === "dark" ? "fill-zinc-900" : "fill-white",
    );
  }
});

it("makes only Clear a glass face, last in the palette, with a glass swatch and a slate accent", () => {
  const glass = BOT_AVATAR_COLORS.filter((color) => BOT_PALETTE_CLASSES[color].glass);
  expect(glass).toEqual(["clear"]);
  expect(BOT_AVATAR_COLORS.at(-1)).toBe("clear");
  const clear = BOT_PALETTE_CLASSES.clear;
  expect(clear.glass!.swatchClassName).toMatch(/^bg-\[radial-gradient\(/);
  // The accent the send button, switches and usage bar use: slate-500, with white text.
  expect(clear.swatchClassName).toBe("bg-[#64748b]");
  expect(clear.ink).toBe("white");
});

it("outlines only the black and white faces", () => {
  const edged = BOT_AVATAR_COLORS.filter((color) => BOT_PALETTE_CLASSES[color].edgeClassName);
  expect(edged).toEqual(["black", "white"]);
  const surfaceEdged = BOT_AVATAR_COLORS.filter(
    (color) => BOT_PALETTE_CLASSES[color].surfaceEdgeClassName,
  );
  expect(surfaceEdged).toEqual(["black", "white"]);
});

it("thickens the small eyes only on the black face, in its white ink", () => {
  const crisp = BOT_AVATAR_COLORS.filter(
    (color) => BOT_PALETTE_CLASSES[color].smallEyeStrokeClassName,
  );
  expect(crisp).toEqual(["black"]);
  expect(BOT_PALETTE_CLASSES.black.smallEyeStrokeClassName).toBe("stroke-white");
  expect(BOT_PALETTE_CLASSES.black.ink).toBe("white");
});

it("firms the checked thumb's ring only on the light tracks, the faces with dark ink", () => {
  const ring = "**:data-[slot=switch]:data-checked:*:data-[slot=switch-thumb]:ring-black/15";
  for (const color of BOT_AVATAR_COLORS) {
    const { checkedClassName, ink } = BOT_PALETTE_CLASSES[color];
    expect(checkedClassName.split(" ").includes(ring), color).toBe(ink === "dark");
  }
});
