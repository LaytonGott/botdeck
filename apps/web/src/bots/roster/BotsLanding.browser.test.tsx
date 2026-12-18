import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS, type ServerLifecycleWelcomePayload } from "@t3tools/contracts";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
// The routes load these lazily; loaded with the file, they stay out of the test's time.
import "~/components/AppSidebarLayout";
import "~/components/CommandPalette";
import "../chat/BotChatPane";
import "../screen/BotsShell";

import { AppRoot } from "~/AppRoot";
import * as primaryAuth from "~/environments/primary/auth";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

const MAIN = threadWithHistory("main", 1);

// Loading every route's lazy chunks with the file keeps that out of the first test's time.
const warmRouter = getRouter(createMemoryHistory());
await Promise.all(
  Object.values(warmRouter.routesById).map((route) => warmRouter.loadRouteChunk(route)),
);

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("../../../../../packages/client-runtime/src/connection/driver.ts", async (original) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    original<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});
// Marks where SnapShot would mount: its captures open Code drafts, so Bots must not take them.
vi.mock(import("~/components/desktop/SnapShotCoordinator"), async (original) => ({
  ...(await original()),
  SnapShotCoordinator: (() => <div data-testid="snap-shot-coordinator" />) as never,
}));
// The server's welcome names the project and thread it bootstrapped in its working directory.
vi.mock(import("~/state/server"), async (original) => {
  const [actual, { Atom }, fake] = await Promise.all([
    original(),
    import("effect/reactivity"),
    import("../../../test/fakeEnvironment"),
  ]);
  const welcome = {
    environment: { environmentId: fake.ENVIRONMENT_ID },
    cwd: "/workspace/render",
    projectName: "render",
    bootstrapProjectId: fake.PROJECT_ID,
    bootstrapThreadId: fake.threadWithHistory("main", 1).id,
  } as unknown as ServerLifecycleWelcomePayload;
  return {
    ...actual,
    primaryServerWelcomeAtom: Atom.make<ServerLifecycleWelcomePayload | null>(welcome),
  };
});

it("lands on Bots from /, and never opens the server's bootstrap thread", async () => {
  using _environment = installFakeEnvironment([MAIN]);
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  using _auth = { [Symbol.dispose]: () => auth.mockRestore() };
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  const visited: string[] = [];
  using _visits = {
    [Symbol.dispose]: router.subscribe("onResolved", ({ toLocation }) => {
      visited.push(toLocation.pathname);
    }),
  };
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });

  await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/bots");
  expect(visited).not.toEqual([]);
  expect(visited.every((pathname) => pathname.startsWith("/bots"))).toBe(true);
  expect(visited.some((pathname) => pathname.endsWith(`/${MAIN.id}`))).toBe(false);
  expect(document.querySelector("[data-app-sidebar]")).toBeNull();
  expect(screen.getByTestId("snap-shot-coordinator").query()).toBeNull();
});

it("keeps a linked missing project open until the user returns to the mobile roster", async () => {
  using _environment = installFakeEnvironment([MAIN]);
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  using _auth = { [Symbol.dispose]: () => auth.mockRestore() };
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(390, 800);
  const url = `/bots/${ENVIRONMENT_ID}/project-gone`;
  const router = getRouter(createMemoryHistory({ initialEntries: [url] }));
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });

  await expect.element(screen.getByText("Bot not found")).toBeVisible();
  expect(router.state.location.pathname).toBe(url);
  await screen.getByRole("link", { name: "All bots" }).click();
  await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/bots");
});

it("opens an old project import link on agent setup, without the Code project import", async () => {
  using _environment = installFakeEnvironment([MAIN]);
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  using _auth = { [Symbol.dispose]: () => auth.mockRestore() };
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/welcome#projects:${ENVIRONMENT_ID}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });

  await expect.element(screen.getByRole("heading", { name: "Welcome to BotDeck" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/welcome");
  expect(document.getElementById(`projects:${ENVIRONMENT_ID}`)).toBeNull();
  expect(screen.getByRole("button", { name: "Find my projects" }).query()).toBeNull();
});
