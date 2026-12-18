import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { Route as BotsRoute } from "~/routes/_chat.bots";
import { makeBot } from "../testing/fixtures";
import { useBotsScreenStore, type BotsScreenState, type NewBotPreset } from "./botsScreenStore";
import { useOpenBot, useOpenRoom, useSelectedBotRef, useSelectedRoomId } from "./useSelectedBot";

function useSelection() {
  return {
    bot: useSelectedBotRef(),
    room: useSelectedRoomId(),
    openBot: useOpenBot(),
    openRoom: useOpenRoom(),
  };
}

async function loadPage(url: string) {
  const selection = vi.fn<(value: ReturnType<typeof useSelection>) => void>();
  const root = createRootRoute();
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const page = createRoute({
    getParentRoute: () => chat,
    path: "bots",
    validateSearch: BotsRoute.options.validateSearch,
    component: function Page() {
      selection(useSelection());
      return null;
    },
  });
  const selected = createRoute({
    getParentRoute: () => page,
    path: "$environmentId/$projectId",
  });
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([page.addChildren([selected])])]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  await router.load();
  const navigate = vi.spyOn(router, "navigate");
  function renderPage() {
    renderToStaticMarkup(createElement(RouterProvider<typeof router>, { router }));
    return selection.mock.lastCall![0];
  }
  return { router, renderPage, navigate };
}

const room = [
  "fd3a6d54-739c-466c-bfc6-808de3e187e0",
  "cbad750d-420c-4dae-9e12-eab9d1c7022d",
  "a41357b3-37d8-4abd-98a6-24535b50a1c0",
].join("~");

it("round-trips each bot through the URL and clears the selected room", async () => {
  const bots = [
    makeBot({ environmentId: "laptop", handle: "alpha" }),
    makeBot({ environmentId: "laptop", handle: "beta" }),
    makeBot({ environmentId: "server", handle: "alpha" }),
  ];
  const { router, renderPage, navigate } = await loadPage(`/bots?room=${room}`);
  expect(room).toHaveLength(110);
  expect(renderPage()).toMatchObject({ bot: null, room });
  for (const bot of bots) {
    renderPage().openBot(bot.ref);
    await navigate.mock.results.at(-1)!.value;
    expect(router.history.location.href).toBe(
      `/bots/${bot.ref.environmentId}/${bot.ref.projectId}`,
    );
    const page = renderPage();
    expect(page).toMatchObject({ bot: bot.ref, room: null });
  }
});

it("opens and closes a room on the current bot route", async () => {
  const path = "/bots/server/alpha";
  const { router, renderPage, navigate } = await loadPage(path);
  renderPage().openRoom(room);
  await navigate.mock.results.at(-1)!.value;
  expect(router.history.location.pathname).toBe(path);
  expect(renderPage().room).toBe(room);
  renderPage().openRoom(null);
  await navigate.mock.results.at(-1)!.value;
  expect(router.history.location.href).toBe(path);
  expect(renderPage().room).toBeNull();
});

it("drops malformed and overlength room keys during route validation", async () => {
  const { router } = await loadPage("/bots");
  for (const key of ["invalid", `a~b~${"c".repeat(157)}`]) {
    expect(router.matchRoutes("/bots", { room: key }).at(-1)?.search).toStrictEqual({
      room: undefined,
    });
  }
});

it("clears a closed new-bot preset while keeping the other screen state", () => {
  const preset: NewBotPreset = { name: "Scout", title: "Scout", description: "Research" };
  const ref = makeBot().ref;
  const store = useBotsScreenStore;
  const initial: BotsScreenState = store.getInitialState();
  try {
    initial.openMemory(ref);
    initial.openEditBot(ref);
    initial.setDetailsOpen(false);
    initial.setDetailsTab("knowledge");
    initial.openNewBot(preset);
    expect(store.getState().newBot).toEqual({ open: true, preset });
    initial.closeNewBot();
    expect(store.getState()).toMatchObject({
      newBot: { open: false, preset: null },
      editingBot: ref,
      memoryBot: ref,
      detailsOpen: false,
      detailsTab: "knowledge",
    });
    initial.openNewBot();
    expect(store.getState().newBot).toEqual({ open: true, preset: null });
  } finally {
    store.setState(initial, true);
  }
});

it("leaves the details panel to the width default and keeps no per-chat model", () => {
  const store = useBotsScreenStore;
  const initial: BotsScreenState = store.getInitialState();
  try {
    expect(initial).toMatchObject({ detailsOpen: null, detailsTab: "settings" });
    // A bot's chat always runs on the bot's model, so the store holds no model of its own.
    expect(Object.keys(initial).some((key) => /model/i.test(key))).toBe(false);
    initial.setDetailsOpen(true);
    expect(store.getState().detailsOpen).toBe(true);
  } finally {
    store.setState(initial, true);
  }
});
