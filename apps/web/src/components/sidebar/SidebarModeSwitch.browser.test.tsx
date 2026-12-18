import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { AppSidebarLayout } from "~/components/AppSidebarLayout";
import { Route as BotsRoute } from "~/routes/_chat.bots";
import { Route as IndexRoute } from "~/routes/_chat.index";
import { BotsShell } from "~/bots/screen/BotsShell";
import { render } from "../../../test/render";

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  return {
    ...actual,
    primaryServerKeybindingsAtom: Atom.make(
      compileResolvedKeybindingsConfig([{ key: "mod+b", command: "sidebar.toggle" }]),
    ),
  };
});
vi.mock(import("~/components/Sidebar"), () => ({
  default: () => <div data-testid="threads">Threads</div>,
}));
vi.mock(import("~/bots/useBots"), () => ({
  useBots: () => ({ bots: [], isPending: false, hasFailedReads: false }),
}));
vi.mock(import("~/bots/newBot/NewBotDialog"), () => ({ NewBotDialog: () => null }));
vi.mock(import("~/bots/newBot/BotMemoryDialog"), () => ({ BotMemoryDialog: () => null }));

// The app shell as the root route mounts it: BotDeck never shows T3's thread sidebar.
async function renderApp(url: string) {
  await page.viewport(1280, 800);
  const root = createRootRoute({
    component: () => (
      <AppSidebarLayout showSidebar={false}>
        <Outlet />
      </AppSidebarLayout>
    ),
  });
  const stubPage = (label: string) => () => (
    <main className="flex-1 bg-background p-4 text-foreground">{label}</main>
  );
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const index = createRoute({
    getParentRoute: () => chat,
    path: "/",
    beforeLoad: ({ context }) => {
      void IndexRoute.options.beforeLoad?.({ context } as never);
    },
    component: stubPage("Home page"),
  });
  const thread = createRoute({
    getParentRoute: () => chat,
    path: "$environmentId/$threadId",
    component: stubPage("Code thread"),
  });
  const bots = createRoute({
    getParentRoute: () => chat,
    path: "bots",
    validateSearch: BotsRoute.options.validateSearch,
    component: BotsShell,
  });
  const settings = createRoute({
    getParentRoute: () => chat,
    path: "settings",
    component: stubPage("Settings page"),
  });
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([index, bots, settings, thread])]),
    history: createMemoryHistory({ initialEntries: [url] }),
    context: { authGateState: { status: "authenticated" } },
    disableGlobalCatchBoundary: true,
  });
  await router.load();
  const screen = await render(<RouterProvider router={router} />, { router: false });
  return Object.assign(screen, { router });
}

describe("landing", () => {
  it("opens / on the Bots roster, never on a Code thread", async () => {
    await using screen = await renderApp("/");
    await expect.element(page.getByRole("status").first()).toBeVisible();
    expect(screen.router.state.location.pathname).toBe("/bots");
    expect(screen.router.history.length).toBe(1);
    await expect.element(page.getByText("Code thread")).not.toBeInTheDocument();
    await expect.element(page.getByText("Home page")).not.toBeInTheDocument();
  });
});

describe("no Bots/Code mode switch", () => {
  it.each(["/bots", "/settings"])(
    "shows no T3 thread sidebar, toggle or mode switch on %s",
    async (url) => {
      await using _screen = await renderApp(url);
      await expect
        .element(
          url === "/bots" ? page.getByRole("status").first() : page.getByText("Settings page"),
        )
        .toBeVisible();
      await expect
        .element(page.getByRole("navigation", { name: "Threads" }))
        .not.toBeInTheDocument();
      await expect.element(page.getByTestId("threads")).not.toBeInTheDocument();
      await expect.element(page.getByRole("group", { name: "Mode" })).not.toBeInTheDocument();
      await expect.element(page.getByRole("button", { name: "Code" })).not.toBeInTheDocument();
      await expect
        .element(page.getByRole("button", { name: "Toggle main sidebar" }))
        .not.toBeInTheDocument();
    },
  );

  it("leaves the sidebar toggle shortcut without effect", async () => {
    await using _screen = await renderApp("/bots");
    await userEvent.keyboard("{Control>}b{/Control}");
    await expect.element(page.getByTestId("threads")).not.toBeInTheDocument();
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();
  });
});
