import { createMemoryHistory } from "@tanstack/react-router";
import {
  DEFAULT_CLIENT_SETTINGS,
  ORCHESTRATION_V2_WS_METHODS,
  ProjectId,
  ThreadId,
  type OrchestrationV2ThreadLaunchInput,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as Context from "effect/Context";
import { AsyncResult, Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
// The routes load these lazily; loaded with the file, they stay out of the first test's time.
import "~/components/AppSidebarLayout";
import "~/components/CommandPalette";
import "~/components/ThreadRouteView";
import "../chat/BotChatPane";
import "../screen/BotsShell";

import { AppRoot } from "~/AppRoot";
import { openCommandPalette } from "~/commandPaletteBus";
import * as primaryAuth from "~/environments/primary/auth";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { projectEnvironment } from "~/state/projects";
import {
  addFakeThread,
  removeFakeThread,
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import { botChatTitle, type BotManifest } from "../botManifest";
import { BOT_MANIFEST_PATH } from "../botRoster";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { LAST_BOT_STORAGE_KEY } from "../screen/useSelectedBot";
import { makeBotManifest } from "./fixtures";

// The surface needs a live thread projection, Shiki and workers; the marker names the chat shown.
vi.mock("../chat/BotChatSurface", () => ({
  BotChatSurface: (props: { readonly chatRef: { readonly threadId: string } }) => (
    <div data-testid="bot-chat-surface" data-thread-id={props.chatRef.threadId} />
  ),
}));
vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("../../../../../packages/client-runtime/src/connection/driver.ts", async (original) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    original<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

interface SeededBot {
  readonly projectId: ProjectId;
  readonly workspaceRoot: string;
  readonly manifest: BotManifest;
  /** Last activity of its Bot Chat, or none for a bot without one. */
  readonly chatAt: string | null;
}

const seededBot = (handle: string, name: string, title: string, chatAt: string | null) => ({
  projectId: ProjectId.make(`project-${handle}`),
  workspaceRoot: `/workspace/${name}`,
  manifest: makeBotManifest({ handle, name, title }),
  chatAt,
});

// Alpha sorts first by name, Beta by activity; the roster must follow activity.
const ALPHA = seededBot("alpha", "Alpha", "Keeps the reading list", "2026-12-01T09:00:00.000Z");
const BETA = seededBot("beta", "Beta", "Drafts the weekly memo", "2026-12-03T09:00:00.000Z");
const GAMMA = seededBot("gamma", "Gamma", "Watches the inbox", null);
const BOTS: ReadonlyArray<SeededBot> = [ALPHA, BETA, GAMMA];
const chatThreadId = (bot: SeededBot) => ThreadId.make(`chat-${bot.manifest.handle}`);
const MAIN = threadWithHistory("main", 1);
const chatFixtures = BOTS.flatMap((bot) =>
  bot.chatAt === null
    ? []
    : [
        {
          id: chatThreadId(bot),
          projectId: bot.projectId,
          title: botChatTitle(bot.manifest.handle),
          latestUserMessageAt: DateTime.makeUnsafe(bot.chatAt),
          runs: [],
          items: [],
        },
      ],
);
const launches: OrchestrationV2ThreadLaunchInput[] = [];

answerRpc(ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot, () =>
  Effect.succeed({ schemaVersion: 1, snapshotSequence: 1, projects: [], threads: [] }),
);
answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, (input: OrchestrationV2ThreadLaunchInput) =>
  Effect.sync(() => {
    launches.push(input);
    return addFakeThread({
      id: input.threadId!,
      projectId: input.projectId,
      title: input.title,
      runs: [],
      items: [],
    });
  }),
);

const fileResult = (relativePath: string, contents: string | null) =>
  Atom.make(
    AsyncResult.success({
      relativePath,
      contents: contents ?? "",
      byteLength: contents?.length ?? 0,
      truncated: false,
      exists: contents !== null,
    }),
  );

/** Each bot's folder holds `.bot/bot.json` and a MEMORY.md; the plain project holds neither. */
function serveBotFiles() {
  return vi.spyOn(projectEnvironment, "readFile").mockImplementation(({ input }) => {
    const bot = BOTS.find((candidate) => candidate.workspaceRoot === input.cwd);
    if (bot === undefined) return fileResult(input.relativePath, null);
    if (input.relativePath === BOT_MANIFEST_PATH) {
      return fileResult(input.relativePath, JSON.stringify(bot.manifest));
    }
    if (input.relativePath === "MEMORY.md") {
      return fileResult(input.relativePath, `${bot.manifest.name} remembers the plan.`);
    }
    return fileResult(input.relativePath, null);
  });
}

async function setup(path: string, { keepLastBot = false } = {}) {
  // Bots mode reopens the bot this browser had open last; most tests start from none.
  if (!keepLastBot) localStorage.removeItem(LAST_BOT_STORAGE_KEY);
  const environment = installFakeEnvironment([MAIN, ...chatFixtures], {
    extraProjects: BOTS.map((bot) => ({ id: bot.projectId, title: bot.manifest.name })),
  });
  launches.length = 0;
  useBotsScreenStore.setState(useBotsScreenStore.getInitialState(), true);
  const files = serveBotFiles();
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot owns the application router.
  const screen = await render(<AppRoot router={router} />, { router: false });
  const roster = screen.getByRole("complementary", { name: "Bots" });
  const chat = screen.getByRole("region", { name: "Chat" });
  return {
    router,
    screen,
    roster,
    chat,
    row: (bot: SeededBot) =>
      roster.getByRole("button", { name: new RegExp(`^${bot.manifest.name}(?:,|$)`) }),
    pathname: () => router.state.location.pathname,
    async [Symbol.asyncDispose]() {
      try {
        await screen[Symbol.asyncDispose]();
      } finally {
        auth.mockRestore();
        files.mockRestore();
        environment[Symbol.dispose]();
      }
    },
  };
}

const botPath = (bot: SeededBot) => `/bots/${ENVIRONMENT_ID}/${bot.projectId}`;
const rowNames = () =>
  [...document.querySelectorAll("[data-bot-roster-row] [data-bot-roster-name]")].map(
    (name) => name.textContent,
  );

describe("Bots screen over the app's routes", () => {
  it("lists only bot projects, latest activity first, without T3's sidebar", async () => {
    await using app = await setup("/bots");

    await expect.element(app.row(GAMMA)).toBeVisible();
    expect(rowNames()).toEqual(["Beta", "Alpha", "Gamma"]);
    await expect.element(app.roster.getByText("render", { exact: true })).not.toBeInTheDocument();
    await vi.waitFor(() => expect(app.pathname()).toBe(botPath(BETA)));
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();
  });

  it("opens a bot's chat on select, puts it in the URL and restores it on reload", async () => {
    {
      await using app = await setup("/bots");
      await app.row(ALPHA).click();

      await vi.waitFor(() => expect(app.pathname()).toBe(botPath(ALPHA)));
      await expect
        .element(app.chat.getByTestId("bot-chat-surface"))
        .toHaveAttribute("data-thread-id", chatThreadId(ALPHA));
      await expect.element(app.row(ALPHA)).toHaveAttribute("aria-current", "page");
      await expect.element(app.row(BETA)).not.toHaveAttribute("aria-current");
      // Selecting a bot opens its chat; the bot page window stays closed until asked for.
      await expect
        .element(page.getByRole("dialog", { name: "Bot details" }))
        .not.toBeInTheDocument();
    }

    {
      // Alpha was open last, so plain /bots reopens it although Beta is more recent.
      await using reopened = await setup("/bots", { keepLastBot: true });
      await vi.waitFor(() => expect(reopened.pathname()).toBe(botPath(ALPHA)));
      await expect.element(reopened.row(ALPHA)).toHaveAttribute("aria-current", "page");
    }

    await using reloaded = await setup(botPath(BETA));
    await expect
      .element(reloaded.chat.getByTestId("bot-chat-surface"))
      .toHaveAttribute("data-thread-id", chatThreadId(BETA));
    await expect.element(reloaded.row(BETA)).toHaveAttribute("aria-current", "page");
  });

  it("starts the Bot Chat of a bot that has none from its pane", async () => {
    await using app = await setup("/bots");
    // Rows carry no Start chat button since the shell redesign; the row says there is no chat.
    await expect.element(app.row(GAMMA)).toHaveAccessibleName("Gamma, No chat yet");

    await app.row(GAMMA).click();
    await vi.waitFor(() => expect(app.pathname()).toBe(botPath(GAMMA)));
    await expect.element(app.chat.getByText("No chat yet")).toBeVisible();
    await expect.element(app.chat.getByTestId("bot-chat-surface")).not.toBeInTheDocument();

    await app.chat.getByRole("button", { name: "Start chat" }).click();

    const launch = await vi.waitFor(() => {
      expect(launches).toHaveLength(1);
      return launches[0]!;
    });
    expect(launch).toMatchObject({ projectId: GAMMA.projectId, title: "Bot Chat @gamma" });
    // The shell outlives this test; later tests expect Gamma without a chat.
    const removed = new Set<ThreadId>();
    const removeChats = () => {
      for (const { threadId } of launches) {
        if (threadId === undefined || removed.has(threadId)) continue;
        removed.add(threadId);
        removeFakeThread(threadId);
      }
    };
    using _removeChats = { [Symbol.dispose]: removeChats };

    await expect
      .element(app.chat.getByTestId("bot-chat-surface"))
      .toHaveAttribute("data-thread-id", launch.threadId);
    await expect.element(app.chat.getByRole("button", { name: /^Start/ })).not.toBeInTheDocument();
    await expect.element(app.row(GAMMA)).not.toHaveAccessibleName("Gamma, No chat yet");

    removeChats();
    await expect.element(app.chat.getByTestId("bot-chat-surface")).not.toBeInTheDocument();
    await expect.element(app.row(GAMMA)).toHaveAccessibleName("Gamma, No chat yet");
    const startAgain = app.chat.getByRole("button", { name: "Start chat" });
    await expect.element(startAgain).toBeEnabled();

    // A launch still in flight would swallow this click; a finished one lets it start a new chat.
    await startAgain.click();
    const relaunch = await vi.waitFor(() => {
      expect(launches).toHaveLength(2);
      return launches[1]!;
    });
    expect(relaunch.threadId).not.toBe(launch.threadId);
    await expect
      .element(app.chat.getByTestId("bot-chat-surface"))
      .toHaveAttribute("data-thread-id", relaunch.threadId);
  });

  it("filters the roster by role from the Search bots button", async () => {
    await using app = await setup("/bots");
    await expect.element(app.row(GAMMA)).toBeVisible();

    await app.roster.getByRole("button", { name: "Search bots" }).click();
    await userEvent.keyboard(ALPHA.manifest.title);

    await expect.element(app.row(BETA)).not.toBeInTheDocument();
    await expect.element(app.row(GAMMA)).not.toBeInTheDocument();
    await expect.element(app.row(ALPHA)).toBeVisible();
    expect(rowNames()).toEqual(["Alpha"]);
  });

  it("opens Edit and Open memory for a bot from its row menu", async () => {
    await using app = await setup("/bots");

    await app.roster.getByRole("button", { name: "More actions for Alpha" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    // The editor opens in the bot page window, which is modal over the roster.
    const details = page.getByRole("dialog", { name: "Bot details" });
    const edit = details.getByRole("region", { name: "Profile" });
    await expect.element(edit).toBeVisible();
    await edit.getByRole("button", { name: "Back" }).click();
    await expect.element(edit).not.toBeInTheDocument();
    await details.getByRole("button", { name: "Close details" }).click();
    await expect.element(details).not.toBeInTheDocument();
    await expect.element(app.row(ALPHA)).toHaveAttribute("aria-current", "page");

    await app.roster.getByRole("button", { name: "More actions for Alpha" }).click();
    await page.getByRole("menuitem", { name: "Open memory" }).click();
    const memory = page.getByRole("dialog", { name: "Alpha's memory" });
    await expect.element(memory).toBeVisible();
    await expect.element(memory.getByText("Alpha remembers the plan.")).toBeVisible();
  });

  it("opens Bots from home without a mode switch", async () => {
    await using app = await setup("/");
    await vi.waitFor(() => expect(app.pathname()).toBe(botPath(BETA)));
    await expect.element(app.row(BETA)).toBeVisible();
    await expect.element(app.screen.getByRole("group", { name: "Mode" })).not.toBeInTheDocument();
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();
  });

  it("reaches Bots from the command palette", async () => {
    await using app = await setup("/settings/general");
    await expect.element(app.screen.getByRole("region", { name: "Settings" })).toBeVisible();

    openCommandPalette();
    await userEvent.fill(page.getByPlaceholder("Search commands and settings..."), "bots");
    await page.getByRole("option", { name: "Open Bots" }).click();

    await vi.waitFor(() => expect(app.pathname()).toBe(botPath(BETA)));
    await expect.element(app.row(ALPHA)).toBeVisible();
  });
});
