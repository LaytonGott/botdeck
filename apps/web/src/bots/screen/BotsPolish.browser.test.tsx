import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  RuntimeRequestId,
  ScheduledTaskId,
  type ScheduledTask,
  type ScopedThreadRef,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { AsyncResult, Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, type Locator } from "vite-plus/test/browser";

import "~/index.css";

import { AppSidebarLayout } from "~/components/AppSidebarLayout";
import { Route as BotsRoute } from "~/routes/_chat.bots";
import type { ChatAttachment } from "~/types";
import { fakeTimers, render } from "../../../test/render";
import { BOT_AVATAR_PX } from "../avatar/BotAvatar";
import type { BotAvatarColor, BotAvatarShape } from "../botManifest";
import type { Bot } from "../botRoster";
import { BotChatPane } from "../chat/BotChatPane";
import type { BotChatItem, BotChatMessageItem } from "../chat/botChatItems";
import type { BotPendingQuestion } from "../chat/useBotPendingRequests";
import type { BotUsageSummary } from "../details/botUsageSummary";
import type { BotChatPreview } from "../preview/botChatPreview";
import { makeBot, makeScheduledTask } from "../testing/fixtures";
import { settleThemeForScreenshot } from "./settleThemeForScreenshot";
import { BOTS_THEME } from "./botsTheme";
import { useBotsScreenStore } from "./botsScreenStore";
import { BotsShell } from "./BotsShell";
import { LAST_BOT_STORAGE_KEY } from "./useSelectedBot";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.19";
const NOW = new Date("2026-12-05T10:00:00.000Z");
const YESTERDAY = "2026-12-04T16:20:00.000Z";
const TODAY = "2026-12-05T08:48:00.000Z";
const CLAUDE = ProviderInstanceId.make("claude-work");
const WIDTHS = [1440, 1280, 1024, 768, 390] as const;
const TAB_HEIGHT = 36;
const THEMES = ["light", "dark"] as const;

const fixtures = vi.hoisted(() => ({
  bots: [] as ReadonlyArray<Bot>,
  previews: new Map<string, unknown>(),
  items: new Map<string, ReadonlyArray<unknown>>(),
  questions: new Map<string, ReadonlyArray<unknown>>(),
  tasks: null as unknown,
  providers: null as unknown,
  usage: null as unknown,
}));

