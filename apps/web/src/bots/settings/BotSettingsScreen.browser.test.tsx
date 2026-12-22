import { syncAppIcon } from "../branding/appIcon";
import { createMemoryHistory } from "@tanstack/react-router";
import {
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ORCHESTRATION_V2_WS_METHODS,
  WS_METHODS,
} from "@t3tools/contracts";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
// The routes load these lazily; loaded with the file, they stay out of the test's time.
import "~/components/AppSidebarLayout";
import "~/components/CommandPalette";

import { refreshArchivedThreadsForEnvironment } from "~/lib/archivedThreadsState";
import { OWNER_NAME_KEY, readOwnerName } from "../newBot/ownerName";
import { AppRoot } from "~/AppRoot";
import * as primaryAuth from "~/environments/primary/auth";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { useEnvironments } from "~/state/environments";
import { getRouter } from "~/router";
import {
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  PROJECT_ID,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { makeScheduledTask } from "../testing/fixtures";

const SCREENSHOTS = import.meta.env.VITE_BOTDECK_SCREENSHOTS === "1";
const SCREENSHOT_DIR = "../../../../../.t3/screenshots/bot-edwb";
const ESCAPE_SCREENSHOT_DIR = "../../../../../.t3/screenshots/bot-0soe";
const MODEL_SCREENSHOT_DIR = "../../../../../.t3/screenshots/model";

const warmRouter = getRouter(createMemoryHistory());
await Promise.all(
  Object.values(warmRouter.routesById).map((route) => warmRouter.loadRouteChunk(route)),
);

vi.mock(import("~/state/environments"), { spy: true });
vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("../../../../../packages/client-runtime/src/connection/driver.ts", async (original) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    original<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

answerRpc(ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot, () =>
  Effect.succeed({ schemaVersion: 1, snapshotSequence: 1, projects: [], threads: [] }),
);
answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
  Stream.concat(
    Stream.make({ tasks: [makeScheduledTask({ projectId: PROJECT_ID })], timeZone: "UTC" }),
    Stream.never,
  ),
);

async function openSettings(path: string, width = 1277, height = 736) {
  const environment = installFakeEnvironment([threadWithHistory("main", 1)]);
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(width, height);
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const screen = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  return {
    router,
    screen,
    [Symbol.asyncDispose]: async () => {
      await screen[Symbol.asyncDispose]();
      auth.mockRestore();
      environment[Symbol.dispose]();
      document.documentElement.classList.remove("dark");
    },
  };
}

const content = () => document.querySelector<HTMLElement>('[data-workspace-area="settings"]')!;
const sidebar = () => document.querySelector<HTMLElement>('[data-workspace-area="settings-nav"]')!;
const background = (element: Element) => getComputedStyle(element).backgroundColor;

async function setTheme(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  await settleThemeForScreenshot();
}

it("groups the sidebar into three short-row groups, on a column apart from the content", async () => {
  await using app = await openSettings("/settings/general");
  const groups = [...document.querySelectorAll("[data-settings-nav-group]")];
  expect(groups.map((group) => [...group.querySelectorAll("a")].map((a) => a.textContent))).toEqual(
    [
      ["General", "Accounts", "Routines"],
      ["Voice", "Appearance"],
      ["Advanced", "About"],
    ],
  );
  const rows = groups.flatMap((group) => [...group.querySelectorAll("a")]);
  for (const row of rows) {
    const { height } = row.getBoundingClientRect();
    expect(height).toBeGreaterThanOrEqual(34);
    expect(height).toBeLessThanOrEqual(38);
    expect(row.querySelector("svg")?.getAttribute("width")).toBe("16");
  }
  // Rows inside a group sit closer than the groups do.
  const [bots, accounts, routines] = groups[0]!.querySelectorAll("a");
  const rowGap = accounts!.getBoundingClientRect().top - bots!.getBoundingClientRect().bottom;
  const groupGap =
    groups[1]!.getBoundingClientRect().top - routines!.getBoundingClientRect().bottom;
  expect(groupGap).toBeGreaterThanOrEqual(rowGap + 8);
  const selected = app.screen.getByRole("link", { name: "General", exact: true });
  await expect.element(selected).toHaveAttribute("aria-current", "page");

  for (const theme of ["light", "dark"] as const) {
    await setTheme(theme);
    expect(background(content()), theme).not.toBe(background(sidebar()));
    const card = content().querySelector('[data-slot="settings-group"]')!;
    expect(background(card), theme).not.toBe(background(content()));
  }
  expect(
    content().querySelector("[data-settings-page-scroll] > *")!.clientWidth,
  ).toBeLessThanOrEqual(728);
});

/** The space between two consecutive links, along the axis the nav runs on. */
function spacing(before: Element, after: Element, axis: "x" | "y") {
  const a = before.getBoundingClientRect();
  const b = after.getBoundingClientRect();
  return axis === "x" ? b.left - a.right : b.top - a.bottom;
}

it.each([390, 767, 768])(
  "keeps the three groups apart and the page unscrolled sideways at %i px",
  async (width) => {
    await using _app = await openSettings("/settings/storage", width, 736);
    const nav = sidebar().querySelector("nav")!;
    const groups = [...nav.querySelectorAll("[data-settings-nav-group]")];
    expect(groups).toHaveLength(3);
    const axis = width < 768 ? "x" : "y";
    for (const group of groups) {
      const links = [...group.querySelectorAll("a")];
      for (let index = 1; index < links.length; index++) {
        const between = spacing(links[index - 1]!, links[index]!, axis);
        const across = spacing(
          groups[0]!.querySelector("a:last-child")!,
          groups[1]!.querySelector("a")!,
          axis,
        );
        expect(across, `${width}: groups vs links`).toBeGreaterThanOrEqual(between + 6);
      }
    }
    expect(
      spacing(groups[1]!.querySelector("a:last-child")!, groups[2]!.querySelector("a")!, axis),
    ).toBeGreaterThanOrEqual(10);
    if (axis === "x") {
      // The row scrolls inside the nav instead of widening the page.
      expect(getComputedStyle(nav).overflowX).toBe("auto");
      expect(nav.scrollWidth).toBeGreaterThan(nav.clientWidth);
    } else {
      expect(nav.scrollWidth).toBeLessThanOrEqual(nav.clientWidth);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(content().scrollWidth).toBeLessThanOrEqual(content().clientWidth);
  },
);

it("lifts only bordered cards in dark, leaving plain layout groups clear", async () => {
  await using app = await openSettings("/settings/providers");
  await setTheme("dark");
  for (const path of ["/settings/providers", "/settings/maintenance"] as const) {
    await app.router.navigate({ to: path });
    await expect.poll(() => app.router.state.location.pathname).toBe(path);
    await expect
      .poll(() => content().querySelectorAll('[data-slot="settings-group"]').length)
      .toBeGreaterThan(0);
    const groups = [...content().querySelectorAll('[data-slot="settings-group"]')];
    const plain = groups.filter((group) => !group.classList.contains("border"));
    const cards = groups.filter((group) => group.classList.contains("border"));
    expect(cards.length, path).toBeGreaterThan(0);
    for (const card of cards) expect(background(card), path).not.toBe(background(content()));
    for (const group of plain) expect(background(group), path).toBe("rgba(0, 0, 0, 0)");
    if (path === "/settings/providers") expect(plain.length).toBeGreaterThan(0);
  }
});

it("steps back from Keybindings once its search box lets go of Escape", async () => {
  await using app = await openSettings("/settings/keybindings");
  const search = app.screen.getByRole("searchbox", { name: "Search keybindings" });
  await search.click();
  await userEvent.keyboard("abc");
  await expect.element(search).toHaveValue("abc");

  // The first Escape only clears the query.
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  expect(app.router.state.location.pathname).toBe("/settings/keybindings");
  expect(document.activeElement).toBe(search.element());

  // The empty box blurs itself and leaves the key to the page.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");
  expect(content().contains(document.activeElement)).toBe(true);
});

it("lists Advanced as rows that open their page in place, with a crumb, Escape and Back to return", async () => {
  await using app = await openSettings("/settings/storage");
  const region = app.screen.getByRole("region", { name: "Advanced", exact: true });
  const rows = region.getByRole("link");
  await expect.element(rows.first()).toBeVisible();
  expect(
    rows.elements().map((row) => row.firstElementChild?.firstElementChild?.textContent),
  ).toEqual(["Keybindings", "Environments", "Sharing & access", "Maintenance", "Labs"]);
  for (const row of rows.elements()) {
    expect(row.hasAttribute("aria-expanded")).toBe(false);
    expect(row.firstElementChild?.lastElementChild?.textContent).not.toBe("");
  }

  await region.getByRole("link", { name: /^Keybindings/ }).click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/keybindings");
  const keybindings = app.screen.getByRole("region", { name: "Keybindings", exact: true });
  await expect
    .element(keybindings.getByRole("heading", { name: "Keybindings", level: 2 }).first())
    .toBeVisible();
  // The page sits in the content column, not inside a card of the list.
  expect(
    content().querySelector('[data-slot="settings-group"] [data-settings-page-scroll]'),
  ).toBeNull();
  expect(
    content().querySelectorAll('[data-slot="settings-group"] [data-slot="settings-group"]'),
  ).toHaveLength(0);
  await expect
    .element(app.screen.getByRole("link", { name: "Advanced", exact: true }).first())
    .toHaveAttribute("aria-current", "page");

  await keybindings.getByRole("link", { name: "Advanced", exact: true }).click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");

  await region.getByRole("link", { name: /^Maintenance/ }).click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/maintenance");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");

  app.router.history.back();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/maintenance");
  app.router.history.back();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");
});

it("steps back from Maintenance on Escape from the empty sidebar search box", async () => {
  await using app = await openSettings("/settings/maintenance");
  const search = app.screen.getByRole("textbox", { name: "Search settings" });
  await search.click();
  expect(document.activeElement).toBe(search.element());

  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");
  await expect
    .element(app.screen.getByRole("region", { name: "Advanced", exact: true }))
    .toBeVisible();
  expect(content().contains(document.activeElement)).toBe(true);
});

it("clears sidebar search on Escape before stepping back on the next Escape", async () => {
  await using app = await openSettings("/settings/maintenance");
  const search = app.screen.getByRole("textbox", { name: "Search settings" });
  await search.click();
  await userEvent.keyboard("abc");
  await expect.element(search).toHaveValue("abc");

  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  expect(document.activeElement).toBe(search.element());
  expect(app.router.state.location.pathname).toBe("/settings/maintenance");

  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");
});

it("updates the archived chat count on General", async () => {
  await using _app = await openSettings("/settings");
  const description = () => document.querySelector("#manage-archived-chats p")?.textContent;
  await expect.poll(description).toContain("None yet");
  for (const [count, label] of [
    [1, "1 archived chat"],
    [3, "3 archived chats"],
    [0, "None yet"],
  ] as const) {
    using _archive = answerRpc(ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot, () =>
      Effect.succeed({
        schemaVersion: 1,
        snapshotSequence: 1,
        projects: [{ id: PROJECT_ID }],
        threads: Array.from({ length: count }, (_, index) => ({
          id: `archived-${index}`,
          projectId: PROJECT_ID,
          lineage: { parentThreadId: null },
        })),
      }),
    );
    refreshArchivedThreadsForEnvironment(ENVIRONMENT_ID);
    await expect.poll(description).toBe(label);
  }
});

/** The page heading and the action at the end of its row. */
function headingRow(name: string) {
  const heading = [...content().querySelectorAll("h2:not(.sr-only)")].find(
    (element) => element.textContent === name,
  )!;
  return { heading: heading.getBoundingClientRect(), row: heading.parentElement! };
}

it("puts New routine at the end of the Routines heading's row, over the first card", async () => {
  await using _app = await openSettings("/settings/scheduled-tasks");
  const task = page.getByText("Daily recap", { exact: true });
  await expect.element(task).toBeVisible();
  const card = task.element().closest('[data-slot="settings-group"]')!.getBoundingClientRect();
  const { heading, row } = headingRow("Routines");
  const button = page.getByRole("button", { name: "New routine" }).element();
  expect(row.contains(button)).toBe(true);
  const box = button.getBoundingClientRect();
  // On the title row, vertically centred on the heading, and right-aligned with the cards.
  expect(Math.abs((box.top + box.bottom) / 2 - (heading.top + heading.bottom) / 2)).toBeLessThan(2);
  expect(box.left).toBeGreaterThan(heading.right);
  expect(Math.abs(box.right - card.right)).toBeLessThanOrEqual(24);
  expect(box.bottom).toBeLessThanOrEqual(card.top);
});

it("names the browser's shortcut limits in a quiet label beside the Keybindings heading", async () => {
  await using _app = await openSettings("/settings/keybindings");
  await expect.element(page.getByRole("searchbox", { name: "Search keybindings" })).toBeVisible();
  const notice = page.getByTestId("browser-keybinding-notice");
  await expect.element(notice).toHaveTextContent("Browser limits");
  await expect
    .element(notice)
    .toHaveAccessibleName(
      "Browser limits. The browser may claim some shortcuts first. The desktop app receives them all.",
    );
  expect(notice.element().querySelector(".lucide-info")).not.toBeNull();
  expect(notice.element().querySelector(".text-warning")).toBeNull();
  expect(headingRow("Keybindings").row.contains(notice.element())).toBe(true);
  // Only once: not also in the search row.
  expect(document.querySelectorAll("[data-testid='browser-keybinding-notice']")).toHaveLength(1);
});

it("describes one machine and groups the unsupported cleanup notice in a card", async () => {
  await using _app = await openSettings("/settings/maintenance");
  await expect.element(page.getByText(/restart on this machine\./)).toBeVisible();
  const notice = page.getByText("Update this machine to use storage cleanup.");
  await expect.element(notice).toBeVisible();
  expect(
    notice.element().closest('[data-slot="settings-group"]')?.classList.contains("border"),
  ).toBe(true);
  // Lined up and sized like a row's description.
  const title = [...content().querySelectorAll('[data-slot="settings-row"] h3')].find(
    (heading) => heading.parentElement?.nextElementSibling?.tagName === "P",
  )!;
  const description = title.parentElement!.nextElementSibling!;
  const textStart =
    notice.element().getBoundingClientRect().left +
    Number.parseFloat(getComputedStyle(notice.element()).paddingLeft);
  expect(textStart).toBeCloseTo(title.getBoundingClientRect().left, 0);
  expect(getComputedStyle(notice.element()).fontSize).toBe(getComputedStyle(description).fontSize);
});

it("shows Keybindings only once and keeps Notifications under General", async () => {
  await using app = await openSettings("/settings/keybindings");
  await expect.element(page.getByRole("searchbox", { name: "Search keybindings" })).toBeVisible();
  const headings = () =>
    Array.from(content().querySelectorAll("h2:not(.sr-only)"), (node) => node.textContent);
  expect(headings().filter((title) => title === "Keybindings")).toHaveLength(1);
  await app.router.navigate({ to: "/settings/general" });
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings");
  expect(headings().filter((title) => title === "Notifications")).toHaveLength(1);
});

it("closes an open popup on Escape without leaving Maintenance", async () => {
  await using app = await openSettings("/settings/maintenance");
  await app.screen.getByRole("combobox", { name: "Background activity profile" }).click();
  const listbox = page.getByRole("listbox");
  await expect.element(listbox).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(listbox).not.toBeInTheDocument();
  expect(app.router.state.location.pathname).toBe("/settings/maintenance");

  // With the popup gone, the next Escape is nobody's and steps back.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");
});

it.runIf(SCREENSHOTS)("screenshots Escape from the sidebar search on Maintenance", async () => {
  await using app = await openSettings("/settings/maintenance");
  for (const theme of ["light", "dark"] as const) {
    await app.router.navigate({ to: "/settings/maintenance" });
    await expect.poll(() => app.router.state.location.pathname).toBe("/settings/maintenance");
    await setTheme(theme);
    const search = app.screen.getByRole("textbox", { name: "Search settings" });
    await search.fill("key");
    await userEvent.keyboard("{Escape}");
    await expect.element(search).toHaveValue("");
    expect(document.activeElement).toBe(search.element());
    await page.screenshot({
      path: `${ESCAPE_SCREENSHOT_DIR}/maintenance-search-focused-${theme}.png`,
    });
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => app.router.state.location.pathname).toBe("/settings/storage");
    await page.screenshot({ path: `${ESCAPE_SCREENSHOT_DIR}/advanced-after-escape-${theme}.png` });
  }
});

