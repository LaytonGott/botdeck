import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { minuteTick } from "@t3tools/client-runtime/clock";
import {
  EnvironmentId,
  ProviderInstanceId,
  RuntimeRequestId,
  type ModelSelection,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { AppSidebarLayout } from "~/components/AppSidebarLayout";
import { Route as BotsRoute } from "~/routes/_chat.bots";
import { render, type Screen } from "../../../test/render";
import { BotAvatar, BOT_AVATAR_PX } from "../avatar/BotAvatar";
import { sortBots, type Bot } from "../botRoster";
import { BotDetailsBody } from "../details/BotDetailsPanel";
import { BotUsageCard } from "../details/BotUsageCard";
import { botUsageSummary } from "../details/botUsageSummary";
import { NewBotButton } from "../newBot/NewBotButton";
import { RoutinesCard } from "../routines/RoutinesCard";
import { rosterRowModel } from "../roster/rosterRowModel";
import { BotMessageBubble } from "../chat/BotMessageBubble";
import { BotWorkDetails } from "../chat/BotWorkDetails";
import {
  BOT_COMPOSER_MAX_IMAGES,
  buildBotMessageInput,
  readImageAttachment,
} from "../chat/botComposerSend";
import { toBotChatItems, type BotChatItem } from "../chat/botChatItems";
import { useBotPendingRequests, type BotPendingQuestion } from "../chat/useBotPendingRequests";
import * as roomState from "../rooms/useRooms";
import { storedRoomKey } from "../rooms/roomStore";
import { makeBot } from "../testing/fixtures";
import { BotChatPane } from "../chat/BotChatPane";
import { OWNER_NAME_KEY } from "../newBot/ownerName";
import { MAIN_BOT_CREATED_STORAGE_KEY } from "../empty/useMainBot";
import type { CreateBotDeps, CreateBotOptions, CreateBotResult } from "../newBot/createBot";
import { EMPTY_BOT_FORM_VALUES, type BotFormValues } from "../newBot/botFormValues";
import { useBotsScreenStore } from "./botsScreenStore";
import { settleThemeForScreenshot } from "./settleThemeForScreenshot";
import { BotsShell } from "./BotsShell";
import { useBotDetailsPanel } from "./useBotDetailsPanel";
import { LAST_BOT_STORAGE_KEY } from "./useSelectedBot";

const rosterListeners = vi.hoisted(() => new Set<() => void>());
const roster = vi.hoisted(() => ({
  snapshot: {
    lookup: "pending" as "pending" | "failed" | "missing",
    bots: [] as ReadonlyArray<Bot>,
    isPending: false,
    hasFailedReads: false,
  },
  set(
    next: Partial<{
      lookup: "pending" | "missing" | "failed";
      bots: ReadonlyArray<Bot>;
      isPending: boolean;
      hasFailedReads: boolean;
    }>,
  ) {
    roster.snapshot = { ...roster.snapshot, ...next };
    for (const listener of rosterListeners) listener();
  },
}));
const firstRun = vi.hoisted(() => ({
  environmentId: null as EnvironmentId | null,
  modelSelection: null as ModelSelection | null,
  createBot: null as
    | ((
        deps: CreateBotDeps,
        values: BotFormValues,
        botsFolder: string,
        options?: CreateBotOptions,
      ) => Promise<CreateBotResult>)
    | null,
}));
function useRosterFixture() {
  return useSyncExternalStore(
    (listener) => {
      rosterListeners.add(listener);
      return () => rosterListeners.delete(listener);
    },
    () => roster.snapshot,
  );
}
vi.mock("../useBots", async (original) => ({
  ...(await original<typeof import("../useBots")>()),
  useBots: useRosterFixture,
  useUnresolvedBotStatus: () => useRosterFixture().lookup,
}));
vi.mock(import("~/state/environments"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironments: () =>
      firstRun.environmentId === null
        ? actual.useEnvironments()
        : ({
            isReady: true,
            networkStatus: { online: true },
            environments: [
              {
                environmentId: firstRun.environmentId,
                entry: { target: { _tag: "PrimaryConnectionTarget" } },
                serverConfig: null,
                label: "This Mac",
                connection: { phase: "connected" },
              },
            ],
            presentationById: new Map(),
          } as unknown as ReturnType<typeof actual.useEnvironments>),
    usePrimaryEnvironmentId: () =>
      firstRun.environmentId === null ? actual.usePrimaryEnvironmentId() : firstRun.environmentId,
  };
});
vi.mock(import("~/state/shell"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentShellStatus: (environmentId: EnvironmentId | null) =>
      firstRun.environmentId !== null && environmentId === firstRun.environmentId
        ? "live"
        : actual.useEnvironmentShellStatus(environmentId),
  };
});
vi.mock(import("../empty/useDefaultBotModel"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useDefaultBotModel: (environmentId: EnvironmentId | null) =>
      firstRun.environmentId !== null && environmentId === firstRun.environmentId
        ? firstRun.modelSelection
        : actual.useDefaultBotModel(environmentId),
  };
});
vi.mock(import("../newBot/createBot"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createBot: (
      deps: CreateBotDeps,
      values: BotFormValues,
      botsFolder: string,
      options?: CreateBotOptions,
    ) =>
      firstRun.createBot
        ? firstRun.createBot(deps, values, botsFolder, options)
        : actual.createBot(deps, values, botsFolder, options),
  };
});
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  return {
    ...actual,
    primaryServerKeybindingsAtom: Atom.make(compileResolvedKeybindingsConfig([])),
  };
});
vi.mock(import("~/components/Sidebar"), () => ({ default: (() => null) as never }));
vi.mock(import("../rooms/useRooms"), { spy: true });
// Marks a thread visited through a live environment, which this test has none of.
vi.mock(import("~/components/chat/ThreadVisitWatermark"), () => ({
  ThreadVisitWatermark: () => null,
}));
vi.mock(import("../chat/BotChatSurface"), async (original) => {
  const actual = await original();
  return {
    BotChatSurface: (props: { bot: Bot; chatRef: ScopedThreadRef }) => (
      <div className="contents" data-testid="bot-chat-surface" data-thread={props.chatRef.threadId}>
        <actual.BotChatSurface {...props} />
      </div>
    ),
  };
});
// A filled chat for the layout checks; the other tests keep the real, empty hooks.
const chatFixture = vi.hoisted(() => ({
  items: null as ReadonlyArray<unknown> | null,
  questions: [] as ReadonlyArray<unknown>,
}));
vi.mock(import("../chat/useBotChatItems"), async (original) => {
  const actual = await original();
  return {
    useBotChatItems: ((chatRef: ScopedThreadRef) =>
      chatFixture.items === null
        ? actual.useBotChatItems(chatRef)
        : {
            items: chatFixture.items,
            status: "ready",
            working: false,
            hasEarlier: false,
            loadEarlier: () => {},
          }) as typeof actual.useBotChatItems,
  };
});
vi.mock(import("../chat/useBotPendingRequests"), async (original) => {
  const actual = await original();
  return {
    useBotPendingRequests: ((chatRef: ScopedThreadRef) =>
      chatFixture.items === null
        ? actual.useBotPendingRequests(chatRef)
        : {
            questions: chatFixture.questions,
            approvals: [],
            respondingIds: [],
            error: null,
            answer: async () => true,
            decide: async () => true,
          }) as typeof actual.useBotPendingRequests,
  };
});
vi.mock(import("../newBot/useEditBot"), () => ({
  useEditBot: (ref) => {
    const bot = roster.snapshot.bots.find(
      ({ ref: candidate }) =>
        candidate.environmentId === ref?.environmentId && candidate.projectId === ref.projectId,
    );
    return {
      initialValues: bot
        ? { ...EMPTY_BOT_FORM_VALUES, name: bot.manifest.name, title: bot.manifest.title }
        : null,
      initialAvatar: null,
      isPending: false,
      error: null,
      save: vi.fn(),
    };
  },
}));
vi.mock(import("../newBot/NewBotDialog"), async (original) => {
  const { NewBotDialog } = await original();
  return {
    NewBotDialog: () =>
      firstRun.environmentId ? <NewBotDialog /> : <div data-testid="new-bot-dialog" />,
  };
});
vi.mock(import("../newBot/BotMemoryDialog"), () => ({
  BotMemoryDialog: () => <div data-testid="bot-memory-dialog" />,
}));