vi.mock(import("../useBots"), async (original) => ({
  ...(await original()),
  useBots: () => ({ bots: fixtures.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock(import("../preview/useBotChatPreviews"), () => ({
  useBotChatPreviews: () => fixtures.previews as never,
  botPreviewStore: {
    want: () => {},
    subscribe: () => () => {},
    getSnapshot: () => fixtures.previews,
  } as never,
}));
vi.mock(import("../chat/useBotChatItems"), () => ({
  useBotChatItems: (chatRef: ScopedThreadRef) => ({
    items: (fixtures.items.get(chatRef.threadId) ?? []) as ReadonlyArray<BotChatItem>,
    status: "ready",
    working: false,
    hasEarlier: false,
    loadEarlier: () => {},
  }),
}));
vi.mock(import("../chat/useBotPendingRequests"), () => ({
  useBotPendingRequests: (chatRef: ScopedThreadRef) =>
    ({
      questions: fixtures.questions.get(chatRef.threadId) ?? [],
      approvals: [],
      respondingIds: [],
      error: null,
      answer: async () => true,
      decide: async () => true,
    }) as never,
}));
vi.mock(import("../details/botUsageSummary"), () => ({
  botUsageSummary: (() => fixtures.usage) as never,
}));
// What the Knowledge tab reads from the bot's folder.
vi.mock(import("../details/useBotInstructions"), () => ({
  useBotInstructions: () => ({
    rules: [
      "Keep mornings before 9 free for focus work.",
      "Ask before moving anything that involves other people.",
    ],
    error: null,
  }),
}));
vi.mock(import("../newBot/useBotMemory"), () => ({
  useBotMemory: () => ({
    text: "# Memory\n\n- Spin class is Tuesday and Thursday at 6:00\n- Prefers supplier calls after lunch\n",
    isPending: false,
    error: null,
  }),
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShell: ((ref: ScopedThreadRef | null) =>
    ref === null
      ? null
      : (fixtures.bots.find((bot) => bot.chatRef?.threadId === ref.threadId)?.chat ??
        null)) as never,
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  return {
    ...actual,
    primaryServerKeybindingsAtom: Atom.make(compileResolvedKeybindingsConfig([])),
    serverEnvironment: {
      ...actual.serverEnvironment,
      scheduledTasksLive: (() => fixtures.tasks) as never,
      providersValueAtom: (() => fixtures.providers) as never,
      runScheduledTaskNow: {
        ...actual.serverEnvironment.runScheduledTaskNow,
        permissionAtom: (() => Atom.make(true)) as never,
      },
    },
  };
});
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
  useEnvironmentScope: (() => true) as never,
}));
vi.mock(import("~/components/Sidebar"), () => ({ default: (() => null) as never }));
vi.mock(import("~/components/sidebar/mainAppLocation"), async (original) => ({
  ...(await original()),
  useNavigateToMainApp: () => async () => {},
}));
// Marks a thread visited through a live environment, which this test has none of.
vi.mock(import("~/components/chat/ThreadVisitWatermark"), () => ({
  ThreadVisitWatermark: () => null,
}));

function bot(
  handle: string,
  name: string,
  title: string,
  color: BotAvatarColor,
  shape: BotAvatarShape,
  options: Parameters<typeof makeBot>[0] = {},
): Bot {
  return makeBot({
    handle,
    name,
    title,
    ...options,
    manifest: { avatar: { shape, color } },
    shell: {
      modelSelection: createModelSelection(CLAUDE, "claude-sonnet-5-5"),
      ...options.shell,
    },
  });
}

const JUNIPER = bot("juniper", "Juniper", "Runs your day", "gold", "circle", {
  lastActivityAt: TODAY,
  shell: { hasPendingUserInput: true },
});
const ATLAS = bot("atlas", "Atlas", "Tracks down sources", "violet", "hexagon", {
  lastActivityAt: TODAY,
});
const PIXEL = bot("pixel", "Pixel", "Fixes the website", "navy", "squircle", {
  chat: "working",
  lastActivityAt: TODAY,
});
const MOSS = bot("moss", "Moss", "Keeps the books", "green", "triangle", {
  lastActivityAt: YESTERDAY,
});
const BARTHOLOMEW = bot(
  "bartholomew",
  "Bartholomew the Extraordinarily Thorough Researcher",
  "Reads every source twice before saying anything about it",
  "maroon",
  "circle",
  { lastActivityAt: "2026-12-03T09:00:00.000Z" },
);
const QUILL = bot("quill", "Quill", "Writes the newsletter", "cyan", "bubble", { chat: "none" });
const BOTS = [JUNIPER, ATLAS, PIXEL, MOSS, BARTHOLOMEW, QUILL];

const path = (target: Bot) => `/bots/${target.ref.environmentId}/${target.ref.projectId}`;

function message(
  id: string,
  role: "user" | "bot",
  text: string,
  at: string,
  attachments: ReadonlyArray<ChatAttachment> = [],
): BotChatMessageItem {
  return {
    kind: "message",
    id,
    role,
    source: role === "bot" ? "bot" : "you",
    text,
    at,
    streaming: false,
    attachments,
  };
}

const CAFE_NOTES: ChatAttachment = {
  type: "file",
  id: "file-cafes",
  name: "quiet-cafes.md",
  mimeType: "text/markdown",
  sizeBytes: 1_480,
};

const CAFES = [
  "Four are within a ten minute walk. These three are the calmest:",
  "",
  "| Cafe | Opens | Outlets | Seats |",
  "| --- | --- | --- | ---: |",
  "| Little Fern | 6:30 | Most tables | 18 |",
  "| Kiln & Co | 7:00 | Window bar | 26 |",
  "| Northside Roasters | 8:00 | A few | 40 |",
].join("\n");

const DETAILS: BotChatItem = {
  kind: "details",
  id: "details-research",
  at: TODAY,
  steps: [
    {
      id: "step-1",
      kind: "work",
      label: "Checked opening hours",
      detail: "Cafes within 800 m of the office",
      tone: "tool",
      status: "done",
      changedFiles: [],
    },
    {
      id: "step-2",
      kind: "work",
      label: "Wrote quiet-cafes.md",
      detail: null,
      tone: "tool",
      status: "done",
      changedFiles: ["quiet-cafes.md"],
    },
  ],
  filesChanged: ["quiet-cafes.md"],
  running: false,
  failed: false,
};

const ATLAS_CHAT: ReadonlyArray<BotChatItem> = [
  { kind: "day", id: `day:${YESTERDAY}`, at: YESTERDAY },
  message("a1", "user", "Are train fares to Porto any cheaper in January?", YESTERDAY),
  message(
    "a2",
    "bot",
    "A little. Midweek trains drop about a fifth after the 8th. I will tell you if that changes.",
    YESTERDAY,
  ),
  { kind: "day", id: `day:${TODAY}`, at: TODAY },
  message(
    "a3",
    "user",
    "I need somewhere quiet to work near the office before 8. Wifi has to be decent.",
    TODAY,
  ),
  DETAILS,
  message("a4", "bot", CAFES, TODAY),
  message(
    "a5",
    "bot",
    "Go with **Little Fern**. It opens first, and almost every table has a plug within reach.",
    TODAY,
    [CAFE_NOTES],
  ),
];

const JUNIPER_CHAT: ReadonlyArray<BotChatItem> = [
  { kind: "day", id: `day:${YESTERDAY}`, at: YESTERDAY },
  message("j1", "bot", "Your week, with the busy spots marked.", YESTERDAY),
  message(
    "j2",
    "bot",
    [
      "| Day | Focus | Heads up |",
      "| --- | --- | --- |",
      "| Monday | Quarterly plan | Dentist at 9 |",
      "| Wednesday | Design review | Late flight in |",
      "| Friday | Inbox zero | Rent is due |",
    ].join("\n"),
    YESTERDAY,
  ),
  { kind: "day", id: `day:${TODAY}`, at: TODAY },
  message("j3", "user", "Anything I should move today?", TODAY),
  message(
    "j4",
    "bot",
    "Your spin class and the supplier call both land at 6:00. Everything else fits.",
    TODAY,
  ),
  message("j5", "bot", "Should I push the supplier call to Thursday morning?", TODAY),
];

const JUNIPER_QUESTION: BotPendingQuestion = {
  requestId: RuntimeRequestId.make("question-clash"),
  questionId: "q-clash",
  header: "Schedule",
  question: "Thursday at 10:00 is open for both of you.",
  options: [
    { label: "Move the call", description: "", value: "move" },
    { label: "Skip spin today", description: "", value: "skip" },
  ],
  multiSelect: false,
  allowCustomAnswer: false,
  required: true,
  answerable: true,
};

function routine(target: Bot, id: string, name: string, enabled: boolean): ScheduledTask {
  return makeScheduledTask({
    id: ScheduledTaskId.make(id),
    title: name,
    prompt: `[Routine: ${name}] Do the thing.`,
    projectId: target.ref.projectId,
    threadId: target.chatRef!.threadId,
    enabled,
    schedule: { type: "fixed_time", timeOfDay: "08:00" },
  });
}

function provider(): ServerProvider {
  return {
    instanceId: CLAUDE,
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

function seed(): Disposable {
  fixtures.bots = BOTS;
  fixtures.previews = new Map<string, BotChatPreview>([
    [
      scopedThreadKey(JUNIPER.chatRef!),
      {
        text: "Should I push the supplier call to Thursday morning?",
        role: "assistant",
        at: TODAY,
      },
    ],
    [
      scopedThreadKey(ATLAS.chatRef!),
      { text: "Go with Little Fern. It opens first.", role: "assistant", at: TODAY },
    ],
    [scopedThreadKey(MOSS.chatRef!), { text: "Filed 12 receipts.", role: "assistant", at: null }],
    [
      scopedThreadKey(BARTHOLOMEW.chatRef!),
      {
        text: "Best three sources, ranked by how often they were right last year.",
        role: "assistant",
        at: null,
      },
    ],
  ]);
  fixtures.items = new Map([
    [ATLAS.chatRef!.threadId, ATLAS_CHAT],
    [JUNIPER.chatRef!.threadId, JUNIPER_CHAT],
  ]);
  fixtures.questions = new Map([[JUNIPER.chatRef!.threadId, [JUNIPER_QUESTION]]]);
  fixtures.tasks = Atom.make(
    AsyncResult.success({
      tasks: [
        routine(JUNIPER, "task-plan", "Sunday planning", true),
        routine(JUNIPER, "task-bills", "Bill reminders", false),
        routine(ATLAS, "task-fares", "Fare tracker", true),
      ],
    }),
  );
  fixtures.providers = Atom.make<ReadonlyArray<ServerProvider>>([provider()]);
  fixtures.usage = {
    kind: "limit",
    label: "Weekly",
    windowKind: "weekly",
    usedPercent: 47,
    resetsAt: "2026-12-06T15:30:00.000Z",
    tone: null,
  } satisfies BotUsageSummary;
  const initial = useBotsScreenStore.getInitialState();
  // The bot opened last is remembered per browser; each test starts from none.
  localStorage.removeItem(LAST_BOT_STORAGE_KEY);
  return {
    [Symbol.dispose]: () => {
      localStorage.removeItem(LAST_BOT_STORAGE_KEY);
      useBotsScreenStore.setState(initial, true);
      document.documentElement.classList.remove("dark");
    },
  };
}

async function renderShell(url: string, width: number = 1440, height: number = 800) {
  await page.viewport(width, height);
  const root = createRootRoute({
    component: () => (
      <AppSidebarLayout showSidebar={false}>
        <Outlet />
      </AppSidebarLayout>
    ),
  });
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const botsRoute = createRoute({
    getParentRoute: () => chat,
    path: "bots",
    validateSearch: BotsRoute.options.validateSearch,
    component: BotsShell,
  });
  const botRoute = createRoute({
    getParentRoute: () => botsRoute,
    path: "$environmentId/$projectId",
    component: BotChatPane,
  });
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([botsRoute.addChildren([botRoute])])]),
    history: createMemoryHistory({ initialEntries: [url] }),
    disableGlobalCatchBoundary: true,
  });
  await router.load();
  const screen = await render(<RouterProvider router={router} />, { router: false });
  return Object.assign(screen, { router });
}

async function setTheme(theme: (typeof THEMES)[number]) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  await settleThemeForScreenshot();
}