it("keeps Diagnostics reachable from Maintenance and from search, without a row of its own", async () => {
  await using app = await openSettings("/settings/storage");
  const region = app.screen.getByRole("region", { name: "Advanced", exact: true });
  await expect.element(region.getByRole("link", { name: /^Maintenance/ })).toBeVisible();
  expect(region.getByRole("link", { name: /^Diagnostics/ }).query()).toBeNull();

  await region.getByRole("link", { name: /^Maintenance/ }).click();
  await app.screen.getByRole("link", { name: "View diagnostics" }).click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/diagnostics");
  await expect
    .element(app.screen.getByRole("heading", { name: "Diagnostics", level: 2 }))
    .toBeVisible();

  await app.router.navigate({ to: "/settings/general" });
  const search = app.screen.getByRole("textbox", { name: "Search settings" });
  // Search's Diagnostics entry lands on the Maintenance row that links to it, as before.
  await search.fill("Diagnostics");
  await app.screen
    .getByRole("navigation")
    .getByRole("link", { name: "Diagnostics", exact: true })
    .click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/maintenance");
  await search.fill("OpenTelemetry");
  await app.screen
    .getByRole("navigation")
    .getByRole("link", { name: "OpenTelemetry export" })
    .click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings/diagnostics");

  for (const [query, path] of [
    ["Keybindings", "/settings/keybindings"],
    ["Background activity", "/settings/maintenance"],
  ] as const) {
    await search.fill(query);
    await app.screen
      .getByRole("navigation")
      .getByRole("link", { name: query, exact: true })
      .click();
    await expect.poll(() => app.router.state.location.pathname).toBe(path);
    await expect
      .element(app.screen.getByRole("link", { name: "Advanced", exact: true }).last())
      .toBeVisible();
  }
});