const ALPHA = makeBot({
  handle: "alpha",
  name: "Alpha",
  title: "Tracks down sources",
  lastActivityAt: "2026-12-04T12:00:00.000Z",
});
const BETA = makeBot({
  handle: "beta",
  name: "Beta",
  title: "Keeps the books",
  lastActivityAt: "2026-12-05T11:55:00.000Z",
});
const GAMMA = makeBot({ handle: "gamma", name: "Gamma", title: "Writes code", chat: "none" });
const THREE_BOTS = [ALPHA, BETA, GAMMA];
const alphaPath = `/bots/${ALPHA.ref.environmentId}/${ALPHA.ref.projectId}`;
const OPEN_SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.32";
const betaPath = `/bots/${BETA.ref.environmentId}/${BETA.ref.projectId}`;
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.1";
const PANEL_SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.12";
const TODAY = "2026-12-05T08:48:00.000Z";

const roomId = "planning";
const roomKey = storedRoomKey(ALPHA.ref, roomId);

function withPlanningRoom() {
  return vi.spyOn(roomState, "useRooms").mockReturnValue({
    rooms: [
      {
        key: roomKey,
        host: ALPHA.ref,
        hostCwd: ALPHA.project.workspaceRoot,
        room: {
          id: roomId,
          name: "Planning",
          members: [ALPHA, BETA].map(({ manifest: { handle, name } }) => ({ handle, name })),
          messages: [],
          needsYou: false,
          createdAt: TODAY,
          memberThreads: {},
          lastSeen: {},
        },
      },
    ],
    isPending: false,
    createRoom: vi.fn(),
    deleteRoom: vi.fn(),
    updateRoom: vi.fn(),
    refresh: vi.fn(),
  });
}

function message(id: string, role: "user" | "bot", text: string): BotChatItem {
  return {
    kind: "message",
    id,
    role,
    source: role === "bot" ? "bot" : "you",
    text,
    at: TODAY,
    streaming: false,
    attachments:
      id === "m4"
        ? [
            {
              type: "file",
              id: "file-trails",
              name: "saturday-trails-for-the-whole-group.csv",
              mimeType: "text/csv",
              sizeBytes: 2_140,
            },
          ]
        : [],
  };
}

