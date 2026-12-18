import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { ProviderInstanceId } from "@t3tools/contracts";
import { createContext, use } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { BOT_AVATAR_PX } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { BotsShell } from "../screen/BotsShell";
import { makeBot } from "../testing/fixtures";
import { BotChatMissing } from "./BotChatMissing";
import { BotChatPane } from "./BotChatPane";
import { ChatLookupHarness, chatLookups } from "./chatLookupFixture";

const { startTurn } = vi.hoisted(() => ({ startTurn: vi.fn() }));
vi.mock("~/state/use-orchestration-command", () => ({ useOrchestrationCommand: () => startTurn }));
const FixtureBots = createContext<ReadonlyArray<Bot>>([]);
vi.mock("../useBots", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../useBots")>()),
  useBots: () => ({ bots: use(FixtureBots), isPending: false, hasFailedReads: false }),
}));

vi.mock(import("~/state/orchestration"), async (original) =>
  (await import("./chatLookupFixture")).withFakeArchive(await original()),
);
vi.mock(import("~/state/threads"), async (original) =>
  (await import("./chatLookupFixture")).withFakeOlderSettledSearch(await original()),
);

const screenshots = "../../../../../.t3/screenshots/bot-dok.2";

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

it.each([1280, 390])("shows the lookup, ready and starting states at %i px", async (width) => {
  const pending = Promise.withResolvers<ReturnType<typeof AsyncResult.failure>>();
  startTurn.mockReset().mockReturnValue(pending.promise);
  const base = makeBot({ chat: "none", environmentId: `env-${width}` });
  // New chats start on the bot project's own default model.
  const bot = {
    ...base,
    project: {
      ...base.project,
      defaultModelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-test" },
    },
  };
  await page.viewport(width, width === 390 ? 844 : 720);
  const root = createRootRoute();
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const bots = createRoute({ getParentRoute: () => chat, path: "bots", component: BotsShell });
  const selected = createRoute({
    getParentRoute: () => bots,
    path: "$environmentId/$projectId",
    component: BotChatPane,
  });
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([bots.addChildren([selected])])]),
    history: createMemoryHistory({
      initialEntries: [`/bots/${bot.ref.environmentId}/${bot.ref.projectId}`],
    }),
    disableGlobalCatchBoundary: true,
  });
  await router.load();
  const fixture = (chatLookup: Bot["chatLookup"]) => (
    <FixtureBots value={[{ ...bot, chatLookup }]}>
      <RouterProvider router={router} />
    </FixtureBots>
  );
  // Use the bot route so the pane renders alongside the real roster and details.
  await using screen = await render(fixture("pending"), { router: false });
  const pane = screen.getByRole("region", { name: "Chat" });
  const button = pane.getByRole("button", { name: /^(Start chat|Starting…)$/ });
  await expect.element(pane.getByRole("status")).toHaveTextContent("Looking for this bot's chat…");
  await expect.element(button).not.toBeInTheDocument();
  await capture("looking", width);

  await screen.rerender(fixture("failed"));
  await expect
    .element(pane.getByRole("status"))
    .toHaveTextContent("Could not check for this bot's chat.");
  await expect.element(button).not.toBeInTheDocument();

  await screen.rerender(fixture("resolved"));
  await expect.element(pane.getByText("Scout", { exact: true })).toBeVisible();
  await expect.element(pane.getByText("No chat yet")).toBeVisible();
  await expect.element(pane.getByText("Start a chat to talk to Scout.")).toBeVisible();
  await expect.element(pane.getByRole("alert")).not.toBeInTheDocument();
  expect(
    pane.element().querySelector("[data-slot=empty-media]")?.getBoundingClientRect().width,
  ).toBe(BOT_AVATAR_PX.lg);
  await expect.element(button).toHaveAccessibleName("Start chat");
  await capture("ready", width);

  await button.click();
  await expect.element(button).toHaveAccessibleName("Starting…");
  await expect.element(button).toBeDisabled();
  await capture("starting", width);
  pending.resolve(AsyncResult.failure(Cause.interrupt()));
  await expect.element(button).toBeEnabled();
});

it.each(["archive", "search"] as const)(
  "finds the same bot again with Retry after the %s lookup fails",
  async (lookup) => {
    chatLookups.reset();
    if (lookup === "archive") chatLookups.archiveFails = true;
    else chatLookups.searchFails = true;
    const bot = makeBot({ name: "Scout", chat: "none", environmentId: `env-retry-${lookup}` });
    await using screen = await render(
      <ChatLookupHarness bot={bot}>{(shown) => <BotChatMissing bot={shown} />}</ChatLookupHarness>,
    );

    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("Could not check for this bot's chat.");
    await expect
      .element(screen.getByRole("button", { name: "Start chat" }))
      .not.toBeInTheDocument();
    chatLookups.reset();
    await screen.getByRole("button", { name: "Retry" }).click();

    await expect.element(screen.getByText("No chat yet")).toBeVisible();
    await expect.element(screen.getByText("Scout", { exact: true })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Start chat" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  },
);