it("opens old settings links at their General section or retained page", async () => {
  await using app = await openSettings("/settings/worktrees");
  for (const [path, section, target] of [
    ["/settings/worktrees", "General", "new-bots"],
    ["/settings/projects", "General", "new-bots"],
    ["/settings/threads", "General", "new-bots"],
    ["/settings/diffs", "General", "bot-chat"],
    ["/settings/general", "General", "notifications"],
    ["/settings/chat", "General", "bot-chat"],
    ["/settings/general#thread-notifications", "General", "thread-notifications"],
    ["/settings/chat#time-format", "General", "time-format"],
    ["/settings/appearance#language", "General", "language"],
    ["/settings/archived", "Archived chats", null],
    ["/settings/source-control", "Advanced", null],
    ["/settings/browser", "Advanced", null],
    ["/settings/devices", "Advanced", null],
    ["/settings/snap-shot", "Advanced", null],
    ["/settings/beta", "Advanced", null],
    ["/settings/integrations", "Accounts", null],
  ] as const) {
    await app.router.navigate({ href: path });
    await expect.element(page.getByRole("region", { name: section, exact: true })).toBeVisible();
    if (target) {
      await expect.poll(() => document.activeElement?.id, { message: path }).toBe(target);
      expect(app.router.state.location.pathname).toBe("/settings");
    }
    expect(document.querySelector('[data-slot="sidebar"]')).toBeNull();
  }
});

