import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render, stubGlobal } from "../../../test/render";
import "~/index.css";
import { cn } from "~/lib/utils";
import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES } from "../botManifest";
import { BOTS_THEME } from "../screen/botsTheme";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { AvatarPicker } from "./AvatarPicker";
import { BotAvatarFace } from "./BotAvatarFace";

const SHOTS = "../../../../../.t3/screenshots/bot-3fk8";

/** Reduced motion, so no face is caught mid-blink in a screenshot. */
function stillFaces() {
  const matchMedia = window.matchMedia.bind(window);
  return stubGlobal("matchMedia", (query: string) =>
    query === "(prefers-reduced-motion: reduce)"
      ? Object.assign(new EventTarget(), { matches: true })
      : matchMedia(query),
  );
}

async function eachTheme(run: (theme: "light" | "dark") => Promise<void>) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"] as const) {
      root.classList.toggle("dark", theme === "dark");
      await settleThemeForScreenshot();
      for (const face of document.querySelectorAll("svg")) face.pauseAnimations();
      await run(theme);
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** The eyes' computed fill. */
function eyeFill(face: Element): string {
  return getComputedStyle(face.querySelector("[data-bot-avatar-eyes] path")!).fill;
}

it("draws Clear as see-through glass with page-colored eyes in every shape", async () => {
  using _still = stillFaces();
  await page.viewport(1277, 736);
  await using screen = await render(
    <section
      data-testid="sheet"
      className={cn(BOTS_THEME.chatSurface, "h-dvh gap-5 p-6 text-foreground")}
    >
      <h1 className="text-xl font-semibold">Clear, 96 px and 24 px</h1>
      <div className="grid grid-cols-7 gap-x-4 gap-y-5">
        {BOT_AVATAR_SHAPES.map((shape) => (
          <figure key={shape} className="flex items-end gap-3">
            <BotAvatarFace shape={shape} color="clear" size={96} seed="clear" />
            <BotAvatarFace shape={shape} color="clear" size={24} seed="clear" />
          </figure>
        ))}
      </div>
      <div className={cn(BOTS_THEME.rosterColumn, "w-full flex-row items-center gap-3 p-3")}>
        <span className="text-muted-foreground text-sm">Roster, 24 and 20 px</span>
        {BOT_AVATAR_SHAPES.map((shape) => (
          <span key={shape} className="flex items-center gap-1">
            <BotAvatarFace shape={shape} color="clear" size={24} seed="clear" />
            <BotAvatarFace shape={shape} color="clear" size={20} seed="clear" />
          </span>
        ))}
      </div>
    </section>,
  );
  const sheet = screen.getByTestId("sheet");
  await expect.element(sheet).toBeVisible();
  const faces = [...sheet.element().querySelectorAll("svg[data-bot-avatar-color='clear']")];
  expect(faces).toHaveLength(BOT_AVATAR_SHAPES.length * 4);
  for (const face of faces) {
    expect(face.querySelector("[data-bot-avatar-glass]")).not.toBeNull();
    expect(face.querySelector("[data-bot-avatar-edge]")).not.toBeNull();
  }
  await eachTheme(async (theme) => {
    for (const face of faces) {
      // zinc-900 in light mode, white in dark.
      expect(eyeFill(face), theme).toBe(
        theme === "dark" ? "rgb(255, 255, 255)" : "oklch(0.21 0.006 285.885)",
      );
    }
    await page.screenshot({ element: sheet, path: `${SHOTS}/clear-faces-${theme}.png` });
  });
});

it("shows Clear last in the picker as a glass swatch", async () => {
  using _still = stillFaces();
  await page.viewport(1277, 736);
  await using screen = await render(
    <section className={cn(BOTS_THEME.chatSurface, "h-dvh items-center justify-center p-6")}>
      <div data-testid="picker" className="w-105 bg-background p-4 text-foreground">
        <AvatarPicker
          value={{ shape: "bubble", color: "clear" }}
          handle="glass"
          onChange={() => {}}
        />
      </div>
    </section>,
  );
  const colors = screen.getByRole("group", { name: "Color" });
  const buttons = [...colors.element().querySelectorAll("button")];
  expect(buttons).toHaveLength(BOT_AVATAR_COLORS.length);
  expect(buttons.at(-1)).toHaveAttribute("aria-label", "Clear");
  expect(buttons.at(-1)).toHaveAttribute("aria-pressed", "true");
  const swatch = buttons.at(-1)!.querySelector("span")!;
  expect(getComputedStyle(swatch).backgroundImage).toContain("radial-gradient");
  const section = screen.container.querySelector("section")!;
  await eachTheme(async (theme) => {
    await page.screenshot({ element: section, path: `${SHOTS}/clear-picker-${theme}.png` });
  });
});
