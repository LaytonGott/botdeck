import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { PlusIcon } from "lucide-react";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { BotComposer } from "../chat/BotComposer";
import { BotDetailsPanel } from "../details/BotDetailsPanel";
import { BotUsageCard } from "../details/BotUsageCard";
import type { BotUsageSummary } from "../details/botUsageSummary";
import { BOTS_PATH } from "../entry/botsCommand";
import { RosterColumn } from "../roster/RosterColumn";
import { makeBot } from "../testing/fixtures";
import { BOTS_THEME } from "./botsTheme";

const state = vi.hoisted(() => ({
  summary: null as BotUsageSummary | null,
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
}));

vi.mock(import("../chat/useBotChatItems"), () => ({
  useBotChatItems: () => ({
    items: [],
    status: "ready",
    working: false,
    hasEarlier: false,
    loadEarlier: () => {},
  }),
}));
vi.mock(import("../chat/useBotPendingRequests"), () => ({
  useBotPendingRequests: () => ({ questions: [] }) as never,
}));
vi.mock(import("~/speech/useTextFieldSpeech"), () => ({
  useTextFieldSpeech: () =>
    ({
      available: true,
      state: { phase: "idle" },
      preview: null,
      freezesEditor: false,
      start: () => {},
      submitAfterDictation: () => {},
    }) as never,
  TextFieldSpeechControls: () => <></>,
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => vi.fn()) as never,
}));
vi.mock(import("../details/botUsageSummary"), () => ({
  botUsageSummary: () => state.summary,
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShell: ((ref: unknown) => (ref === null ? null : SCOUT.chat)) as never,
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      // The composer reads the bot's model, so tests without a provider list get the real atom.
      providersValueAtom: ((id: never) =>
        state.providers ?? actual.serverEnvironment.providersValueAtom(id)) as never,
    },
  };
});
vi.mock(import("../routines/RoutinesCard"), () => ({ RoutinesCard: () => null }));
vi.mock(import("../newBot/NewBotButton"), () => ({
  NewBotButton: () => (
    <Button variant="ghost" size="icon-sm-pill" aria-label="New bot">
      <PlusIcon />
    </Button>
  ),
}));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.1";
const EOUI_SCREENSHOTS = "../../../../../.t3/screenshots/bot-eoui";
const INSTANCE_ID = ProviderInstanceId.make("claude-work");
const SCOUT = makeBot({
  name: "Scout",
  manifest: { avatar: { shape: "circle", color: "violet" } },
  shell: { modelSelection: createModelSelection(INSTANCE_ID, "claude-sonnet-5-5") },
});
const ROSTER = ["Scout", "Ledger", "Inbox"].map((name) =>
  makeBot({ handle: name.toLowerCase(), name }),
);

type Rgba = readonly [number, number, number, number];

/** Paints CSS colors over each other, bottom first, and reads the resulting pixel. */
function paint(...colors: ReadonlyArray<string>): Rgba {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a!];
}

