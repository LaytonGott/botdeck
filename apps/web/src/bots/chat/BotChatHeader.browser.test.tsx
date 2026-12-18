import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { cn } from "~/lib/utils";

import { render } from "../../../test/render";
import type { NeedsYouReason } from "../attention/needsYou";
import type { Bot } from "../botRoster";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotChatHeader } from "./BotChatHeader";
import { BotChatTranscript } from "./BotChatTranscript";
import type { BotChatMessageItem } from "./botChatItems";

const messages: BotChatMessageItem[] = [
  [
    "| Plan | Seats | Best fit |",
    "| --- | ---: | --- |",
    "| Starter | 3 | A small pilot |",
    "| Team | 8 | One working group |",
    "| Studio | 12 | Several projects |",
  ].join("\n"),
  "Which one fits a team of five?",
  "The team plan covers everyone and leaves three seats for new members. You can keep the pilot in the same workspace while the rest of the group gets settled. If the next project needs a second team, revisit the Studio plan then.",
  ...Array.from(
    { length: 16 },
    (_, index) => `Review item ${index + 1} from the planning session.`,
  ),
].map((text, i) => ({
  id: String(i),
  kind: "message",
  role: i === 1 ? "user" : "bot",
  source: i === 1 ? "you" : "bot",
  text,
  at: "2026-12-04T09:30:00Z",
  streaming: false,
  attachments: [],
}));
vi.mock(import("./useBotChatItems"), () => ({
  useBotChatItems: () => ({
    items: messages,
    status: "ready",
    working: false,
    hasEarlier: false,
    loadEarlier: vi.fn(),
  }),
}));

const attention = vi.hoisted(() => ({ reason: null as NeedsYouReason | null }));
vi.mock("../attention/useBotNeedsYou", () => ({
  useBotNeedsYou: () => ({ reason: attention.reason }),
}));

const screenshots = "../../../../../.t3/screenshots/bot-b8c.11";

function ChatBackdrop({
  bot,
  scrollable,
  electron,
}: {
  bot: Bot;
  scrollable: boolean;
  electron: boolean;
}) {
  return (
    <div className={BOTS_THEME.chatSurface} data-testid="chat">
      <div className="absolute inset-x-0 top-0 z-10">
        <BotChatHeader bot={bot} reserveNativeControls electron={electron} />
      </div>
      {scrollable ? (
        <BotChatTranscript bot={bot} chatRef={bot.chatRef!} />
      ) : (
        <div
          className={cn(
            BOTS_THEME.chatColumn,
            "flex flex-col gap-2 pt-(--workspace-topbar-height)",
          )}
        >
          <p className={cn(BOTS_THEME.bubble, BOTS_THEME.bubbleBot)}>
            Here is what I found across the three plans you sent over this morning.
          </p>
          <p
            className={cn(BOTS_THEME.bubble, BOTS_THEME.bubbleUser, botAccent(bot.manifest).bubble)}
          >
            Which one fits a team of five?
          </p>
          <p className={cn(BOTS_THEME.bubble, BOTS_THEME.bubbleBot)}>
            The middle plan. It covers everyone and stays under the budget.
          </p>
        </div>
      )}
    </div>
  );
}

async function renderHeader(
  bot: Bot,
  width: number,
  reason: NeedsYouReason | null = null,
  scrollable = false,
  electron = false,
) {
  attention.reason = reason;
  useBotsScreenStore.setState({ detailsOpen: null });
  await page.viewport(width, width === 390 ? 844 : 720);
  const root = createRootRoute({
    component: () => (
      <div className="flex h-screen">
        <ChatBackdrop bot={bot} scrollable={scrollable} electron={electron} />
      </div>
    ),
  });
  const bots = createRoute({ getParentRoute: () => root, path: "bots" });
  const selected = createRoute({ getParentRoute: () => bots, path: "$environmentId/$projectId" });
  const router = createRouter({
    routeTree: root.addChildren([bots.addChildren([selected])]),
    history: createMemoryHistory({
      initialEntries: [`/bots/${bot.ref.environmentId}/${bot.ref.projectId}`],
    }),
    disableGlobalCatchBoundary: true,
  });
  await router.load();
  const screen = await render(<RouterProvider router={router} />, { router: false });
  return { screen, router };
}

async function renderHeaderScreen(bot: Bot, width: number, reason: NeedsYouReason | null = null) {
  return (await renderHeader(bot, width, reason)).screen;
}

