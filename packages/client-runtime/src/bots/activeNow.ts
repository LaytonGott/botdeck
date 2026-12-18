export const ACTIVE_NOW_WINDOW_MS = 90_000;

export function activeNowBots<
  T extends {
    readonly working: boolean;
    readonly lastActivityAt: string | null;
    readonly chat: object | null;
  },
>(bots: ReadonlyArray<T>, nowMs: number, max = 8): T[] {
  const active: Array<{ bot: T; activityMs: number }> = [];
  for (const bot of bots) {
    if (bot.chat === null || bot.lastActivityAt === null) continue;
    const activityMs = Date.parse(bot.lastActivityAt);
    if (
      Number.isFinite(activityMs) &&
      (bot.working || activityMs >= nowMs - ACTIVE_NOW_WINDOW_MS)
    ) {
      active.push({ bot, activityMs });
    }
  }
  active.sort(
    (a, b) => Number(b.bot.working) - Number(a.bot.working) || b.activityMs - a.activityMs,
  );
  return active.slice(0, Math.max(0, max)).map(({ bot }) => bot);
}
