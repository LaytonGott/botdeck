import { RegistryContext } from "@effect/atom-react";
import * as Stream from "effect/Stream";
import { ScheduledTaskId, ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { GTProvider } from "gt-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { initializeI18n } from "../../i18n/initializeI18n";
import { serverEnvironment } from "../../state/server";
import { makeBot, makeScheduledTask } from "../testing/fixtures";
import { routinesQuery, useBotRoutines, type BotRoutinesState } from "./useBotRoutines";

vi.mock("../../state/server", () => ({ serverEnvironment: { scheduledTasksLive: vi.fn() } }));

function expectRoutines(
  bot: ReturnType<typeof makeBot>,
  expected: BotRoutinesState,
  registry?: AtomRegistry.AtomRegistry,
) {
  const observed = vi.fn();
  function Probe() {
    observed(useBotRoutines(bot));
    return null;
  }
  initializeI18n();
  const tree = createElement(GTProvider, { locale: "en", translations: {} }, createElement(Probe));
  renderToStaticMarkup(
    registry ? createElement(RegistryContext.Provider, { value: registry }, tree) : tree,
  );
  expect(observed).toHaveBeenCalledWith(expected);
}

it("lists the bot chat's routines and counts only its enabled tasks", () => {
  const bot = makeBot({ environmentId: "remote" });
  const threadId = bot.chatRef!.threadId;
  const enabled = makeScheduledTask({
    threadId,
    prompt: "[Routine: Morning news] Summarize the headlines.",
    nextRunAt: "2026-12-04T09:00:00.000Z",
  });
  const paused = makeScheduledTask({
    id: ScheduledTaskId.make("paused"),
    threadId,
    enabled: false,
    prompt: "Write a recap.",
  });
  const other = makeScheduledTask({
    id: ScheduledTaskId.make("other"),
    threadId: ThreadId.make("other-chat"),
  });
  vi.mocked(serverEnvironment.scheduledTasksLive).mockReturnValue(
    Atom.make(AsyncResult.success({ tasks: [enabled, other, paused] })),
  );

  expectRoutines(bot, {
    routines: [
      {
        taskId: enabled.id,
        name: "Morning news",
        enabled: true,
        nextRunAt: enabled.nextRunAt,
        schedule: enabled.schedule,
        lastRunStatus: enabled.lastRunStatus,
        lastRunError: null,
        blockedByPolicy: null,
      },
      {
        taskId: paused.id,
        name: paused.title,
        enabled: false,
        nextRunAt: null,
        schedule: paused.schedule,
        lastRunStatus: paused.lastRunStatus,
        lastRunError: null,
        blockedByPolicy: null,
      },
    ],
    enabledCount: 1,
    timeZone: undefined,
    isPending: false,
    error: null,
    refresh: expect.any(Function),
  });
  expect(serverEnvironment.scheduledTasksLive).toHaveBeenCalledWith({
    environmentId: bot.ref.environmentId,
    input: {},
  });
});

it("returns an empty, settled state without subscribing when the bot has no chat", () => {
  const scheduledTasksLive = vi.mocked(serverEnvironment.scheduledTasksLive).mockClear();
  expectRoutines(makeBot({ chat: "none" }), {
    routines: [],
    enabledCount: 0,
    timeZone: undefined,
    isPending: false,
    error: null,
    refresh: expect.any(Function),
  });
  expect(scheduledTasksLive).not.toHaveBeenCalled();
});

it("settles an empty snapshot while the live subscription remains open", () => {
  const live = Atom.make(Stream.concat(Stream.make({ tasks: [] }), Stream.never));
  vi.mocked(serverEnvironment.scheduledTasksLive).mockReturnValue(live);
  expectRoutines(makeBot(), {
    routines: [],
    enabledCount: 0,
    timeZone: undefined,
    isPending: false,
    error: null,
    refresh: expect.any(Function),
  });
});

it("reports an error after ten seconds without a snapshot", () => {
  vi.useFakeTimers();
  const registry = AtomRegistry.make();
  const live = Atom.make(Stream.never);
  vi.mocked(serverEnvironment.scheduledTasksLive).mockReturnValue(live);
  const unmount = registry.mount(routinesQuery(live));
  try {
    const bot = makeBot();
    const initial = {
      routines: [],
      enabledCount: 0,
      timeZone: undefined,
      isPending: true,
      error: null,
      refresh: expect.any(Function),
    };
    expectRoutines(bot, initial, registry);
    vi.advanceTimersByTime(10_000);
    expectRoutines(bot, { ...initial, isPending: false, error: expect.any(String) }, registry);
  } finally {
    unmount();
    registry.dispose();
    vi.useRealTimers();
  }
});