const FILLED_CHAT: ReadonlyArray<BotChatItem> = [
  { kind: "day", id: `day:${TODAY}`, at: TODAY },
  message(
    "m1",
    "user",
    "Plan a Saturday hike for four of us. Under two hours' drive, and the dogs come too.",
  ),
  message("m2", "bot", "Three trails work. Side by side:"),
  message(
    "m3",
    "bot",
    [
      "| Trail | Drive time | Dogs | Rating |",
      "| --- | ---: | --- | --- |",
      "| Fernback | 1 h 10 | Yes | 4.8 (412) |",
      "| Quarry Ridge | 1 h 35 | Leash | 4.4 (1,980) |",
      "| Mill Creek | 55 min | Yes | 4.6 (305) |",
    ].join("\n"),
  ),
  message(
    "m4",
    "bot",
    "Go with **Fernback**. Short drive, shade most of the way, and https://example.com/a-very-long-link-without-any-breaks-in-it-at-all has the trail map.",
  ),
];

const FILLED_QUESTION: BotPendingQuestion = {
  requestId: RuntimeRequestId.make("question-trail"),
  questionId: "q-trail",
  header: "Pick",
  question: "Should I book the Fernback parking pass for Saturday morning?",
  options: [
    { label: "Yes, book it", description: "", value: "yes" },
    { label: "Not yet, check the forecast", description: "", value: "no" },
  ],
  multiSelect: false,
  allowCustomAnswer: false,
  required: true,
  answerable: true,
};

/** Fills Alpha's chat with a table, a file card and a question for the test that disposes it. */
function filledChat(): Disposable {
  chatFixture.items = FILLED_CHAT;
  chatFixture.questions = [FILLED_QUESTION];
  return {
    [Symbol.dispose]: () => {
      chatFixture.items = null;
      chatFixture.questions = [];
    },
  };
}

/** The chat column and everything in it stay inside it, and nothing in it scrolls sideways. */
function expectChatFits(chat: Element, label: string) {
  expect(chat.scrollWidth, label).toBeLessThanOrEqual(chat.clientWidth);
  const bounds = chat.getBoundingClientRect();
  for (const element of chat.querySelectorAll("*")) {
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const where = `${label}: ${element.tagName.toLowerCase()}.${String(element.getAttribute("class")).slice(0, 80)}`;
    expect(box.left, where).toBeGreaterThanOrEqual(bounds.left - 1);
    expect(box.right, where).toBeLessThanOrEqual(bounds.right + 1);
    const { overflowX } = getComputedStyle(element);
    if (overflowX === "auto" || overflowX === "scroll") {
      expect(element.scrollWidth, where).toBeLessThanOrEqual(element.clientWidth);
    }
  }
}

/** Puts the screen store back as it started when the test ends. */
function scopedStore(): Disposable {
  const initial = useBotsScreenStore.getInitialState();
  return { [Symbol.dispose]: () => useBotsScreenStore.setState(initial, true) };
}

async function renderShell(
  url: string,
  { bots = THREE_BOTS, isPending = false, width = 1440, keepLastBot = false } = {},
) {
  const store = scopedStore();
  // Each render starts with no bot remembered unless it stands for a reload of the same browser.
  if (!keepLastBot) localStorage.removeItem(LAST_BOT_STORAGE_KEY);
  roster.set({ lookup: "pending", bots: sortBots(bots), isPending, hasFailedReads: false });
  await page.viewport(width, 800);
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
  const disposeScreen = screen[Symbol.asyncDispose];
  return Object.assign(screen, {
    router,
    async [Symbol.asyncDispose]() {
      try {
        await disposeScreen();
      } finally {
        store[Symbol.dispose]();
      }
    },
  });
}