/** WCAG relative luminance of an opaque pixel. */
function luminance([r, g, b]: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Every background from the page down to `element`, outermost first, so `paint` can flatten them. */
function backgroundStack(element: Element): string[] {
  const stack: string[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    stack.unshift(getComputedStyle(node).backgroundColor);
  }
  return ["#fff", ...stack];
}

const surface = (element: Element) => paint(...backgroundStack(element));

/** The color of `element`'s box-shadow with the widest spread (a ring), painted over its surface. */
function ringOver(element: Element): Rgba {
  const shadows = getComputedStyle(element).boxShadow.split(/,(?![^(]*\))/);
  const ring = shadows
    .map((shadow) => ({
      color: /^\s*(\w+\([^)]*\)|#\w+|\w+)/.exec(shadow)?.[1] ?? "transparent",
      spread: Number(/(-?[\d.]+)px(?:\s+inset)?\s*$/.exec(shadow)?.[1] ?? 0),
    }))
    .toSorted((a, b) => b.spread - a.spread)[0]!;
  return paint(...backgroundStack(element), ring.color);
}

async function settle() {
  await Promise.all(document.getAnimations().map((animation) => animation.finished));
}

async function inDark<T>(read: () => T | Promise<T>): Promise<T> {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  root.classList.add("dark");
  try {
    await settle();
    return await read();
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** Puts the root in `theme`, waits for its color transitions to finish, then reads. */
async function inTheme<T>(theme: "light" | "dark", read: () => T): Promise<T> {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  root.classList.toggle("dark", theme === "dark");
  try {
    await settle();
    return read();
  } finally {
    root.classList.toggle("dark", wasDark);
    await settle();
  }
}

async function screenshotBothThemes(name: string, dir = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  const pageClasses = ["bg-background", "text-foreground"].filter(
    (token) => !document.body.classList.contains(token),
  );
  document.body.classList.add(...pageClasses);
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await settle();
      await page.screenshot({ path: `${dir}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
    document.body.classList.remove(...pageClasses);
  }
}

function provider(): ServerProvider {
  return {
    instanceId: INSTANCE_ID,
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-11-03T00:00:00.000Z",
    models: [],
    skills: [],
    slashCommands: [],
  };
}

async function renderRoster() {
  await page.viewport(390, 260);
  return render(
    <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
      <RosterColumn
        bots={ROSTER}
        isPending={false}
        hasFailedReads={false}
        selected={ROSTER[0]!.ref}
        onSelect={() => {}}
        selectedRoomId={null}
        onSelectRoom={() => {}}
      />
    </aside>,
    { router: BOTS_PATH },
  );
}

function scoped(summary: BotUsageSummary): Disposable {
  state.summary = summary;
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([provider()]);
  return { [Symbol.dispose]: () => void (state.summary = null) };
}

describe("Bots mode in dark mode", () => {
  it("keeps the search toggle's open state soft", async () => {
    await using screen = await renderRoster();
    const toggle = screen.getByRole("button", { name: "Search bots" });
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await expect.element(screen.getByRole("searchbox")).toHaveFocus();
    // Move the pointer off so the capture shows the open state, not hover.
    await screen.getByRole("searchbox").hover();

    const header = toggle.element().closest("header")!;
    const dark = await inDark(() => ({
      toggle: surface(toggle.element()),
      header: surface(header),
    }));
    expect(contrast(dark.toggle, dark.header)).toBeLessThan(1.25);
    await screenshotBothThemes("search-open-390");
  });

  it("lifts the composer pill off the chat surface", async () => {
    await page.viewport(640, 220);
    await using screen = await render(
      <div className={cn(BOTS_THEME.chatSurface, "h-dvh justify-end text-foreground")}>
        <BotComposer bot={SCOUT} chatRef={SCOUT.chatRef as ScopedThreadRef} />
      </div>,
    );
    const field = screen.getByRole("textbox").element();
    const pill = field.parentElement!;
    const chat = pill.closest("[class*='bg-background']")!;

    const dark = await inDark(() => ({
      pill: surface(pill),
      chat: surface(chat),
      border: paint(...backgroundStack(chat), getComputedStyle(pill).borderTopColor),
    }));
    expect(contrast(dark.pill, dark.chat)).toBeGreaterThan(1.15);
    expect(contrast(dark.border, dark.chat)).toBeGreaterThan(1.3);
    await screenshotBothThemes("composer-640");
  });

  it.each([0, 3, 50, 100])("shows the usage track at %i%% in dark", async (usedPercent) => {
    using _state = scoped({
      kind: "limit",
      label: "Weekly",
      windowKind: "weekly",
      usedPercent,
      resetsAt: null,
      tone: null,
    });
    await page.viewport(320, 180);
    const container = document.createElement("div");
    container.className = `${BOTS_THEME.detailsColumn} h-dvh p-4 text-foreground`;
    await using screen = await render(<BotUsageCard bot={SCOUT} />, { container });

    const meter = screen.getByRole("meter", { name: "Usage" });
    await expect.element(meter).toHaveAttribute("aria-valuenow", String(usedPercent));
    const card = meter.element().closest("section")!;
    const dark = await inDark(() => ({
      track: surface(meter.element()),
      card: surface(card),
    }));
    expect(contrast(dark.track, dark.card)).toBeGreaterThan(1.3);
    await screenshotBothThemes(`usage-${usedPercent}`);
  });

  it.each([390, 1280])(
    "softens the search focus glow but keeps a clear edge at %i px",
    async (width) => {
      await using screen = await renderRoster();
      await page.viewport(width, 260);
      await screen.getByRole("button", { name: "Search bots" }).click();
      const field = screen.getByRole("searchbox");
      await expect.element(field).toHaveFocus();
      const group = field.element().closest("[data-slot=input-group]")!;
      const read = () => ({
        field: surface(group),
        ring: ringOver(group),
        edge: paint(...backgroundStack(group), getComputedStyle(group).borderTopColor),
      });
      const dark = await inTheme("dark", read);
      expect(contrast(dark.ring, dark.field)).toBeLessThan(1.15);
      expect(contrast(dark.edge, dark.field)).toBeGreaterThanOrEqual(3);
      const light = await inTheme("light", read);
      expect(contrast(light.edge, light.field)).toBeGreaterThanOrEqual(3);
      await screenshotBothThemes(`search-focus-${width}`, EOUI_SCREENSHOTS);
    },
  );

  it.each([390, 1280])(
    "fills the active details tab solidly with readable text at %i px",
    async (width) => {
      await page.viewport(width, 520);
      await using screen = await render(
        <aside aria-label="Bot details" className={cn(BOTS_THEME.detailsColumn, "h-dvh w-80")}>
          <BotDetailsPanel bot={SCOUT} onClose={() => {}} />
        </aside>,
      );
      const active = screen.getByRole("tab", { name: "Settings" });
      await expect.element(active).toHaveAttribute("aria-selected", "true");
      const inactive = screen.getByRole("tab", { name: "Knowledge" });
      const read = () => ({
        active: surface(active.element()),
        track: surface(active.element().parentElement!),
        text: paint(...backgroundStack(active.element()), getComputedStyle(active.element()).color),
        idle: paint(
          ...backgroundStack(inactive.element()),
          getComputedStyle(inactive.element()).color,
        ),
      });
      const dark = await inTheme("dark", read);
      const light = await inTheme("light", read);
      for (const [theme, colors] of Object.entries({ dark, light })) {
        expect(contrast(colors.active, colors.track), theme).toBeGreaterThanOrEqual(1.15);
        expect(contrast(colors.text, colors.active), theme).toBeGreaterThanOrEqual(7);
        expect(colors.text, theme).not.toEqual(colors.idle);
      }
      expect(contrast(dark.active, dark.track)).toBeGreaterThanOrEqual(1.4);
      await screenshotBothThemes(`details-tabs-${width}`, EOUI_SCREENSHOTS);
    },
  );
});