async function screenshotBothThemes(name: string) {
  for (const theme of THEMES) {
    await setTheme(theme);
    await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
  }
  await setTheme("light");
}

const roster = () => page.getByRole("complementary", { name: "Bots", includeHidden: true });
const chatRegion = () => page.getByRole("region", { name: "Chat", includeHidden: true });
const details = () => page.getByRole("dialog", { name: "Bot details" });

/** Opens the bot page from the chat header; its open state carries across renders. */
async function openDetails(bot: Bot) {
  if (details().query() === null) {
    await chatRegion()
      .getByRole("button", { name: `${bot.manifest.name} details` })
      .click();
  }
  await expect.element(details().getByTestId("bot-row-model")).toBeVisible();
  return details();
}
const rowOf = (target: Bot) =>
  roster().getByRole("button", {
    name: new RegExp(`^${target.manifest.name.replaceAll(/\s/g, "\\s")}(?:,|$)`),
  });

/** The rectangle an element shows, cut by every ancestor up to `stop` that clips overflow. */
function shownBox(element: Element, stop: Element): DOMRect | null {
  const box = element.getBoundingClientRect();
  let { left, right } = box;
  for (let parent = element.parentElement; parent && parent !== stop;) {
    if (getComputedStyle(parent).overflowX !== "visible") {
      const clip = parent.getBoundingClientRect();
      left = Math.max(left, clip.left);
      right = Math.min(right, clip.right);
    }
    parent = parent.parentElement;
  }
  if (box.width === 0 || box.height === 0 || right <= left) return null;
  return DOMRect.fromRect({ x: left, y: box.top, width: right - left, height: box.height });
}

