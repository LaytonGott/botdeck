import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { ACTIVE_NOW_WINDOW_MS, activeNowBots } from "./activeNow.ts";

const nowMs = Date.parse("2026-12-01T12:00:00Z");

function makeBot(lastActivityAt: string | null) {
  return { chat: {}, working: false, lastActivityAt };
}

it("selects bots with chat activity, working first and newest first within each group", () => {
  const newer = makeBot("2026-12-01T11:59:59Z");
  const recent = makeBot("2026-12-01T11:58:31Z");
  const boundary = makeBot(DateTime.formatIso(DateTime.makeUnsafe(nowMs - ACTIVE_NOW_WINDOW_MS)));
  const expired = makeBot("2026-12-01T11:58:29Z");
  const working = { ...expired, working: true };
  const workingNewer = { ...recent, working: true };
  const bots = Object.freeze([
    expired,
    boundary,
    recent,
    working,
    newer,
    workingNewer,
    { ...working, chat: null },
    { ...working, lastActivityAt: "invalid" },
    { ...recent, lastActivityAt: null },
  ]);

  expect(activeNowBots(bots, nowMs)).toEqual([workingNewer, working, newer, recent, boundary]);
  expect(activeNowBots(bots, nowMs, 3)).toEqual([workingNewer, working, newer]);
  expect(activeNowBots(bots, nowMs, 0)).toEqual([]);
});

it("caps the default result at eight and keeps the input order for ties", () => {
  const bot = makeBot("2026-12-01T12:00:00Z");
  const bots = Array.from({ length: 10 }, (_, index) => ({ ...bot, index }));
  expect(activeNowBots(bots, nowMs)).toEqual(bots.slice(0, 8));
});