it("finds moved rows from another page and from General", async () => {
  await using app = await openSettings("/settings/providers");
  const search = app.screen.getByRole("textbox", { name: "Search settings" });
  await search.fill("Worktrees");
  await expect
    .element(page.getByRole("status").filter({ hasText: "No settings found" }))
    .toBeVisible();
  for (const [query, name, target] of [
    ["Chat", "Chat", "bot-chat"],
    ["notifications", "Bot notifications", "thread-notifications"],
    ["notifications", "In-app notifications", "in-app-notifications"],
    ["time format", "Time format", "time-format"],
    ["language", "Language", "language"],
    ["archived", "Archived chats", "manage-archived-chats"],
  ] as const) {
    await search.fill(query);
    await page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
    await expect.poll(() => document.activeElement?.id).toBe(target);
    expect(app.router.state.location.pathname).toBe("/settings");
  }
  await page.getByRole("link", { name: "Manage" }).click();
  const archived = page.getByRole("region", { name: "Archived chats", exact: true });
  await expect.element(archived).toBeVisible();
  expect(app.router.state.location.pathname).toBe("/settings/archived");
  await search.fill("archived");
  await page.getByRole("navigation").getByRole("link", { name: "Archived chats" }).click();
  await expect.poll(() => document.activeElement?.id).toBe("manage-archived-chats");
  expect(app.router.state.location.pathname).toBe("/settings");
  await page.getByRole("link", { name: "Manage" }).click();
  await archived.getByRole("link", { name: "General" }).click();
  await expect.poll(() => app.router.state.location.pathname).toBe("/settings");
});

