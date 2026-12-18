import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { formatUpcomingTimestamp } from "~/timestampFormat";

import { fakeTimers, render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { botAccent, BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotUsageCard } from "./BotUsageCard";
import { botUsageSummary, type BotUsageSummary } from "./botUsageSummary";

const INSTANCE_ID = ProviderInstanceId.make("claude-work");
const NOW = new Date("2026-12-04T10:00:00.000Z");
const RESETS_AT = "2026-12-05T15:30:00.000Z";
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.1";

const state = vi.hoisted(() => ({
  summary: null as BotUsageSummary | null,
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
}));

vi.mock(import("./botUsageSummary"), () => ({
  botUsageSummary: vi.fn(() => state.summary),
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  // The card reads the chat shell the roster already holds; the fixture stands in for the store.
  useQuietThreadShell: ((ref: unknown) => (ref === null ? null : SCOUT.chat)) as never,
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
    },
  };
});
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
}));
vi.mock(import("~/components/usage/UsageAccessDialog"), () => ({
  UsageAccessDialog: (props: { prompts: ReadonlyArray<{ instanceId: string }> }) => (
    <div role="dialog" aria-label="Usage access">
      {props.prompts.map((prompt) => prompt.instanceId).join(",")}
    </div>
  ),
}));

const SCOUT = makeBot({
  handle: "scout",
  name: "Scout",
  // Violet, so the bot's own fill reads apart from the error token in screenshots.
  manifest: { avatar: { shape: "circle", color: "violet" } },
  shell: { modelSelection: createModelSelection(INSTANCE_ID, "claude-sonnet-5-5") },
});
const NO_CHAT = makeBot({ handle: "quiet", chat: "none" });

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

function limit(overrides: Partial<Extract<BotUsageSummary, { kind: "limit" }>> = {}) {
  return {
    kind: "limit",
    label: "Weekly",
    windowKind: "weekly",
    usedPercent: 42,
    resetsAt: RESETS_AT,
    tone: null,
    ...overrides,
  } satisfies BotUsageSummary;
}

function scoped(summary: BotUsageSummary | null): Disposable {
  state.summary = summary;
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([provider()]);
  vi.mocked(botUsageSummary).mockClear();
  return { [Symbol.dispose]: () => void (state.summary = null) };
}

/** The details panel's 320 px column and its dark surface, with its 16 px gutter. */
function column(): HTMLElement {
  const container = document.createElement("div");
  container.className = `${BOTS_THEME.detailsColumn} h-dvh p-4 text-foreground`;
  return container;
}

function renderCard(bot: Bot = SCOUT) {
  return render(<BotUsageCard bot={bot} />, { container: column() });
}