async function screenshotBothThemes(name: string, directory = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await settleThemeForScreenshot();
      await page.screenshot({ path: `${directory}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("BotsShell layout", () => {
  it("fills the window without T3's sidebar and shows roster and chat at 1440 px", async () => {
    await using screen = await renderShell(alphaPath);
    await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
    await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();

    const roster = screen.getByRole("complementary", { name: "Bots" }).element();
    const chat = screen.getByRole("region", { name: "Chat" }).element();
    const [rosterBox, chatBox] = [roster, chat].map((el) => el.getBoundingClientRect());
    expect(rosterBox!.left).toBe(0);
    expect(rosterBox!.right).toBeLessThanOrEqual(chatBox!.left);
    expect(chatBox!.right).toBe(1440);
    expect(rosterBox!.height).toBe(800);
    expect(document.documentElement.scrollWidth).toBe(1440);
  });

  it.each([1440, 900])("opens the bot page as a centered window at %i px", async (width) => {
    await using screen = await renderShell(alphaPath, { width });
    await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Alpha details" }).click();
    const sheet = page.getByRole("dialog", { name: "Bot details" });
    await expect.element(sheet).toBeVisible();
    await vi.waitFor(() => {
      const box = sheet.element().getBoundingClientRect();
      expect(box.width).toBe(720);
      expect(box.left + box.right).toBe(width);
    });
    await screenshotBothThemes(`window-${width}`, PANEL_SCREENSHOTS);

    await sheet.getByRole("button", { name: "Close details" }).click();
    await expect.element(sheet).not.toBeInTheDocument();
    expect(useBotsScreenStore.getState().detailsOpen).toBe(false);
  });

  it("shows one pane at a time at 390 px", async () => {
    {
      await using screen = await renderShell("/bots", { width: 390 });
      await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
      await expect
        .element(screen.getByRole("region", { name: "Chat", includeHidden: true }))
        .not.toBeVisible();
      expect(document.documentElement.scrollWidth).toBe(390);
      expect(screen.router.state.location.pathname).toBe("/bots");
      await screenshotBothThemes("open-390", OPEN_SCREENSHOTS);
    }
    await using screen = await renderShell(alphaPath, { width: 390 });
    await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    await expect
      .element(screen.getByRole("complementary", { name: "Bots", includeHidden: true }))
      .not.toBeVisible();
    await expect
      .element(screen.getByRole("complementary", { name: "Bot details" }))
      .not.toBeInTheDocument();
    expect(document.documentElement.scrollWidth).toBe(390);
    const chatHeader = screen.getByTestId("bot-chat-surface").element().querySelector("header")!;
    expect(getComputedStyle(chatHeader).paddingLeft).toBe("12px");
    await screenshotBothThemes("bot-390");

    await screen.getByRole("button", { name: "Alpha details" }).click();
    const sheet = page.getByRole("dialog", { name: "Bot details" });
    await vi.waitFor(() => expect(sheet.element().getBoundingClientRect().right).toBe(390));
    await screenshotBothThemes("bot-panel-390");
    await sheet.getByRole("button", { name: "Close details" }).click();
    await expect.element(sheet).not.toBeInTheDocument();

    await screen.getByRole("link", { name: "All bots" }).click();
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe("/bots"));
    await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
    await screenshotBothThemes("roster-390");
  });

  it("keeps the headers on the plain gutter whatever the stored sidebar state", async () => {
    await using screen = await renderShell(alphaPath, { width: 1280 });
    await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    const headers = [
      screen.getByRole("complementary", { name: "Bots" }).element().querySelector("header")!,
      screen.getByTestId("bot-chat-surface").element().querySelector("header")!,
    ];
    const wrapper = document.querySelector('[data-slot="sidebar-wrapper"]')!;
    const gutter = getComputedStyle(wrapper).getPropertyValue("--workspace-gutter");
    expect(gutter.trim()).toBe("1.25rem");
    for (const state of ["collapsed", "expanded"]) {
      wrapper.setAttribute("data-sidebar-state", state);
      for (const header of headers) {
        expect(getComputedStyle(header).paddingLeft, state).toBe("20px");
      }
    }
  });

  it("shows the empty state and New Bot action once the empty list has loaded", async () => {
    await using screen = await renderShell("/bots", { bots: [] });
    const chat = screen.getByRole("region", { name: "Chat" });
    await expect.element(chat.getByText("No bots yet")).toBeVisible();
    await expect.element(chat.getByRole("button", { name: "New Bot" })).toBeVisible();
    await expect.element(screen.getByText("Select a bot")).not.toBeInTheDocument();
    await screenshotBothThemes("empty-1440");
  });

  it("replaces the unselected landing with the most recently active bot on desktop", async () => {
    await using screen = await renderShell("/bots", { width: 1280 });
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(betaPath));
    expect(screen.router.history.length).toBe(1);
    await expect
      .element(screen.getByTestId("bot-chat-surface"))
      .toHaveAttribute("data-thread", BETA.chatRef!.threadId);
    await expect
      .element(screen.getByRole("button", { name: /^Beta(?:,|$)/ }))
      .toHaveAttribute("aria-current", "page");
    await expect.element(screen.getByText("Select a bot")).not.toBeInTheDocument();
    expect(document.documentElement.scrollWidth).toBe(1280);
    await screenshotBothThemes("open-1280", OPEN_SCREENSHOTS);
  });

  it("keeps the selected room open on a stale bot URL", async () => {
    using _room = withPlanningRoom();
    const url = `/bots/environment-one/project-missing?room=${roomKey}`;
    await using screen = await renderShell(url);
    await expect
      .element(
        screen.getByRole("region", { name: "Chat" }).getByRole("heading", { name: "Planning" }),
      )
      .toBeVisible();
    expect(decodeURIComponent(screen.router.state.location.href)).toBe(url);
  });

  it("says in the roster at 390 px whether bots are loading or there are none", async () => {
    {
      await using screen = await renderShell("/bots", { bots: [], isPending: true, width: 390 });
      const roster = screen.getByRole("complementary", { name: "Bots" });
      await expect.element(roster).toBeVisible();
      await expect.element(roster.getByRole("status")).toHaveTextContent("Loading bots…");
    }
    await using screen = await renderShell("/bots", { bots: [], width: 390 });
    const roster = screen.getByRole("complementary", { name: "Bots" });
    const status = roster.getByRole("status");
    await expect.element(status).toBeVisible();
    await expect.element(status.getByText("No bots yet.")).toBeVisible();
    await expect.element(status.getByText("Use + to create one.")).toBeVisible();
    expect(roster.getByText("No bots yet.").elements()).toHaveLength(1);
    await screenshotBothThemes("empty-390");
  });

  it("creates Main on a fresh environment with no bots, selects it and opens its chat", async () => {
    const MAIN_SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.36";
    const envId = EnvironmentId.make("env-fresh");
    const model = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
    const main = makeBot({
      environmentId: envId,
      handle: "main",
      name: "Main",
      title: "Your main bot",
      lastActivityAt: TODAY,
    });
    const introChat: ReadonlyArray<BotChatItem> = [
      { kind: "day", id: `day:${TODAY}`, at: TODAY },
      message(
        "m-intro",
        "bot",
        "Hi! I'm Main, your everyday helper. Ask me anything, give me tasks on your computer, or tell me when a job needs a bot of its own.",
      ),
    ];
    localStorage.removeItem(MAIN_BOT_CREATED_STORAGE_KEY);
    localStorage.removeItem(OWNER_NAME_KEY);
    using _owner = { [Symbol.dispose]: () => localStorage.removeItem(OWNER_NAME_KEY) };
    firstRun.environmentId = envId;
    firstRun.modelSelection = model;
    const createSpy = vi.fn(
      async (
        _deps: CreateBotDeps,
        values: BotFormValues,
        _botsFolder: string,
        _options?: CreateBotOptions,
      ): Promise<CreateBotResult> => {
        roster.set({ bots: [main] });
        return {
          ok: true,
          ref: main.ref,
          chatRef: main.chatRef!,
          handle: values.name.toLowerCase(),
        };
      },
    );
    firstRun.createBot = createSpy;
    chatFixture.items = introChat;
    chatFixture.questions = [];
    try {
      await using screen = await renderShell("/bots", { bots: [], width: 1280 });

      const skip = page.getByRole("button", { name: "Skip" });
      await expect.element(skip).toBeVisible();
      expect(createSpy).not.toHaveBeenCalled();
      await screenshotBothThemes("first-run", "../../../../../.t3/screenshots/bot-y96r");
      await skip.click();
      await vi.waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
      expect(createSpy.mock.calls[0]![1]).toMatchObject({
        name: "Main",
        title: "Your main bot",
        description:
          "Your everyday helper. Answers questions, does tasks on your computer, and sets up a new bot when a job needs its own.",
        modelSelection: model,
        environmentId: envId,
      });
      await vi.waitFor(() =>
        expect(screen.router.state.location.pathname).toBe(`/bots/${envId}/${main.ref.projectId}`),
      );
      await expect
        .element(screen.getByRole("button", { name: /^Main(?:,|$)/ }))
        .toHaveAttribute("aria-current", "page");
      await expect
        .element(screen.getByTestId("bot-chat-surface"))
        .toHaveAttribute("data-thread", main.chatRef!.threadId);
      await screenshotBothThemes("first-run-main-1280", MAIN_SCREENSHOTS);
    } finally {
      firstRun.environmentId = null;
      firstRun.modelSelection = null;
      firstRun.createBot = null;
      chatFixture.items = null;
      chatFixture.questions = [];
      localStorage.removeItem(MAIN_BOT_CREATED_STORAGE_KEY);
    }
  });

  it("shows the single empty roster message and error with Try again when first-run Main fails", async () => {
    const MAIN_SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.36";
    const envId = EnvironmentId.make("env-fresh-fail");
    const model = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
    localStorage.removeItem(MAIN_BOT_CREATED_STORAGE_KEY);
    localStorage.setItem(OWNER_NAME_KEY, JSON.stringify(""));
    using _owner = { [Symbol.dispose]: () => localStorage.removeItem(OWNER_NAME_KEY) };
    firstRun.environmentId = envId;
    firstRun.modelSelection = null;
    try {
      {
        await using screen = await renderShell("/bots", { bots: [], width: 1280 });
        const rosterAside = screen.getByRole("complementary", { name: "Bots" });
        const status = rosterAside.getByRole("status");
        expect(rosterAside.getByText("No bots yet.").elements()).toHaveLength(1);
        await expect.element(status.getByText("No bots yet.")).toBeVisible();
        await expect.element(status.getByText("Use + to create one.")).toBeVisible();
        await screenshotBothThemes("empty-roster-no-model-1280", MAIN_SCREENSHOTS);
      }

      firstRun.modelSelection = model;
      firstRun.createBot = vi.fn(async () => ({
        ok: false as const,
        step: "create-project" as const,
        reason: "failed" as const,
        message: "server offline",
        ref: null,
        workspaceRoot: null,
      }));
      await using screen = await renderShell("/bots", { bots: [], width: 1280 });
      const rosterAside = screen.getByRole("complementary", { name: "Bots" });
      await expect.element(rosterAside.getByRole("alert")).toBeVisible();
      await expect.element(rosterAside.getByRole("button", { name: "Try again" })).toBeVisible();
      await screenshotBothThemes("first-run-error-1280", MAIN_SCREENSHOTS);
    } finally {
      firstRun.environmentId = null;
      firstRun.modelSelection = null;
      firstRun.createBot = null;
      localStorage.removeItem(MAIN_BOT_CREATED_STORAGE_KEY);
    }
  });

  it("selects a bot from the roster and screenshots it with the panel open", async () => {
    await using screen = await renderShell("/bots");
    await screen.getByRole("button", { name: /^Alpha(?:,|$)/ }).click();
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(alphaPath));
    await expect
      .element(screen.getByRole("button", { name: /^Alpha(?:,|$)/ }))
      .toHaveAttribute("aria-current", "page");
    await screen.getByRole("button", { name: "Alpha details" }).click();
    await expect.element(page.getByRole("dialog", { name: "Bot details" })).toBeVisible();
    await screenshotBothThemes("bot-panel-1440");
  });

  it.each([1440, 900])("edits an unselected bot in its details panel at %i px", async (width) => {
    await using screen = await renderShell(alphaPath, { width });
    await screen.getByRole("button", { name: "More actions for Beta" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(betaPath));
    const panel = page.getByRole("dialog", { name: "Bot details" });
    await expect.element(panel.getByRole("heading", { name: "Beta" })).toBeVisible();
    await expect.element(panel.getByLabelText("Name")).toHaveValue("Beta");
    await expect.element(panel.getByLabelText("Role")).toHaveValue("Keeps the books");
    await screenshotBothThemes(`edit-${width}`, "../../../../../.t3/screenshots/bot-wa75");
    await panel.getByRole("button", { name: "Back" }).click();
    await expect.element(panel.getByTestId("bot-edit-profile")).toBeVisible();
    await panel.getByRole("button", { name: "Close details" }).click();
    await expect.element(panel).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Beta details" }).click();
    await expect.element(panel.getByTestId("bot-edit-profile")).toBeVisible();
  });

  it("mounts the dialogs at the shell root", async () => {
    await using screen = await renderShell("/bots");
    await expect.element(screen.getByTestId("new-bot-dialog")).toBeInTheDocument();
    await expect.element(screen.getByTestId("bot-memory-dialog")).toBeInTheDocument();
  });
});

describe("BotsShell chat width", () => {
  it.each([1024, 1277, 1440])(
    "fits the chat beside the roster, the bot page closed, at %i px",
    async (width) => {
      // Yesterday's longer timestamp sits under the table and must not squeeze it.
      using _clock = vi.spyOn(minuteTick, "getSnapshot").mockReturnValue("2026-12-06T08:48");
      using _chat = filledChat();
      await using screen = await renderShell(alphaPath, { width });
      const chat = screen.getByRole("region", { name: "Chat" });
      await expect.element(chat.getByRole("region", { name: "Question from Alpha" })).toBeVisible();
      await expect.element(chat.getByText("Quarry Ridge")).toBeVisible();
      expect(page.getByRole("dialog").query()).toBeNull();

      expect(chat.element().getBoundingClientRect().right).toBe(width);
      expect(document.documentElement.scrollWidth).toBe(width);
      for (const theme of ["light", "dark"]) {
        document.documentElement.classList.toggle("dark", theme === "dark");
        expectChatFits(chat.element(), `${width} ${theme}`);
      }
      // Every cell of the sample table is short, so none of them wraps.
      for (const cell of chat.element().querySelectorAll("th, td")) {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        expect(tops.size, `${width} ${cell.textContent}`).toBe(1);
      }
      document.documentElement.classList.remove("dark");
      if (width !== 1440) await screenshotBothThemes(`chat-panel-${width}`, PANEL_SCREENSHOTS);
    },
  );
});

describe("BotsShell reopens the last bot", () => {
  it("reopens bot A after a reload even when bot B is more recent", async () => {
    {
      await using screen = await renderShell("/bots", { width: 1280 });
      await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(betaPath));
      await screen.getByRole("button", { name: /^Alpha(?:,|$)/ }).click();
      await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(alphaPath));
      await vi.waitFor(() =>
        expect(JSON.parse(localStorage.getItem(LAST_BOT_STORAGE_KEY) ?? "null")).toEqual(ALPHA.ref),
      );
    }
    await using screen = await renderShell("/bots", { width: 1280, keepLastBot: true });
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(alphaPath));
    await expect
      .element(screen.getByRole("button", { name: /^Alpha(?:,|$)/ }))
      .toHaveAttribute("aria-current", "page");
  });

  it("stores only the bot's environment and project ids", async () => {
    await using screen = await renderShell(alphaPath, { width: 1280 });
    await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    await vi.waitFor(() =>
      expect(JSON.parse(localStorage.getItem(LAST_BOT_STORAGE_KEY) ?? "null")).toStrictEqual({
        environmentId: ALPHA.ref.environmentId,
        projectId: ALPHA.ref.projectId,
      }),
    );
  });

  it("falls back to the most recent bot when the remembered one is gone", async () => {
    {
      await using _screen = await renderShell(
        `/bots/${GAMMA.ref.environmentId}/${GAMMA.ref.projectId}`,
        {
          width: 1280,
        },
      );
      await vi.waitFor(() =>
        expect(JSON.parse(localStorage.getItem(LAST_BOT_STORAGE_KEY) ?? "null")).toEqual(GAMMA.ref),
      );
    }
    await using screen = await renderShell("/bots", {
      bots: [ALPHA, BETA],
      width: 1280,
      keepLastBot: true,
    });
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(betaPath));
  });

  it("opens the most recent bot with nothing remembered", async () => {
    await using screen = await renderShell("/bots", { width: 1280 });
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(betaPath));
  });

  it("opens nothing at 390 px even with a bot remembered", async () => {
    {
      await using screen = await renderShell(alphaPath, { width: 1280 });
      await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    }
    expect(localStorage.getItem(LAST_BOT_STORAGE_KEY)).not.toBeNull();
    await using screen = await renderShell("/bots", { width: 390, keepLastBot: true });
    await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
    expect(screen.router.state.location.pathname).toBe("/bots");
  });

  it("keeps a selected room over the remembered bot", async () => {
    {
      await using screen = await renderShell(alphaPath, { width: 1280 });
      await expect.element(screen.getByTestId("bot-chat-surface")).toBeVisible();
    }
    using _room = withPlanningRoom();
    const url = `/bots?room=${roomKey}`;
    await using screen = await renderShell(url, {
      width: 1280,
      keepLastBot: true,
    });
    await expect
      .element(
        screen.getByRole("region", { name: "Chat" }).getByRole("heading", { name: "Planning" }),
      )
      .toBeVisible();
    expect(decodeURIComponent(screen.router.state.location.href)).toBe(url);
  });
});

describe("Bots only", () => {
  it.each(["/bots", alphaPath])(
    "shows no Bots/Code switch and no T3 sidebar on %s",
    async (url) => {
      await using screen = await renderShell(url);
      await expect
        .element(
          screen
            .getByRole("complementary", { name: "Bots" })
            .getByRole("button", { name: /^Beta(?:,|$)/ }),
        )
        .toBeVisible();
      await expect.element(screen.getByRole("group", { name: "Mode" })).not.toBeInTheDocument();
      await expect.element(screen.getByRole("button", { name: "Code" })).not.toBeInTheDocument();
      expect(document.querySelector("[data-app-sidebar]")).toBeNull();
    },
  );
});

describe("chat/BotChatPane", () => {
  it.each([390, 1280])(
    "opens the linked chat while its environment loads at %i px",
    async (width) => {
      const linked = makeBot({ environmentId: "remote", handle: "linked", name: "Linked" });
      const url = `/bots/${linked.ref.environmentId}/${linked.ref.projectId}`;
      await using screen = await renderShell(url, { width, bots: [BETA] });
      const chat = screen.getByRole("region", { name: "Chat" });
      await expect.element(chat.getByText("Loading the bot\u2026")).toBeVisible();
      expect(screen.router.state.location.pathname).toBe(url);
      if (width === 390) {
        await expect
          .element(screen.getByRole("complementary", { name: "Bots", includeHidden: true }))
          .not.toBeVisible();
      }
      await screenshotBothThemes(`loading-${width}`, "../../../../../.t3/screenshots/bot-7pt0");
      roster.set({ lookup: "failed" });
      await expect.element(chat.getByText("Bot unavailable")).toBeVisible();
      expect(screen.router.state.location.pathname).toBe(url);
      roster.set({ bots: [BETA, linked] });
      await expect
        .element(screen.getByTestId("bot-chat-surface"))
        .toHaveAttribute("data-thread", linked.chatRef!.threadId);
      expect(screen.router.state.location.pathname).toBe(url);
    },
  );

  it("returns from a confirmed missing link to the default bot", async () => {
    const url = "/bots/env-1/project-gone";
    await using screen = await renderShell(url, { bots: [BETA] });
    roster.set({ lookup: "missing" });
    await expect.element(screen.getByText("Bot not found")).toBeVisible();
    expect(screen.router.state.location.pathname).toBe(url);
    await screen.getByRole("link", { name: "All bots" }).click();
    await vi.waitFor(() => expect(screen.router.state.location.pathname).toBe(betaPath));
  });

  it("shows BotChatMissing for a bot without a chat", async () => {
    const lonely = makeBot({ handle: "lonely", name: "Lonely", chat: "none" });
    await using screen = await renderShell(
      `/bots/${lonely.ref.environmentId}/${lonely.ref.projectId}`,
      {
        bots: [lonely],
      },
    );
    const chat = screen.getByRole("region", { name: "Chat" });
    await expect.element(chat.getByText("Lonely")).toBeVisible();
    await expect.element(chat.getByText("No chat yet")).toBeVisible();
    await expect.element(screen.getByTestId("bot-chat-surface")).not.toBeInTheDocument();
  });

  it("keeps a long unbroken name inside the pane at 390 px", async () => {
    const name = "Supercalifragilisticexpialidociousbotwithaverylongname";
    const long = makeBot({ handle: "long", name, chat: "none" });
    await using screen = await renderShell(
      `/bots/${long.ref.environmentId}/${long.ref.projectId}`,
      {
        bots: [long],
        width: 390,
      },
    );
    const title = screen.getByRole("region", { name: "Chat" }).getByText(name);
    await expect.element(title).toBeVisible();
    const box = title.element().getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
    expect(document.documentElement.scrollWidth).toBe(390);
  });

  it("lets a bot without a live chat open, close and reopen its details", async () => {
    const bots = [
      makeBot({ handle: "lonely", name: "Lonely", chat: "none" }),
      makeBot({
        handle: "archived",
        name: "Archived",
        shell: { archivedAt: "2026-11-01T00:00:00.000Z" },
      }),
    ];
    for (const bot of bots) {
      const path = `/bots/${bot.ref.environmentId}/${bot.ref.projectId}`;
      await using screen = await renderShell(path, { bots: [bot], width: 900 });
      const sheet = page.getByRole("dialog", { name: "Bot details" });
      await expect.element(sheet).not.toBeInTheDocument();
      for (let round = 0; round < 2; round++) {
        await screen.getByRole("button", { name: "Bot details" }).click();
        await expect.element(sheet).toBeVisible();
        await sheet.getByRole("button", { name: "Close details" }).click();
        await expect.element(sheet).not.toBeInTheDocument();
      }
    }
  });

  it("says when the bot's chat is still being looked for", async () => {
    const pending = makeBot({ handle: "pending", name: "Pending", chat: "pending" });
    await using screen = await renderShell(
      `/bots/${pending.ref.environmentId}/${pending.ref.projectId}`,
      {
        bots: [pending],
      },
    );
    await expect.element(screen.getByText("Looking for this bot's chat…")).toBeVisible();
  });

  it("shows the archived state for an archived chat", async () => {
    const archived = makeBot({
      handle: "archived",
      name: "Archived",
      shell: { archivedAt: "2026-11-01T00:00:00.000Z" },
    });
    await using screen = await renderShell(
      `/bots/${archived.ref.environmentId}/${archived.ref.projectId}`,
      {
        bots: [archived],
      },
    );
    await expect.element(screen.getByText("This chat is archived")).toBeVisible();
    await expect.element(screen.getByTestId("bot-chat-surface")).not.toBeInTheDocument();
  });

  it("renders the chat surface for a live chat", async () => {
    await using screen = await renderShell(alphaPath);
    await expect
      .element(screen.getByTestId("bot-chat-surface"))
      .toHaveAttribute("data-thread", ALPHA.chatRef!.threadId);
    await expect.element(screen.getByRole("heading", { name: "Alpha" }).first()).toBeVisible();
  });
});

function PanelProbe() {
  const panel = useBotDetailsPanel();
  return (
    <button type="button" onClick={panel.toggle}>
      {panel.open ? "open" : "closed"}
    </button>
  );
}

describe("useBotDetailsPanel", () => {
  it("starts closed at every width", async () => {
    using _store = scopedStore();
    await page.viewport(1440, 800);
    await using screen = await render(<PanelProbe />);
    await expect.element(screen.getByRole("button", { name: "closed" })).toBeVisible();
    await page.viewport(600, 800);
    await expect.element(screen.getByRole("button", { name: "closed" })).toBeVisible();
    expect(useBotsScreenStore.getState().detailsOpen).toBeNull();
  });

  it("flips and stores the choice on toggle", async () => {
    using _store = scopedStore();
    await page.viewport(1440, 800);
    await using screen = await render(<PanelProbe />);
    await screen.getByRole("button", { name: "closed" }).click();
    await expect.element(screen.getByRole("button", { name: "open" })).toBeVisible();
    expect(useBotsScreenStore.getState().detailsOpen).toBe(true);
    await screen.getByRole("button", { name: "open" }).click();
    await expect.element(screen.getByRole("button", { name: "closed" })).toBeVisible();
    expect(useBotsScreenStore.getState().detailsOpen).toBe(false);
  });
});

function PendingProbe({ chatRef }: { chatRef: ScopedThreadRef }) {
  useBotPendingRequests(chatRef);
  return null;
}

function avatarWidth(screen: Screen, bot: Bot) {
  const wrapper = screen.getByTestId("slot-avatar");
  const avatar =
    wrapper.getByRole("img", { name: bot.manifest.name, exact: true }).query() ??
    wrapper.element().querySelector("span[aria-hidden]");
  return avatar?.getBoundingClientRect().width;
}

describe("shell slots", () => {
  it("accept their frozen props and expose the shell contract", async () => {
    const chatRef = ALPHA.chatRef!;
    await using screen = await render(
      <div>
        <div data-testid="slot-avatar">
          <BotAvatar bot={ALPHA} size="lg" />
        </div>
        <NewBotButton />
        <BotUsageCard bot={ALPHA} />
        <BotDetailsBody bot={ALPHA} />
        <RoutinesCard bot={ALPHA} />
        <BotWorkDetails
          item={{
            kind: "details",
            id: "details-1",
            at: "2026-12-04T10:00:00.000Z",
            steps: [],
            filesChanged: [],
            running: false,
            failed: false,
          }}
          bot={ALPHA}
          chatRef={chatRef}
        />
        <BotMessageBubble
          item={{
            kind: "message",
            id: "message-1",
            role: "bot",
            source: "bot",
            text: "Three fit.",
            at: "2026-12-04T10:00:00.000Z",
            streaming: false,
            attachments: [],
          }}
          bot={ALPHA}
          chatRef={chatRef}
          cwd={ALPHA.project.workspaceRoot}
        />
        <PendingProbe chatRef={chatRef} />
      </div>,
    );
    await vi.waitFor(() => expect(avatarWidth(screen, ALPHA)).toBe(BOT_AVATAR_PX.lg));
    expect(BOT_COMPOSER_MAX_IMAGES).toBe(8);
    expect(toBotChatItems).toBeTypeOf("function");
    expect(buildBotMessageInput).toBeTypeOf("function");
    expect(readImageAttachment).toBeTypeOf("function");
    expect(rosterRowModel).toBeTypeOf("function");
    expect(botUsageSummary).toBeTypeOf("function");
  });
});
