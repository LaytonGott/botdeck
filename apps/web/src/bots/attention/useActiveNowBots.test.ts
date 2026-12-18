import { createElement, useSyncExternalStore } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import type { Bot } from "../botRoster";
import { makeBot } from "../testing/fixtures";
import { useActiveNowBots } from "./useActiveNowBots";

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useSyncExternalStore: vi.fn(react.useSyncExternalStore) };
});

function subscribeConsumer(bots: ReadonlyArray<Bot>) {
  const observed = vi.fn();
  function Consumer() {
    observed(useActiveNowBots(bots));
    return null;
  }
  const render = () => renderToStaticMarkup(createElement(Consumer));
  render();
  // Server rendering reads the snapshot. Attach the subscription a client render would mount.
  const [subscribe] = vi.mocked(useSyncExternalStore).mock.lastCall!;
  return { observed, [Symbol.dispose]: subscribe(render) };
}

it("expires activity on the shared minute tick for both consumers", () => {
  const since = "2026-12-01T11:59:29Z";
  const bot = makeBot({ lastActivityAt: since });
  vi.useFakeTimers({ now: new Date("2026-12-01T12:00:00Z") });
  try {
    using first = subscribeConsumer([bot]);
    using second = subscribeConsumer([bot]);
    expect(first.observed).toHaveBeenLastCalledWith([{ bot, since }]);
    expect(second.observed).toHaveBeenLastCalledWith([{ bot, since }]);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(60_000);
    expect(first.observed).toHaveBeenLastCalledWith([]);
    expect(second.observed).toHaveBeenLastCalledWith([]);
    expect(vi.getTimerCount()).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});
