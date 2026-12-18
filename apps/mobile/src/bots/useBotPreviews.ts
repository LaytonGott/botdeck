import {
  createBotPreviewStore,
  previewTargetsForBots,
} from "@t3tools/client-runtime/bots/chat-preview";
import type { Bot } from "@t3tools/client-runtime/bots/roster";
import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { useEffect, useSyncExternalStore } from "react";

import { appAtomRegistry } from "../state/atom-registry";
import { orchestrationEnvironment } from "../state/orchestration";
import { useWorkspaceEnvironments } from "../state/workspace";
import { botPreview, mobilePreviewTargets } from "./botPreview.logic";

export type BotPreview = ReturnType<typeof botPreview>;

const store = createBotPreviewStore(async ({ environmentId, threadId }) => {
  const result = await runAtomCommand(
    appAtomRegistry,
    orchestrationEnvironment.threadTranscript,
    { environmentId, input: { threadId } },
    { reportFailure: false },
  );
  return result._tag === "Success" ? result.value : null;
});

/** @public */
export function useBotPreviews(bots: ReadonlyArray<Bot>): ReadonlyMap<string, BotPreview> {
  const environments = useWorkspaceEnvironments();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sync transcript reads with the roster's chat revisions.
  useEffect(() => {
    store.want(mobilePreviewTargets(previewTargetsForBots(bots), environments));
  }, [bots, environments]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const previews = new Map<string, BotPreview>();
  for (const bot of bots) {
    if (!bot.chatRef || !bot.chat) continue;
    const latest = snapshot.get(scopedThreadKey(bot.chatRef));
    if (latest) {
      previews.set(scopedProjectKey(bot.ref), botPreview(latest, bot.chat.latestUserMessageAt));
    }
  }
  return previews;
}
