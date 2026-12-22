import { EnvironmentId, ScheduledTaskId, ThreadId, type ScheduledTask } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { m } from "~/i18n/messages";

import { fakeTimers, render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { makeBot, makeScheduledTask } from "../testing/fixtures";
import { ChatLookupHarness, chatLookups } from "../chat/chatLookupFixture";
import { RoutinesCard } from "./RoutinesCard";
import { routineScheduleCompactLabel, routineScheduleLabel } from "./routineSchedule";

type TasksResult = AsyncResult.AsyncResult<{ tasks: ReadonlyArray<ScheduledTask> }, unknown>;

const NOW = new Date("2026-12-04T10:00:00.000Z");
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-82j3/routines";

const state = vi.hoisted(() => ({
  result: null as unknown,
  atom: null as unknown,
  loads: 0,
  toggle: vi.fn(),
  run: vi.fn(),
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      scheduledTasksLive: (() => state.atom) as never,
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
}));
vi.mock(import("~/state/use-atom-command"), async (original) => {
  const { serverEnvironment } = await import("~/state/server");
  return {
    ...(await original()),
    useAtomCommand: ((command: unknown) =>
      command === serverEnvironment.setScheduledTaskEnabled ? state.toggle : state.run) as never,
  };
});
vi.mock(import("~/state/orchestration"), async (original) =>
  (await import("../chat/chatLookupFixture")).withFakeArchive(await original()),
);
vi.mock(import("~/state/threads"), async (original) =>
  (await import("../chat/chatLookupFixture")).withFakeOlderSettledSearch(await original()),
);
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: () => vi.fn(),
}));

const SCOUT = makeBot({
  handle: "scout",
  name: "Scout",
  manifest: { avatar: { shape: "circle", color: "violet" } },
});
const CHAT_THREAD = SCOUT.chatRef!.threadId;
const NO_CHAT = makeBot({ handle: "quiet", name: "Quiet", chat: "none" });
const LOOKUP_FAILED: Bot = { ...NO_CHAT, chatLookup: "failed" };
const WEEKLY = { type: "interval", everyMs: 7 * 24 * 60 * 60 * 1000 } as const;

function routine(index: number, overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  return makeScheduledTask({
    id: ScheduledTaskId.make(`task-${index}`),
    title: `task ${index}`,
    prompt: `[Routine: Routine ${index}] Do the thing.`,
    threadId: CHAT_THREAD,
    ...overrides,
  });
}

const RECAP = makeScheduledTask({
  title: "recap task",
  prompt: "[Routine: Daily recap] Write a 3-line recap.",
  threadId: CHAT_THREAD,
});
const ELSEWHERE = makeScheduledTask({
  id: ScheduledTaskId.make("task-elsewhere"),
  title: "Elsewhere",
  prompt: "[Routine: Other thread routine] Not ours.",
  threadId: ThreadId.make("thread-other"),
});

function tasks(...list: ReadonlyArray<ScheduledTask>): TasksResult {
  return AsyncResult.success({ tasks: list });
}

function scoped(result: TasksResult): Disposable {
  state.result = result;
  state.loads = 0;
  // A fresh derived atom per test stands in for the live query; a refresh re-reads `state.result`.
  state.atom = Atom.make(() => {
    state.loads += 1;
    return state.result as TasksResult;
  });
  state.toggle.mockReset().mockResolvedValue({ _tag: "Success" });
  state.run.mockReset().mockResolvedValue({ _tag: "Success" });
  return { [Symbol.dispose]: () => void (state.result = null) };
}

/** The details panel's 320 px column, with its 16 px gutter. */
function column(): HTMLElement {
  const container = document.createElement("div");
  container.className = "h-dvh w-80 bg-background p-4 text-foreground";
  return container;
}

