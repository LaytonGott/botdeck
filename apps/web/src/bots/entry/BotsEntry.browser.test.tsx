import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts";
import type * as Context from "effect/Context";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { AppRoot } from "~/AppRoot";
import { openCommandPalette } from "~/commandPaletteBus";
import { SidebarMenu, SidebarProvider } from "~/components/ui/sidebar";
import * as primaryAuth from "~/environments/primary/auth";
import * as environments from "~/state/environments";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { clearSnapShotSetupResume, saveSnapShotSetupResume } from "~/lib/snapShotSetupResume";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { makeBot } from "../testing/fixtures";
import { BotsSidebarEntry } from "./BotsSidebarEntry";

const roster = vi.hoisted(() => ({ bots: [] as ReadonlyArray<Bot> }));
vi.mock("../useBots", async (original) => ({
  ...(await original<typeof import("../useBots")>()),
  useBots: () => ({ bots: roster.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("~/state/environments", { spy: true });
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));
vi.mock("../../../../../packages/client-runtime/src/connection/driver.ts", async (original) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    original<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

async function renderApp(path: string, bots: ReadonlyArray<Bot> = []) {
  roster.bots = bots;
  const thread = threadWithHistory("main", 1);
  const environment = installFakeEnvironment([thread]);
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1280, 800);
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot owns the application router.
  const screen = await render(<AppRoot router={router} />, { router: false });
  return {
    router,
    screen,
    async [Symbol.asyncDispose]() {
      try {
        await screen[Symbol.asyncDispose]();
      } finally {
        auth.mockRestore();
        environment[Symbol.dispose]();
      }
    },
  };
}

describe("Bots entry points in the app", () => {
  const botPath = `/bots/${ENVIRONMENT_ID}/project-alpha`;
  it.each([
    { path: "/", authenticated: true, destination: "/bots" },
    { path: botPath, authenticated: true, destination: botPath },
    { path: "/", authenticated: false, destination: "/pair" },
  ])(
    "opens $destination from $path with a saved desktop setup flag",
    async ({ path, authenticated, destination }) => {
      vi.stubGlobal("desktopBridge", {
        getLocalEnvironmentEnabled: () => true,
        getLocalEnvironmentBootstraps: () => [],
      });
      saveSnapShotSetupResume(true);
      const auth = vi.spyOn(primaryAuth, "resolveInitialServerAuthGateState").mockResolvedValue(
        authenticated
          ? { status: "authenticated" }
          : {
              status: "requires-auth",
              auth: {
                policy: "desktop-managed-local",
                bootstrapMethods: ["desktop-bootstrap"],
                sessionMethods: ["browser-session-cookie"],
                sessionCookieName: "t3_session",
              },
            },
      );
      try {
        const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
        await router.load();
        expect(router.state.location.pathname).toBe(destination);
        expect(router.state.matches.at(-1)?.status).toBe("success");
      } finally {
        auth.mockRestore();
        clearSnapShotSetupResume();
        vi.unstubAllGlobals();
      }
    },
  );

  it("sends welcome to Bots when there is no primary environment", async () => {
    const primary = vi.spyOn(environments, "usePrimaryEnvironmentId").mockReturnValue(null);
    try {
      await using app = await renderApp("/welcome");
      await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/bots"));
      const bots = app.screen.getByRole("complementary", { name: "Bots" });
      await expect.element(bots.getByRole("button", { name: "Search bots" })).toBeVisible();
      await expect.element(app.screen.getByText("What should we work on?")).not.toBeInTheDocument();
    } finally {
      primary.mockRestore();
    }
  });

  it("opens the Bots roster from home without a mode switch", async () => {
    await using app = await renderApp("/");
    const bots = app.screen.getByRole("complementary", { name: "Bots" });
    await expect.element(bots.getByRole("button", { name: "Search bots" })).toBeVisible();
    expect(app.router.state.location.pathname).toBe("/bots");
    await expect.element(app.screen.getByRole("group", { name: "Mode" })).not.toBeInTheDocument();
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();
  });

  it("renders the Bots shell over the app's own routes on /bots and a bot URL", async () => {
    const alpha = makeBot({ environmentId: ENVIRONMENT_ID, handle: "alpha", name: "Alpha" });
    await using app = await renderApp("/bots", [
      alpha,
      makeBot({ environmentId: ENVIRONMENT_ID, handle: "beta", name: "Beta" }),
    ]);
    const bots = app.screen.getByRole("complementary", { name: "Bots" });
    await expect.element(bots.getByRole("button", { name: /^Beta(?:,|$)/ })).toBeVisible();
    await expect
      .element(
        app.screen.getByRole("region", { name: "Chat" }).getByRole("heading", { name: "Alpha" }),
      )
      .toBeVisible();
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();

    await app.router.navigate({
      to: "/bots/$environmentId/$projectId",
      params: alpha.ref,
      search: {},
    });
    await expect
      .element(
        app.screen.getByRole("region", { name: "Chat" }).getByRole("heading", { name: "Alpha" }),
      )
      .toBeVisible();
    await expect
      .element(bots.getByRole("button", { name: /^Alpha(?:,|$)/ }))
      .toHaveAttribute("aria-current", "page");
    // The bot page starts closed; the bot's name opens it as a window over the chat.
    const details = page.getByRole("dialog", { name: "Bot details" });
    await expect.element(details).not.toBeInTheDocument();
    await app.screen
      .getByRole("region", { name: "Chat" })
      .getByRole("button", { name: "Alpha details" })
      .click();
    await expect.element(details).toBeVisible();
    await details.getByRole("button", { name: "Close details" }).click();
    await expect.element(details).not.toBeInTheDocument();
    expect(document.querySelector("[data-app-sidebar]")).toBeNull();
  });

  it("opens Bots from the command palette", async () => {
    await using app = await renderApp("/settings/general");
    await expect.element(app.screen.getByRole("region", { name: "Settings" })).toBeVisible();

    openCommandPalette();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await userEvent.fill(palette.getByPlaceholder("Search commands and settings..."), "bots");
    await palette.getByRole("option", { name: "Open Bots" }).click();

    await vi.waitFor(() => expect(app.router.state.location.pathname).toBe("/bots"));
  });
});

describe("BotsSidebarEntry", () => {
  const renderEntry = (bots: ReadonlyArray<Bot>, path = "/") => {
    roster.bots = bots;
    return render(
      <SidebarProvider>
        <SidebarMenu>
          <BotsSidebarEntry />
        </SidebarMenu>
      </SidebarProvider>,
      { router: path },
    );
  };

  it("shows a working dot only while a bot is working", async () => {
    await using screen = await renderEntry([makeBot({ handle: "idle" })]);
    await expect.element(screen.getByRole("button", { name: "Bots" })).toBeVisible();
    await expect.element(screen.getByLabelText("A bot is working")).not.toBeInTheDocument();

    roster.bots = [makeBot({ handle: "idle" }), makeBot({ handle: "busy", chat: "working" })];
    await screen.rerender(
      <SidebarProvider>
        <SidebarMenu>
          <BotsSidebarEntry />
        </SidebarMenu>
      </SidebarProvider>,
    );
    await expect.element(screen.getByLabelText("A bot is working")).toBeVisible();
  });

  it("navigates to /bots when clicked and is current there", async () => {
    await using screen = await renderEntry([]);
    const row = screen.getByRole("button", { name: "Bots" });
    await expect.element(row).not.toHaveAttribute("aria-current");

    await row.click();

    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/bots"));
    await expect.element(row).toHaveAttribute("aria-current", "page");
  });

  it("is current on a bot's route", async () => {
    await using screen = await renderEntry([], "/bots/environment-one/project-one");
    await expect
      .element(screen.getByRole("button", { name: "Bots" }))
      .toHaveAttribute("aria-current", "page");
  });
});