/** Every rendered descendant of each Bots column stays inside that column, and the page never scrolls sideways. */
function expectNothingOverflows(label: string) {
  expect(document.documentElement.scrollWidth, label).toBeLessThanOrEqual(window.innerWidth);
  const columns = [
    ...document.querySelectorAll('aside[aria-label="Bots"], section[aria-label="Chat"]'),
    ...document.querySelectorAll('aside[aria-label="Bot details"], [role="dialog"]'),
  ];
  for (const column of columns) {
    const bounds = column.getBoundingClientRect();
    if (bounds.width === 0) continue;
    for (const element of column.querySelectorAll("*")) {
      const box = shownBox(element, column);
      if (box === null) continue;
      const where = `${label}: ${column.getAttribute("aria-label")} > ${element.tagName.toLowerCase()}.${String(element.getAttribute("class")).slice(0, 80)}`;
      expect(box.left, where).toBeGreaterThanOrEqual(bounds.left - 1);
      expect(box.right, where).toBeLessThanOrEqual(bounds.right + 1);
    }
  }
}

/** The centered column the transcript and the composer share. */
function chatColumns(): ReadonlyArray<HTMLElement> {
  const probe = document.createElement("div");
  probe.className = BOTS_THEME.chatColumn;
  document.body.append(probe);
  const maxWidth = getComputedStyle(probe).maxWidth;
  probe.remove();
  expect(maxWidth).not.toBe("none");
  const surface = chatRegion().element();
  return [...surface.querySelectorAll<HTMLElement>("div")].filter(
    (element) => getComputedStyle(element).maxWidth === maxWidth,
  );
}