it("restores Your name after reopening the app", async () => {
  localStorage.removeItem(OWNER_NAME_KEY);
  using _cleanup = { [Symbol.dispose]: () => localStorage.removeItem(OWNER_NAME_KEY) };
  const field = () => page.getByRole("textbox", { name: "Your name" });
  {
    await using _app = await openSettings("/settings");
    await expect.element(field()).toHaveValue("");
    await field().fill("  Sam  ");
    await userEvent.keyboard("{Tab}");
    expect(readOwnerName()).toBe("Sam");
  }
  await using _again = await openSettings("/settings");
  await expect.element(field()).toHaveValue("Sam");
  for (const theme of ["light", "dark"] as const) {
    await setTheme(theme);
    await page.screenshot({
      path: `../../../../../.t3/screenshots/bot-y96r/settings-${theme}.png`,
    });
  }
  await field().fill("");
  await userEvent.keyboard("{Enter}");
  expect(readOwnerName()).toBe("");
});

it("keeps the folder under New bots, with no model or effort setting for bots", async () => {
  await using _app = await openSettings("/settings");
  await expect.element(page.getByText("Bots folder", { exact: true })).toBeVisible();
  const newBots = document.getElementById("new-bots")!;
  expect(newBots.textContent).toContain("New bots");
  // Each bot picks its own model and effort in its drawer.
  expect(newBots.textContent).not.toMatch(/Model|Effort/);
  expect(content().textContent).not.toMatch(/model|Effort/i);
  expect(document.getElementById("default-model")).toBeNull();
  for (const theme of ["light", "dark"] as const) {
    await setTheme(theme);
    await page.screenshot({ path: `${MODEL_SCREENSHOT_DIR}/settings-general-${theme}.png` });
  }

  const search = page.getByRole("textbox", { name: "Search settings" });
  await search.fill("default model");
  await expect
    .element(page.getByRole("navigation").getByRole("link", { name: "Default model" }))
    .not.toBeInTheDocument();
  await search.fill("effort");
  await expect
    .element(page.getByRole("navigation").getByRole("link", { name: "Effort display" }))
    .not.toBeInTheDocument();
});