async function capture(state: string, width: number) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      expect(root.scrollWidth).toBe(width);
      await page.screenshot({ path: `${screenshots}/${state}-${width}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe.each([1280, 390])("at %i px", (width) => {
  it("shows the avatar and name, and no status while idle", async () => {
    const bot = makeBot({ name: "Scout" });
    await using screen = await renderHeaderScreen(bot, width);
    const pill = screen.getByRole("button", { name: "Scout details" });
    await expect.element(pill).toBeVisible();
    expect(pill.element().textContent).toBe("Scout");
    await expect.element(pill).not.toHaveAttribute("aria-describedby");
    await expect.element(pill).toHaveAccessibleDescription("");
    await expect.element(pill.getByRole("img", { name: "Scout" })).toBeVisible();
    await expect.element(screen.getByRole("heading", { name: "Scout" })).toBeInTheDocument();
    await capture("idle", width);
  });

  it("reads Working… while the bot works", async () => {
    const bot = makeBot({ name: "Scout", chat: "working" });
    expect(bot.working).toBe(true);
    await using screen = await renderHeaderScreen(bot, width);
    const pill = screen.getByRole("button", { name: "Scout details" });
    await expect.element(pill).toHaveTextContent("Scout·Working…");
    await expect.element(pill).toHaveAccessibleDescription("Working…");
    await capture("working", width);
  });

  it("reads Your turn in the bot's accent when it waits on the user", async () => {
    const bot = makeBot({ name: "Scout", chat: "working" });
    await using screen = await renderHeaderScreen(bot, width, "approval");
    const status = screen.getByText("Your turn", { exact: true });
    await expect.element(status).toBeVisible();
    await expect.element(status).toHaveClass(botAccent(bot.manifest).text);
    await expect.element(screen.getByText("Working…")).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Scout details" }))
      .toHaveAccessibleDescription("Your turn");
    await capture("your-turn", width);
  });

  it("opens and closes details from the bot name without a duplicate toggle", async () => {
    await using screen = await renderHeaderScreen(makeBot({ name: "Scout" }), width);
    const pill = screen.getByRole("button", { name: "Scout details" });
    const header = screen.getByRole("banner").element();
    expect([...header.querySelectorAll("button")]).toEqual([pill.element()]);
    await expect.element(pill).toHaveAttribute("aria-expanded", "false");
    for (const open of [true, false]) {
      await pill.click();
      expect(useBotsScreenStore.getState().detailsOpen).toBe(open);
      await expect.element(pill).toHaveAttribute("aria-expanded", String(open));
    }
  });

  it("truncates a 60-character name without scrolling sideways", async () => {
    const name = "Quarterly planning and budget review helper for finance team";
    expect(name).toHaveLength(60);
    await using screen = await renderHeaderScreen(makeBot({ name }), width);
    const pill = screen.getByRole("button", { name: `${name} details` });
    await expect.element(pill).toBeVisible();
    const label = [...pill.element().querySelectorAll("span")].find(
      (span) => span.textContent === name,
    )!;
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(220);
    expect(pill.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
    expect(document.documentElement.scrollWidth).toBe(width);
    await capture("long-name", width);
  });
});

it("shows the All bots back button at 390 px and it clears the selection", async () => {
  const rendered = await renderHeader(makeBot({ name: "Scout" }), 390);
  await using screen = rendered.screen;
  const back = screen.getByRole("link", { name: "All bots" });
  await expect.element(back).toBeVisible();
  await back.click();
  await vi.waitFor(() => expect(rendered.router.state.location.pathname).toBe("/bots"));
});

it("hides the back button at 1280 px", async () => {
  await using screen = await renderHeaderScreen(makeBot({ name: "Scout" }), 1280);
  await expect
    .element(screen.getByRole("link", { name: "All bots", includeHidden: true }))
    .not.toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Scout details" })).toBeVisible();
});

describe.each([390, 768, 1440])("scrolling beneath the header at %i px", (width) => {
  it.each(["light", "dark"])("keeps controls readable and interactive in %s", async (theme) => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      root.classList.toggle("dark", theme === "dark");
      const { screen: rendered, router } = await renderHeader(
        makeBot({ name: "Scout" }),
        width,
        null,
        true,
      );
      await using screen = rendered;
      const header = screen.getByRole("banner").element();
      const scroller = screen.container.querySelector<HTMLElement>(".overflow-y-auto")!;
      const table = screen.getByRole("table").element();
      const bubble = screen.container.querySelector('[data-item-id="2"]')!;
      const bottom = header.getBoundingClientRect().bottom;
      scroller.scrollTop = 0;
      const firstRow = screen.container.querySelector('[data-item-id="0"]')!;
      expect(firstRow.getBoundingClientRect().top).toBeGreaterThan(bottom);
      expect(getComputedStyle(header).backgroundColor).toBe(
        getComputedStyle(screen.getByTestId("chat").element()).backgroundColor,
      );
      const pill = screen.getByRole("button", { name: "Scout details" });
      const pillBox = pill.element().getBoundingClientRect();
      expect(header.querySelector('[data-slot="window-drag-handle"]')).toBeNull();
      for (const row of [table, bubble]) {
        scroller.scrollTop += row.getBoundingClientRect().top - bottom / 2;
        expect(row.getBoundingClientRect().top).toBeLessThan(bottom);
        expect(row.getBoundingClientRect().bottom).toBeGreaterThan(bottom);
        expect(scroller.contains(document.elementFromPoint(width / 4, bottom / 2))).toBe(true);
        expect(
          scroller.contains(document.elementFromPoint((pillBox.right + width) / 2, bottom / 2)),
        ).toBe(true);
        await page.screenshot({
          path: `../../../../../.t3/screenshots/bot-v238/${width}-${theme}-${row === table ? "table" : "bubble"}.png`,
        });
      }
      await pill.click();
      await expect.element(pill).toHaveAttribute("aria-expanded", "true");
      const back = screen.getByRole("link", { name: "All bots", includeHidden: true });
      if (width < 768) {
        await back.click();
        await vi.waitFor(() => expect(router.state.location.pathname).toBe("/bots"));
      } else {
        await expect.element(back).not.toBeVisible();
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });
});

describe.each([390, 768, 1440])("in Electron at %i px", (width) => {
  it("fades the canvas out below the header band without catching clicks", async () => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      const { screen: rendered } = await renderHeader(
        makeBot({ name: "Scout" }),
        width,
        null,
        true,
      );
      await using screen = rendered;
      const header = screen.getByRole("banner").element();
      const headerBox = header.getBoundingClientRect();
      for (const theme of ["light", "dark"]) {
        root.classList.toggle("dark", theme === "dark");
        const fade = getComputedStyle(header, "::after");
        expect(fade.backgroundImage).toContain("linear-gradient");
        expect(fade.backgroundImage).toContain(getComputedStyle(header).backgroundColor);
        expect(fade.pointerEvents).toBe("none");
        expect(Number.parseFloat(fade.top)).toBe(headerBox.height);
        expect(Number.parseFloat(fade.height)).toBeGreaterThan(0);
      }
      const scroller = screen.container.querySelector<HTMLElement>(".overflow-y-auto")!;
      const below = document.elementFromPoint(headerBox.left + 8, headerBox.bottom + 4);
      expect(scroller.contains(below)).toBe(true);
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("confines window dragging to a dedicated target and passes hits between controls to the transcript", async () => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      const { screen: rendered, router } = await renderHeader(
        makeBot({ name: "Scout" }),
        width,
        null,
        true,
        true,
      );
      await using screen = rendered;
      const header = screen.getByRole("banner").element();
      const scroller = screen.container.querySelector<HTMLElement>(".overflow-y-auto")!;
      const handle = header.querySelector<HTMLElement>('[data-slot="window-drag-handle"]');
      expect(handle).not.toBeNull();
      expect(header.classList.contains("drag-region")).toBe(false);
      expect(getComputedStyle(header).pointerEvents).toBe("none");
      expect(handle!.classList.contains("drag-region")).toBe(true);
      expect(getComputedStyle(handle!).pointerEvents).toBe("auto");

      const headerBox = header.getBoundingClientRect();
      const midY = (headerBox.top + headerBox.bottom) / 2;
      const handleBox = handle!.getBoundingClientRect();
      const pill = screen.getByRole("button", { name: "Scout details" });
      const pillBox = pill.element().getBoundingClientRect();
      expect(handleBox.width).toBeGreaterThanOrEqual(24);
      expect(handleBox.right).toBeLessThan(pillBox.left);
      expect(
        handle!.contains(
          document.elementFromPoint(
            (handleBox.left + handleBox.right) / 2,
            (handleBox.top + handleBox.bottom) / 2,
          ),
        ),
      ).toBe(true);

      const table = screen.getByRole("table").element();
      scroller.scrollTop += table.getBoundingClientRect().top - headerBox.bottom / 2;
      expect(table.getBoundingClientRect().top).toBeLessThan(headerBox.bottom);
      expect(table.getBoundingClientRect().bottom).toBeGreaterThan(headerBox.bottom);

      const leftBlankX = (handleBox.right + pillBox.left) / 2;
      const rightBlankX = (pillBox.right + width) / 2;
      expect(scroller.contains(document.elementFromPoint(leftBlankX, midY))).toBe(true);
      expect(scroller.contains(document.elementFromPoint(rightBlankX, midY))).toBe(true);

      if (width === 390 || width === 1440) {
        for (const theme of ["light", "dark"]) {
          root.classList.toggle("dark", theme === "dark");
          await page.screenshot({
            path: `../../../../../.t3/screenshots/bot-v238/${width}-${theme}-electron.png`,
          });
        }
      }

      await pill.click();
      await expect.element(pill).toHaveAttribute("aria-expanded", "true");
      const back = screen.getByRole("link", { name: "All bots", includeHidden: true });
      if (width < 768) {
        await back.click();
        await vi.waitFor(() => expect(router.state.location.pathname).toBe("/bots"));
      } else {
        await expect.element(back).not.toBeVisible();
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });
});
