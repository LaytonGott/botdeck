import { useNowMinute } from "../../hooks/useNowMinute";
import type { Bot } from "../botRoster";
import { activeNowBots } from "./activeNow";

export function useActiveNowBots(
  bots: ReadonlyArray<Bot>,
): ReadonlyArray<{ bot: Bot; since: string }> {
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  return activeNowBots(bots, nowMs).map((bot) => ({ bot, since: bot.lastActivityAt! }));
}