it("shows no effort display on Appearance", async () => {
  await using _app = await openSettings("/settings/appearance");
  await expect.element(page.getByText("Color scheme", { exact: true })).toBeVisible();
  expect(content().textContent).not.toMatch(/Effort/);
});

it("shows the scope controls when a second environment is connected", async () => {
  await using app = await openSettings("/settings/maintenance");
  const disclosure = page.getByRole("button", { name: "Device and folder" });
  await expect.element(page.getByRole("link", { name: "View diagnostics" })).toBeVisible();
  await expect.element(disclosure).not.toBeInTheDocument();
  await expect.element(page.getByText("Applying settings for")).not.toBeInTheDocument();

  const original =
    await vi.importActual<typeof import("~/state/environments")>("~/state/environments");
  using _secondEnvironment = vi.mocked(useEnvironments).mockImplementation(() => {
    const state = original.useEnvironments();
    const primary = state.environments[0]!;
    return {
      ...state,
      environments: [
        primary,
        { ...primary, environmentId: EnvironmentId.make("second"), label: "Second machine" },
      ],
    };
  });
  await app.router.navigate({ to: "/settings/voice" });
  await expect.element(disclosure).toBeVisible();
  await disclosure.click();
  await expect.element(page.getByText("Applying settings for")).toBeVisible();
  await app.router.navigate({ to: "/settings/maintenance" });
  await expect.element(disclosure).toBeVisible();
  await expect.element(page.getByText(/restart on the selected environments/)).toBeVisible();
  await expect
    .element(page.getByText(/Update the selected environments to use storage cleanup/))
    .toBeVisible();
});

