import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useSyncExternalStore } from "react";

import type { Bot } from "../botRoster";
import { botPreviewStore } from "../preview/useBotChatPreviews";
import { botNeedsYou, type NeedsYouReason } from "./needsYou";

export function useBotNeedsYou(bot: Bot): { readonly reason: NeedsYouReason | null } {
  const previews = useSyncExternalStore(botPreviewStore.subscribe, botPreviewStore.getSnapshot);
  const latest = bot.chatRef ? previews.get(scopedThreadKey(bot.chatRef)) : null;
  return { reason: botNeedsYou({ chat: bot.chat, latest: latest ?? null }) };
}
