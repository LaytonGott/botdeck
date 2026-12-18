import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect } from "react";

let shownBotChat: ScopedThreadRef | null = null;

/** The Bot Chat the bots route shows, for keyboard commands that read the URL's thread. */
export function readShownBotChat(): ScopedThreadRef | null {
  return shownBotChat;
}

export function useShownBotChat(threadRef: ScopedThreadRef | null): void {
  const key = threadRef === null ? null : scopedThreadKey(threadRef);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the shown Bot Chat to the app's keyboard commands, which run outside React
  useEffect(() => {
    const ref = key === null ? null : parseScopedThreadKey(key);
    if (ref === null) return;
    shownBotChat = ref;
    return () => {
      if (shownBotChat === ref) shownBotChat = null;
    };
  }, [key]);
}