function expectInside(inner: DOMRect, outer: DOMRect, label: string) {
  expect(inner.left, label).toBeGreaterThanOrEqual(outer.left - 1);
  expect(inner.right, label).toBeLessThanOrEqual(outer.right + 1);
}

/** sRGB channels of a computed CSS color, whatever color space the browser reports it in. */
function channels(color: string): readonly [number, number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a!];
}

const px = (value: string) => Number.parseFloat(value);

describe("Bots mode polish", () => {
  it("shows the main view with a question card, then the bot page over it", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    await using _screen = await renderShell(path(JUNIPER));
    const question = chatRegion().getByRole("region", { name: "Question from Juniper" });
    await expect.element(question).toBeVisible();

    // Dusk scale: type sizes.
    const paragraph = chatRegion()
      .getByText("Should I push the supplier call to Thursday morning?")
      .element();
    expect(paragraph.tagName).toBe("P");
    const paragraphStyle = getComputedStyle(paragraph);
    expect(paragraphStyle.fontSize).toBe("15px");
    expect(px(paragraphStyle.lineHeight)).toBeGreaterThanOrEqual(22);
    expect(px(paragraphStyle.lineHeight)).toBeLessThanOrEqual(24);
    const name = rowOf(ATLAS).element().querySelector("[data-bot-roster-name]")!;
    expect(getComputedStyle(name).fontSize).toBe("15px");
    expect(Number(getComputedStyle(name).fontWeight)).toBeGreaterThanOrEqual(600);

    // Dusk scale: composer pill.
    const pill = chatRegion().getByRole("textbox").element().parentElement!;
    const pillHeight = pill.getBoundingClientRect().height;
    expect(pillHeight).toBeGreaterThanOrEqual(46);
    expect(pillHeight).toBeLessThanOrEqual(50);

    // The bot page: a big name, rounded cards, and rows tall enough to tap.
    // It is modal, so keep the chat's element before it opens.
    const chatSurfaceElement = question.element().closest("section[aria-label='Chat'] > div")!;
    const botPage = await openDetails(JUNIPER);
    await expect.element(botPage.getByText("Sunday planning")).toBeVisible();
    await screenshotBothThemes("main-question-panel-1440");
    const panelName = botPage.getByRole("heading", { name: "Juniper", level: 2 });
    expect(getComputedStyle(panelName.element()).fontSize).toBe("26px");
    const cards = [botPage.getByRole("region", { name: "Routines" })];
    for (const card of cards) {
      expect(px(getComputedStyle(card.element()).borderTopLeftRadius)).toBeGreaterThanOrEqual(16);
    }
    const routineRows = botPage.getByTestId("bot-routine-row").all();
    expect(routineRows).toHaveLength(2);
    for (const row of routineRows) {
      expect(row.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }

    // Dark surfaces: soft grays, the side columns a step apart from the chat.
    await setTheme("dark");
    const surface = (element: Element) => channels(getComputedStyle(element).backgroundColor);
    const chatSurface = surface(chatSurfaceElement);
    const rosterColumn = surface(roster().element());
    const pageGround = surface(botPage.element().querySelector("[data-slot=bot-details-panel]")!);
    const card = surface(cards[0]!.element());
    for (const [label, color] of Object.entries({
      chatSurface,
      rosterColumn,
      card,
    })) {
      expect(color[3], label).toBe(255);
      for (const channel of color.slice(0, 3)) {
        expect(channel, label).toBeGreaterThanOrEqual(20);
        expect(channel, label).toBeLessThanOrEqual(48);
      }
    }
    expect(rosterColumn.slice(0, 3)).not.toEqual(chatSurface.slice(0, 3));
    // The bot page's ground sits darker than its cards.
    expect(pageGround[3]).toBe(255);
    expect(pageGround[0]).toBeLessThan(card[0]);
  });

  it("keeps roster rows at 64 px with 44 px avatars and the chat column centered", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    await using _screen = await renderShell(path(ATLAS));
    await expect.element(chatRegion().getByText("quiet-cafes.md", { exact: true })).toBeVisible();

    for (const target of BOTS) {
      const row = rowOf(target).element();
      const height = row.getBoundingClientRect().height;
      expect(height, target.manifest.name).toBeGreaterThanOrEqual(62);
      expect(height, target.manifest.name).toBeLessThanOrEqual(66);
      const avatar = row.firstElementChild!.getBoundingClientRect();
      expect(avatar.width, target.manifest.name).toBe(BOT_AVATAR_PX.md);
      expect(avatar.height, target.manifest.name).toBe(44);
    }

    for (const width of WIDTHS) {
      await page.viewport(width, 800);
      await vi.waitFor(() => expect(chatColumns().length).toBeGreaterThanOrEqual(2));
      const surface = chatRegion().element().getBoundingClientRect();
      const header = chatRegion().getByRole("button", { name: "Atlas details" }).element();
      const composer = chatRegion().getByRole("textbox").element().parentElement!;
      for (const column of chatColumns()) {
        const box = column.getBoundingClientRect();
        expect(
          Math.abs(box.left - surface.left - (surface.right - box.right)),
          `${width}`,
        ).toBeLessThanOrEqual(1);
        expectInside(composer.getBoundingClientRect(), box, `composer ${width}`);
        expectInside(header.getBoundingClientRect(), box, `header ${width}`);
      }
    }
  });

  it("sizes tabs, routine rows, usage rows and split messages to the Dusk scale", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    const expectHelper = (element: Element, label: string) => {
      const size = px(getComputedStyle(element).fontSize);
      expect(size, label).toBeGreaterThanOrEqual(13);
      expect(size, label).toBeLessThanOrEqual(14);
    };
    const expectTabs = (panel: Locator, label: string) => {
      for (const tab of ["Settings", "Knowledge"]) {
        // Layout height: the window may still be scaling in under fake timers.
        const box = panel.getByRole("tab", { name: tab, exact: true }).element() as HTMLElement;
        expect(box.offsetHeight, `${label} ${tab}`).toBe(TAB_HEIGHT);
      }
    };
    {
      await using _screen = await renderShell(path(JUNIPER));
      const panel = await openDetails(JUNIPER);
      const routines = panel.getByRole("region", { name: "Routines" });
      await expect.element(routines.getByText("Sunday planning")).toBeVisible();
      expectTabs(panel, "window");

      for (const title of ["Sunday planning", "Bill reminders"]) {
        const label = routines.getByText(title).element();
        expect(getComputedStyle(label).fontSize, title).toBe("15.5px");
      }

      await panel.getByTestId("bot-row-advanced").click();
      const usage = panel.getByRole("region", { name: "Usage" });
      const percent = usage.getByText("47% used").element();
      expect(percent.parentElement!.offsetHeight).toBeGreaterThanOrEqual(44);
      expectHelper(usage.getByText("Weekly").element(), "interval");
      expectHelper(usage.getByText(/^Resets /).element(), "reset");
    }
    {
      // A phone gets the same page, filling the screen.
      await using _screen = await renderShell(path(JUNIPER), 390);
      await expect.element(chatRegion()).toBeInTheDocument();
      const sheet = await openDetails(JUNIPER);
      await expect.element(sheet.getByRole("region", { name: "Routines" })).toBeVisible();
      expectTabs(sheet, "window 390");
      expect(sheet.element().getBoundingClientRect().width).toBe(390);
    }
    {
      fixtures.usage = { kind: "needs-access" } satisfies BotUsageSummary;
      await using _screen = await renderShell(path(JUNIPER));
      const panel = await openDetails(JUNIPER);
      await panel.getByTestId("bot-row-advanced").click();
      const access = panel.getByText("Allow access to see usage");
      await expect.element(access).toBeVisible();
      expectHelper(access.element(), "access");
      const row = access.element().parentElement!;
      expect(row.offsetHeight).toBeGreaterThanOrEqual(44);
    }
    {
      await using _screen = await renderShell(path(ATLAS));
      await expect.element(chatRegion().getByText("quiet-cafes.md", { exact: true })).toBeVisible();
      const split = [...chatRegion().element().querySelectorAll("[data-bot-message='bot']")].filter(
        (message) => message.childElementCount > 1,
      );
      expect(split.length).toBeGreaterThanOrEqual(2);
      for (const message of split) {
        expect(getComputedStyle(message).rowGap).toBe("8px");
        const rows = [...message.children].map((row) => row.getBoundingClientRect());
        for (let index = 1; index < rows.length; index++) {
          expect(rows[index]!.top - rows[index - 1]!.bottom).toBeCloseTo(8, 0);
        }
      }
    }
  });

  it.each([
    ...[JUNIPER, ATLAS, BARTHOLOMEW, QUILL].map((bot) => ({
      name: bot.manifest.handle,
      url: path(bot),
    })),
    { name: "roster", url: "/bots" },
  ])("keeps $name inside its columns at every width and theme", async ({ name, url }) => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    await using _screen = await renderShell(url);
    await expect.element(url === "/bots" ? roster() : chatRegion()).toBeInTheDocument();
    for (const width of WIDTHS) {
      await page.viewport(width, 800);
      for (const theme of THEMES) {
        await setTheme(theme);
        expectNothingOverflows(`${name} ${width} ${theme}`);
      }
    }
  });

  // The review set is split so no one test nears the timeout while other bots folders run alongside.
  it("captures the review set: roster and empty chat at 1440", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    {
      await using _screen = await renderShell("/bots");
      await expect.element(rowOf(QUILL)).toBeVisible();
      await screenshotBothThemes("roster-none-selected-1440");
    }
    {
      await using _screen = await renderShell(path(QUILL));
      await expect.element(chatRegion().getByText("No chat yet")).toBeVisible();
      await screenshotBothThemes("no-chat-yet-1440");
    }
  });

  it("captures the review set: chat, Settings tab and closed panel at 1440", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    await using _screen = await renderShell(path(ATLAS));
    await expect.element(chatRegion().getByText("quiet-cafes.md", { exact: true })).toBeVisible();
    await screenshotBothThemes("chat-panel-closed-1440");
    const panel = await openDetails(ATLAS);
    await screenshotBothThemes("chat-table-file-panel-1440");
    await panel.getByRole("tab", { name: "Knowledge", exact: true }).click();
    await expect.element(panel.getByTestId("bot-row-memory")).toBeVisible();
    await screenshotBothThemes("knowledge-tab-1440");
    await panel.getByRole("tab", { name: "Settings", exact: true }).click();
    await panel.getByRole("button", { name: "Close details" }).click();
    await expect.element(details()).not.toBeInTheDocument();
  });

  it("shows Model then Routines on Settings, and Instructions then Memory on Knowledge, at 1277 x 736", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    await using _screen = await renderShell(path(JUNIPER), 1277, 736);
    const panel = await openDetails(JUNIPER);
    const model = panel.getByRole("region", { name: "Model" });
    const routines = panel.getByRole("region", { name: "Routines" });
    await expect.element(routines.getByText("Sunday planning")).toBeVisible();
    await expect.element(model.getByTestId("bot-row-model")).toBeVisible();
    const scroll = panel.getByTestId("bot-details-scroll").element();
    expect(scroll.scrollTop).toBe(0);
    expect(model.element().getBoundingClientRect().bottom).toBeLessThan(
      routines.element().getBoundingClientRect().top,
    );
    // Each card's title is a muted label above it, never a bold heading inside.
    const expectLabelAbove = (name: string, card: Locator) => {
      const heading = panel.getByRole("heading", { name, exact: true }).element();
      expect(card.element().contains(heading), name).toBe(false);
      expect(heading.getBoundingClientRect().bottom, name).toBeLessThanOrEqual(
        card.element().getBoundingClientRect().top,
      );
      expect(Number(getComputedStyle(heading).fontWeight), name).toBeLessThan(500);
    };
    expectLabelAbove("Routines", routines);
    // Usage is set aside under Advanced.
    expect(panel.getByRole("region", { name: "Usage" }).query()).toBeNull();
    await expect.element(panel.getByTestId("bot-row-advanced")).toBeInTheDocument();
    expect(panel.element().querySelector("[data-chat-provider-model-picker]")).toBeNull();
    await screenshotBothThemes("bot-6a1s-settings-1277");

    await panel.getByRole("tab", { name: "Knowledge", exact: true }).click();
    expectLabelAbove("Skills", panel.getByTestId("bot-skills-card"));
    const instructions = panel.getByTestId("bot-row-instructions");
    const memory = panel.getByTestId("bot-row-memory");
    await expect.element(memory).toBeVisible();
    expect(instructions.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      memory.element().getBoundingClientRect().top,
    );
    await screenshotBothThemes("bot-6a1s-knowledge-1277");
  });

  it("captures the review set: a question at 1280, 1024 and 768", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    for (const width of [1280, 1024, 768] as const) {
      await using _screen = await renderShell(path(JUNIPER), width);
      await expect
        .element(chatRegion().getByRole("region", { name: "Question from Juniper" }))
        .toBeVisible();
      await screenshotBothThemes(`main-question-${width}`);
    }
  });

  it("captures the review set: roster and chat at 390", async () => {
    using _seed = seed();
    using _timers = fakeTimers({ now: NOW });
    {
      await using _screen = await renderShell("/bots", 390);
      await expect.element(rowOf(BARTHOLOMEW)).toBeVisible();
      await screenshotBothThemes("roster-390");
    }
    {
      await using _screen = await renderShell(path(ATLAS), 390);
      await expect.element(chatRegion().getByText("quiet-cafes.md", { exact: true })).toBeVisible();
      await screenshotBothThemes("chat-390");
    }
  });
});
