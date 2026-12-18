import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { useEffect, useSyncExternalStore } from "react";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { orchestrationEnvironment } from "../../state/orchestration";
import type { Bot } from "../botRoster";
import {
  createBotPreviewStore,
  previewTargetsForBots,
  type BotChatPreview,
} from "./botChatPreview";

export const botPreviewStore = createBotPreviewStore(async ({ environmentId, threadId }) => {
  const result = await runAtomCommand(
    appAtomRegistry,
    orchestrationEnvironment.threadTranscript,
    { environmentId, input: { threadId } },
    { reportFailure: false },
  );
  return result._tag === "Success" ? result.value : null;
});

// Importer lands with bot-1gx.7 (roster rows); @public keeps knip quiet until then.
/** @public */
export function useBotChatPreviews(
  bots: ReadonlyArray<Bot>,
): ReadonlyMap<string, BotChatPreview | null> {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sync the external preview cache with the bots on screen.
  useEffect(() => {
    botPreviewStore.want(previewTargetsForBots(bots));
  }, [bots]);

  return useSyncExternalStore(botPreviewStore.subscribe, botPreviewStore.getSnapshot);
}