async function screenshotBothThemes(name: string, dir = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // Theme colors transition; a capture mid-way shows neither theme.
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${dir}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** Paints CSS colors over each other, bottom first, and reads the resulting sRGB pixel. */
function paint(...colors: ReadonlyArray<string>): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

function contrast(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const luminance = (rgb: ReadonlyArray<number>) => {
    const [red = 0, green = 0, blue = 0] = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** The element's background flattened over every ancestor's, down from a white page. */
function surface(element: Element): [number, number, number] {
  const stack: string[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    stack.unshift(getComputedStyle(node).backgroundColor);
  }
  return paint("#fff", ...stack);
}

describe("BotUsageCard", () => {
  it("shows the used share, window, bar and reset time", async () => {
    using _timers = fakeTimers({ now: NOW });
    using _state = scoped(limit());
    await using screen = await renderCard();

    await expect.element(screen.getByText("42% used")).toBeVisible();
    await expect.element(screen.getByText("Weekly")).toBeVisible();
    const resetTime = formatUpcomingTimestamp(RESETS_AT, "locale", NOW.getTime());
    await expect.element(screen.getByText(`Resets ${resetTime}`)).toBeVisible();

    const meter = screen.getByRole("meter", { name: "Usage" });
    await expect.element(meter).toHaveAttribute("aria-valuenow", "42");
    await expect.element(meter).toHaveAttribute("aria-valuemin", "0");
    await expect.element(meter).toHaveAttribute("aria-valuemax", "100");
    const fill = screen.getByTestId("bot-usage-fill");
    await expect.element(fill).toHaveAttribute("style", "width: 42%;");
    await expect.element(fill).toHaveClass(...botAccent(SCOUT.manifest).solid.split(" "));

    expect(botUsageSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({
        providerInstanceId: INSTANCE_ID,
        model: "claude-sonnet-5-5",
        now: NOW.getTime(),
      }),
      expect.any(Function),
    );
  });

  it("drops the reset line when the window has no reset time", async () => {
    using _state = scoped(limit({ resetsAt: null }));
    await using screen = await renderCard();

    await expect.element(screen.getByText("42% used")).toBeVisible();
    await expect.element(screen.getByText(/^Resets /)).not.toBeInTheDocument();
  });

  it.each(["warning", "error"] as const)(
    "keeps the bot accent fill at the %s level",
    async (tone) => {
      using _state = scoped(limit({ usedPercent: 92, tone }));
      await using screen = await renderCard();

      const fill = screen.getByTestId("bot-usage-fill");
      await expect.element(fill).toHaveClass(...botAccent(SCOUT.manifest).solid.split(" "));
      await expect.element(fill).not.toHaveClass("bg-warning");
      await expect.element(fill).not.toHaveClass("bg-destructive");
      await expect.element(fill).toHaveAttribute("style", "width: 92%;");
    },
  );

  it.each([
    ["white", "#f4f4f5", "light"],
    ["black", "#18181b", "dark"],
  ] as const)(
    "edges the %s bot's fill in the exact face color %s only in %s mode",
    async (color, hex, edgedTheme) => {
      using _state = scoped(limit());
      await using screen = await renderCard(
        makeBot({ handle: color, manifest: { avatar: { shape: "circle", color } } }),
      );
      const fill = screen.getByTestId("bot-usage-fill");
      await expect.element(fill).toBeVisible();
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"] as const) {
          root.classList.toggle("dark", theme === "dark");
          const style = getComputedStyle(fill.element());
          expect(paint(style.backgroundColor), theme).toEqual(paint(hex));
          expect(style.boxShadow.includes(" 1px inset"), theme).toBe(theme === edgedTheme);
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
      await screenshotBothThemes(`usage-${color}`, "../../../../../.t3/screenshots/bot-w036");
    },
  );

  it("asks for usage access and opens the access dialog", async () => {
    using _state = scoped({ kind: "needs-access" });
    await using screen = await renderCard();

    await expect.element(screen.getByText("Allow access to see usage")).toBeVisible();
    await expect
      .element(page.getByRole("dialog", { name: "Usage access" }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Set up" }).click();
    await expect
      .element(page.getByRole("dialog", { name: "Usage access" }))
      .toHaveTextContent(INSTANCE_ID);
  });

  it("shows a friendly empty state when the model reports no usage", async () => {
    using _state = scoped({ kind: "unavailable", notice: null });
    await using screen = await renderCard();
    await expect.element(screen.getByText("No usage to show")).toBeVisible();
    const explanation = screen.getByText(
      "This model doesn't report usage. Chats still work as usual.",
    );
    await expect.element(explanation).toBeVisible();
    await expect.element(explanation).toHaveClass("text-muted-foreground");
    await expect.element(screen.getByRole("meter")).not.toBeInTheDocument();
    await expect.element(screen.getByTestId("bot-usage-fill")).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("link", { name: "All usage" }))
      .toHaveAttribute("href", "/usage");
  });

  it("keeps the empty state as tall as a one-line card at 320 px", async () => {
    async function cardHeight(summary: BotUsageSummary, text: string) {
      using _state = scoped(summary);
      await using screen = await renderCard();
      await expect.element(screen.getByText(text)).toBeVisible();
      return screen.getByRole("region", { name: "Usage" }).element().getBoundingClientRect().height;
    }
    const oneLine = await cardHeight({ kind: "needs-access" }, "Allow access to see usage");
    const empty = await cardHeight({ kind: "unavailable", notice: null }, "No usage to show");
    expect(empty).toBe(oneLine);
  });

  it("shows the unavailable notice when there is one", async () => {
    using _state = scoped({ kind: "unavailable", notice: "Sign in again to see limits." });
    await using screen = await renderCard();
    await expect.element(screen.getByText("No usage to show")).toBeVisible();
    await expect.element(screen.getByText("Sign in again to see limits.")).toBeVisible();
    await expect
      .element(screen.getByText("This model doesn't report usage. Chats still work as usual."))
      .not.toBeInTheDocument();
  });

  it("renders nothing without a summary or without a chat", async () => {
    using _state = scoped(null);
    await using screen = await renderCard();
    await expect.element(screen.getByText("Usage", { exact: true })).not.toBeInTheDocument();
    expect(screen.container.childElementCount).toBe(0);

    state.summary = limit();
    await screen.rerender(<BotUsageCard bot={NO_CHAT} />);
    await expect.element(screen.getByText("42% used")).not.toBeInTheDocument();
    expect(screen.container.childElementCount).toBe(0);
  });

  it("links to the usage page", async () => {
    using _state = scoped(limit());
    await using screen = await renderCard();

    await expect.element(screen.getByText("Usage", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "All usage" }))
      .toHaveAttribute("href", "/usage");
  });

  it.each([
    { name: "limit-42", summary: limit() },
    { name: "limit-92-error", summary: limit({ usedPercent: 92, tone: "error" }) },
    { name: "limit-3", summary: limit({ usedPercent: 3 }) },
    { name: "needs-access", summary: { kind: "needs-access" } },
    { name: "no-usage", summary: { kind: "unavailable", notice: null } },
  ] as const)("fits a 320 px column: $name", async ({ name, summary }) => {
    using _timers = fakeTimers({ now: NOW });
    using _state = scoped(summary);
    await page.viewport(320, 220);
    await using screen = await renderCard();

    const card = screen.getByRole("region", { name: "Usage" }).element();
    await expect.element(page.elementLocator(card)).toBeVisible();
    expect(card.className).toContain(BOTS_THEME.card);
    // The title is a muted label above the card, with All usage beside it.
    const label = screen.getByRole("heading", { name: "Usage" }).element();
    expect(card.contains(label)).toBe(false);
    expect(label.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      card.getBoundingClientRect().top,
    );
    expect(card.contains(screen.getByRole("link", { name: "All usage" }).element())).toBe(false);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    await screenshotBothThemes(name);
  });

  it.each([
    { width: 390, usedPercent: 0 },
    { width: 390, usedPercent: 3 },
    { width: 1280, usedPercent: 3 },
  ])(
    "shows the unfilled track against its card at $usedPercent% in both themes at $width px",
    async ({ width, usedPercent }) => {
      using _state = scoped(limit({ usedPercent, resetsAt: null }));
      await page.viewport(width, 220);
      await using screen = await renderCard();
      const meter = screen.getByRole("meter", { name: "Usage" });
      await expect.element(meter).toHaveAttribute("aria-valuenow", String(usedPercent));
      const card = meter.element().closest("section")!;
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"]) {
          root.classList.toggle("dark", theme === "dark");
          await Promise.all(document.getAnimations().map((animation) => animation.finished));
          expect(contrast(surface(meter.element()), surface(card)), theme).toBeGreaterThan(1.2);
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
      if (width === 390 && usedPercent === 3) {
        await screenshotBothThemes("usage-track-3", "../../../../../.t3/screenshots/bot-eoui");
      }
    },
  );
});
