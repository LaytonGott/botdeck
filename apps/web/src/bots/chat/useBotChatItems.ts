import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  deriveRunlessWorkStartedAt,
  deriveThreadStructureRuntime,
} from "@t3tools/client-runtime/state/thread-execution";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { useIncrementalTimelineEntries } from "~/hooks/useIncrementalTimelineEntries";
import { derivePhase } from "~/session-logic";
import {
  useQuietThreadProjection,
  useThreadError,
  useThreadHistory,
  useThreadStatus,
  useThreadVisibleTurnItems,
} from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import { toBotChatItems, type BotChatItem } from "./botChatItems";

export interface BotChatItemsState {
  readonly items: ReadonlyArray<BotChatItem>;
  readonly status: "loading" | "ready" | "error";
  readonly working: boolean;
  readonly hasEarlier: boolean;
  loadEarlier(): void;
}

const NO_OPTIMISTIC_MESSAGES = [] as const;
// ChatView only supplies URL overrides for optimistic image handoffs.
const NO_ATTACHMENT_OVERRIDES: ReadonlyMap<string, string> = new Map();

export function useBotChatItems(chatRef: ScopedThreadRef): BotChatItemsState {
  const visibleTurnItems = useThreadVisibleTurnItems(chatRef);
  const projection = useQuietThreadProjection(chatRef)?.projection;
  const status = useThreadStatus(chatRef);
  const error = useThreadError(chatRef);
  const history = useThreadHistory(chatRef);
  const loadEarlierHistory = useAtomCommand(threadEnvironment.loadEarlierHistory, {
    label: "load earlier thread history",
    reportFailure: false,
  });
  const entries = useIncrementalTimelineEntries(scopedThreadKey(chatRef), {
    visibleTurnItems,
    optimisticMessages: NO_OPTIMISTIC_MESSAGES,
    attachmentUrlById: NO_ATTACHMENT_OVERRIDES,
    ...(projection && {
      attempts: projection.attempts,
      nodes: projection.nodes,
      plans: projection.plans,
    }),
  });
  return {
    items: toBotChatItems(entries),
    status: error ? "error" : !projection || status === "empty" ? "loading" : "ready",
    working:
      projection !== undefined &&
      (derivePhase(deriveThreadStructureRuntime(projection)) === "running" ||
        deriveRunlessWorkStartedAt(projection) !== null),
    hasEarlier: history.hasMoreHistory,
    loadEarlier() {
      if (!history.hasMoreHistory || history.loading) return;
      void loadEarlierHistory({
        environmentId: chatRef.environmentId,
        input: { threadId: chatRef.threadId },
      });
    },
  };
}