it.runIf(SCREENSHOTS)("screenshots the settings pages in both themes", async () => {
  await using app = await openSettings("/settings");
  for (const [name, path, bottom] of [
    ["general", "/settings", false],
    ["general-scrolled", "/settings", true],
    ["archived", "/settings/archived", false],
    ["routines", "/settings/scheduled-tasks", false],
    ["voice-bottom", "/settings/voice", true],
    ["appearance-bottom", "/settings/appearance", true],
    ["advanced-maintenance", "/settings/maintenance", false],
    ["keybindings", "/settings/keybindings", false],
  ] as const) {
    await app.router.navigate({ to: path });
    await expect.poll(() => app.router.state.location.pathname).toBe(path);
    if (name === "archived")
      await expect.element(page.getByText("No archived chats")).toBeVisible();
    if (name === "keybindings")
      await expect
        .element(page.getByRole("heading", { name: "Navigation", exact: true }))
        .toBeVisible();
    if (name === "routines")
      await expect.element(page.getByText("Daily recap", { exact: true })).toBeVisible();
    const scroll = content().querySelector<HTMLElement>("[data-settings-page-scroll]")!;
    scroll.scrollTop = bottom ? scroll.scrollHeight : 0;
    for (const theme of ["light", "dark"] as const) {
      await setTheme(theme);
      await page.screenshot({ path: `${SCREENSHOT_DIR}/settings-${name}-${theme}.png` });
    }
    await setTheme("light");
  }
});

it("changes the app icon in Appearance and restores the saved color on startup", async () => {
  const link = document.createElement("link");
  link.rel = "icon";
  document.head.prepend(link);
  const setAppIcon = vi.fn(async () => {});
  vi.stubGlobal("desktopBridge", { setAppIcon });
  let stop = syncAppIcon();
  try {
    vi.unstubAllGlobals();
    await using _app = await openSettings("/settings/appearance");
    vi.stubGlobal("desktopBridge", { setAppIcon });
    const group = page.getByRole("group", { name: "App icon" });
    await expect
      .element(group.getByRole("button", { name: "Violet" }))
      .toHaveAttribute("aria-pressed", "true");
    for (const name of ["Violet", "Orange", "Blue", "Mint", "Magenta", "Red", "Gold", "Cyan"]) {
      const button = group.getByRole("button", { name, exact: true });
      await button.click();
      await expect.element(button).toHaveAttribute("aria-pressed", "true");
      const color = name.toLowerCase();
      expect(setAppIcon).toHaveBeenLastCalledWith(color);
      expect(link.href).toContain("/botdeck-" + color + ".png");
      expect(group.element().querySelector("img")?.src).toBe(link.href);
      if (SCREENSHOTS && (name === "Violet" || name === "Cyan")) {
        for (const theme of ["light", "dark"] as const) {
          await setTheme(theme);
          await page.screenshot({
            path: `../../../../../.t3/screenshots/bot-tjwg/${color}-${theme}.png`,
          });
        }
      }
    }
    stop();
    setAppIcon.mockClear();
    stop = syncAppIcon();
    expect(setAppIcon).toHaveBeenCalledWith("cyan");
  } finally {
    stop();
    vi.unstubAllGlobals();
    localStorage.removeItem("botdeck:app-icon");
    link.remove();
  }
});