function renderCard(bot: Bot = SCOUT) {
  return render(<RoutinesCard bot={bot} />, { container: column() });
}

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // Theme colors transition; a capture mid-way shows neither theme. Skeletons loop forever.
      const transitions = document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition);
      await Promise.all(transitions.map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("RoutinesCard", () => {
  it("lists the bot chat's routine as one row: its name and schedule", async () => {
    using _state = scoped(tasks(RECAP, ELSEWHERE));
    await using screen = await renderCard();

    const card = screen.getByRole("region", { name: "Routines" });
    await expect.element(card).toBeVisible();
    const row = card.getByTestId("bot-routine-row");
    await expect.element(row.getByText("Daily recap", { exact: true })).toBeVisible();
    await expect.element(card.getByText("recap task")).not.toBeInTheDocument();
    const label = screen.getByRole("heading", { name: "Routines" }).element();
    expect(card.element().contains(label)).toBe(false);
    expect(label.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      card.element().getBoundingClientRect().top,
    );
    const schedule = routineScheduleLabel(RECAP.schedule, "locale", undefined, RECAP.nextRunAt, m);
    expect(schedule).toMatch(/^Every day at /);
    const short = routineScheduleCompactLabel(
      RECAP.schedule,
      "locale",
      undefined,
      RECAP.nextRunAt,
      m,
    );
    expect(short).toMatch(/^Daily /);
    // The row gives the short form; its name for screen readers keeps the full one.
    await expect.element(row.getByText(short, { exact: true })).toBeVisible();
    await expect.element(row).toHaveAccessibleName(`Daily recap, ${schedule}`);
    await expect.element(card.getByText("Other thread routine")).not.toBeInTheDocument();
    // No switch and no routine text box on the page: both sit behind the row and Add.
    await expect.element(card.getByRole("switch")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  });

  it("pauses and runs a routine from its row's menu", async () => {
    using _state = scoped(tasks(RECAP));
    await using screen = await renderCard();

    await screen.getByTestId("bot-routine-row").click();
    await page.getByRole("menuitem", { name: "Pause" }).click();
    await vi.waitFor(() =>
      expect(state.toggle).toHaveBeenCalledWith({
        environmentId: SCOUT.ref.environmentId,
        input: { id: RECAP.id, enabled: false },
      }),
    );
    await screen.getByTestId("bot-routine-row").click();
    await page.getByRole("menuitem", { name: "Run now" }).click();
    await vi.waitFor(() =>
      expect(state.run).toHaveBeenCalledWith({
        environmentId: SCOUT.ref.environmentId,
        input: { id: RECAP.id },
      }),
    );
  });

  it.each([
    {
      name: "a failed run, with its error",
      task: { lastRunStatus: "failed", lastRunError: "The chat was archived." },
      status: "Last run failed: The chat was archived.",
      alert: true,
    },
    {
      name: "a failed run without an error",
      task: { lastRunStatus: "failed", lastRunError: null },
      status: "Last run failed",
      alert: true,
    },
    {
      name: "an active run",
      task: { lastRunStatus: "running" },
      status: "Running now",
      alert: false,
    },
    {
      name: "a policy block, over a failed run",
      task: {
        lastRunStatus: "failed",
        lastRunError: "Boom",
        blockedByPolicy: "Acme turns off scheduled runs.",
      },
      status: "Acme turns off scheduled runs.",
      alert: true,
    },
    { name: "a paused routine", task: { enabled: false }, status: "Paused", alert: false },
  ] as const)(
    "shows the full schedule and $name in the row's menu",
    async ({ task, status, alert }) => {
      using _state = scoped(tasks({ ...RECAP, ...task }));
      await using screen = await renderCard();

      await screen.getByTestId("bot-routine-row").click();
      const menuStatus = page.getByTestId("bot-routine-menu-status");
      await expect.element(menuStatus).toBeVisible();
      const lines = [...menuStatus.element().children];
      expect(lines.map((line) => line.textContent)).toEqual([
        routineScheduleLabel(RECAP.schedule, "locale", undefined, RECAP.nextRunAt, m),
        status,
      ]);
      expect(lines[1]!.className.includes("text-destructive-foreground")).toBe(alert);
      await expect.element(page.getByRole("menuitem", { name: "Edit routine" })).toBeVisible();
    },
  );

  it("shows only the full schedule in the menu of a routine that runs fine", async () => {
    using _state = scoped(tasks({ ...RECAP, lastRunStatus: "succeeded" }));
    await using screen = await renderCard();

    await screen.getByTestId("bot-routine-row").click();
    const menuStatus = page.getByTestId("bot-routine-menu-status");
    await expect.element(menuStatus).toBeVisible();
    expect(menuStatus.element().children).toHaveLength(1);
    await screenshotBothThemes("menu-status");
  });

  it("keeps the name whole and cuts the schedule first in a narrow row", async () => {
    using _state = scoped(
      tasks(
        routine(1, {
          prompt: "[Routine: Morning source check] Go.",
          schedule: { type: "fixed_time", timeOfDay: "08:00", weekdays: [1, 2, 3, 4, 5] },
        }),
      ),
    );
    await page.viewport(320, 400);
    await using screen = await render(<RoutinesCard bot={SCOUT} />, {
      container: Object.assign(document.createElement("div"), {
        className: "h-dvh w-60 bg-background p-4 text-foreground",
      }),
    });

    const name = screen.getByText("Morning source check", { exact: true }).element() as HTMLElement;
    await expect.element(page.elementLocator(name)).toBeVisible();
    const row = screen.getByTestId("bot-routine-row").element();
    const schedule = row.lastElementChild as HTMLElement;
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    expect(schedule.scrollWidth).toBeGreaterThan(schedule.clientWidth);
  });

  it("says Paused for a routine that is off, and offers Resume", async () => {
    using _state = scoped(tasks({ ...RECAP, enabled: false }));
    await using screen = await renderCard();

    await expect.element(screen.getByTestId("bot-routine-row").getByText("Paused")).toBeVisible();
    await screen.getByTestId("bot-routine-row").click();
    await page.getByRole("menuitem", { name: "Resume" }).click();
    await vi.waitFor(() =>
      expect(state.toggle).toHaveBeenCalledWith({
        environmentId: SCOUT.ref.environmentId,
        input: { id: RECAP.id, enabled: true },
      }),
    );
  });

  it("shows skeleton rows while the routines load", async () => {
    using _state = scoped(AsyncResult.initial(true));
    await using screen = await renderCard();

    await expect.element(screen.getByRole("status", { name: "Loading routines" })).toBeVisible();
    const rows = screen.container.querySelectorAll("[data-routine-skeleton-row]");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.querySelectorAll("[data-slot=skeleton]")).toHaveLength(2);
    }
    await expect.element(screen.getByText("No routines yet")).not.toBeInTheDocument();
  });

  it("shows an error with Retry that reloads the routines", async () => {
    using _state = scoped(AsyncResult.failure(Cause.fail(new Error("Connection lost"))));
    await using screen = await renderCard();

    await expect
      .element(screen.getByRole("alert").getByText("Could not load routines"))
      .toBeVisible();
    const loadsBefore = state.loads;
    state.result = tasks(RECAP);
    await screen.getByRole("button", { name: "Retry" }).click();

    await expect.element(screen.getByText("Daily recap", { exact: true })).toBeVisible();
    expect(state.loads).toBeGreaterThan(loadsBefore);
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  });

  it("opens the routine composer in a dialog from Add", async () => {
    using _state = scoped(tasks(ELSEWHERE));
    await using screen = await renderCard();

    await expect.element(screen.getByText("No routines yet")).toBeVisible();
    await expect
      .element(screen.getByText("Add one to have Scout do something on a schedule."))
      .toBeVisible();
    await screen.getByRole("button", { name: "Add a routine" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a routine" });
    await expect.element(dialog).toBeVisible();
    await expect
      .element(
        dialog.getByText(
          'Ask Scout to set one up, for example: "Every day at 9pm, write a recap."',
        ),
      )
      .toBeVisible();
    await expect.element(dialog.getByPlaceholder("Describe a routine for Scout…")).toBeVisible();
  });

  it("asks for a chat first when the bot has none", async () => {
    using _state = scoped(tasks(RECAP));
    await using screen = await renderCard(NO_CHAT);

    await expect.element(screen.getByText("Start a chat first")).toBeVisible();
    await expect.element(screen.getByText("Daily recap")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button")).not.toBeInTheDocument();

    await screen.rerender(<RoutinesCard bot={makeBot({ handle: "quiet", name: "Quiet" })} />);
    await expect.element(screen.getByRole("button", { name: "Add a routine" })).toBeVisible();
  });

  it("reports a failed chat lookup with Retry instead of asking for a chat", async () => {
    using _state = scoped(tasks(RECAP));
    await using screen = await renderCard(LOOKUP_FAILED);

    await expect
      .element(screen.getByRole("alert").getByText("Could not check for this bot's chat."))
      .toBeVisible();
    await expect.element(screen.getByText("Start a chat first")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  it.each(["archive", "search"] as const)(
    "recovers the same bot's routines with Retry after the %s lookup fails",
    async (lookup) => {
      using _state = scoped(tasks(RECAP));
      chatLookups.reset();
      if (lookup === "archive") chatLookups.archiveFails = true;
      else chatLookups.searchFails = true;
      // Its own environment, so neither case reads lookups the other already settled.
      const bot = {
        ...SCOUT,
        ref: { ...SCOUT.ref, environmentId: EnvironmentId.make(`env-retry-${lookup}`) },
      };
      await using screen = await render(
        <ChatLookupHarness bot={bot}>{(bot) => <RoutinesCard bot={bot} />}</ChatLookupHarness>,
        { container: column() },
      );

      const alert = screen.getByRole("alert");
      await expect.element(alert.getByText("Could not check for this bot's chat.")).toBeVisible();
      chatLookups.reset();
      await screen.getByRole("button", { name: "Retry" }).click();

      await expect.element(alert).not.toBeInTheDocument();
      await expect.element(screen.getByTestId("bot-routine-row")).toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Add a routine" })).toBeVisible();
    },
  );

  it("words a weekly routine as weekly", async () => {
    using _state = scoped(tasks(routine(1, { schedule: WEEKLY })));
    await using screen = await renderCard();

    await expect
      .element(screen.getByTestId("bot-routine-row").getByText("Weekly", { exact: true }))
      .toBeVisible();
    expect(screen.container.textContent).not.toContain("10080");
  });

  it("truncates a 120-character routine name inside a 320 px column", async () => {
    const longName = "A".repeat(40) + " " + "B".repeat(39) + " " + "C".repeat(39);
    expect(longName).toHaveLength(120);
    using _state = scoped(tasks(routine(1, { prompt: `[Routine: ${longName}] Go.` })));
    await page.viewport(320, 400);
    await using screen = await renderCard();

    const name = screen.getByText(longName, { exact: true });
    await expect.element(name).toBeVisible();
    const nameElement = name.element() as HTMLElement;
    expect(nameElement.scrollWidth).toBeGreaterThan(nameElement.clientWidth);
    const card = screen.container.querySelector("section")!;
    expect(card.getBoundingClientRect().right).toBeLessThanOrEqual(320);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });

  it.each([
    {
      name: "three-routines",
      result: tasks(
        RECAP,
        routine(2, {
          prompt: "[Routine: Morning headlines] Summarize.",
          schedule: { type: "fixed_time", timeOfDay: "08:00" },
          nextRunAt: "2026-12-05T08:00:00.000Z",
        }),
        routine(3, {
          prompt: "[Routine: Weekly inbox sweep] Tidy.",
          enabled: false,
          schedule: WEEKLY,
        }),
      ),
    },
    {
      name: "two-routines",
      result: tasks(
        routine(1, {
          prompt: "[Routine: Morning source check] Go.",
          schedule: { type: "fixed_time", timeOfDay: "08:00", weekdays: [1, 2, 3, 4, 5] },
        }),
        routine(2, {
          prompt: "[Routine: Friday wrap-up] Go.",
          schedule: { type: "fixed_time", timeOfDay: "17:00", weekdays: [5] },
        }),
      ),
    },
    { name: "empty", result: tasks() },
    { name: "loading", result: AsyncResult.initial(true) as TasksResult },
  ])("fits a 320 px column: $name", async ({ name, result }) => {
    using _timers = fakeTimers({ now: NOW });
    using _state = scoped(result);
    await page.viewport(320, 360);
    await using screen = await renderCard();

    const card = screen.container.querySelector("section")!;
    await expect.element(page.elementLocator(card)).toBeVisible();
    expect(card.className).toContain("rounded-[18px]");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    await screenshotBothThemes(name);
  });
});
