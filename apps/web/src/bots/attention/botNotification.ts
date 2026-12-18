import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { AtomRegistry } from "effect/reactivity";
import { msg } from "gt-react";

import { m, type MessageResolver } from "~/i18n/messages";
import { orchestrationEnvironment } from "../../state/orchestration";
import { previewLine, userMentionBody } from "../preview/botChatPreview";

export function isRoomThreadTitle(title: string): boolean {
  return /^Group .+ @[a-z0-9-]+$/.test(title);
}

export function botHandleFromChatTitle(title: string): string | null {
  return /^Bot Chat @([a-z0-9-]+)$/.exec(title)?.[1] ?? null;
}

export interface BotNotificationCopy {
  readonly title: string;
  readonly body: string;
}

export function botNotificationCopy(
  input: {
    threadTitle: string;
    kind: "input" | "completion";
    fallbackTitle: string;
    latestText: string | null;
  },
  resolve: MessageResolver = m,
): BotNotificationCopy | null {
  const handle = botHandleFromChatTitle(input.threadTitle);
  if (handle === null) return null;
  const mentionBody =
    input.kind === "completion" && input.latestText !== null
      ? userMentionBody(input.latestText)
      : null;
  if (input.kind === "input" || mentionBody !== null) {
    return {
      title: resolve(msg`Your turn: @${{ handle }}`),
      body:
        mentionBody === null
          ? input.fallbackTitle
          : Array.from(
              mentionBody ||
                (input.latestText === null
                  ? input.fallbackTitle
                  : previewLine(input.latestText, 140)),
            )
              .slice(0, 140)
              .join(""),
    };
  }
  return {
    title: resolve(msg`@${{ handle }} replied`),
    body: input.latestText === null ? input.fallbackTitle : previewLine(input.latestText, 140),
  };
}

export function botCopyForThread(
  registry: AtomRegistry.AtomRegistry,
  thread: EnvironmentThreadShell,
  kind: "input" | "completion",
  fallbackTitle: string,
): BotNotificationCopy | Promise<BotNotificationCopy | null> | null {
  const { environmentId, id: threadId, title: threadTitle } = thread;
  const copy = (latestText: string | null) =>
    botNotificationCopy({ threadTitle, kind, fallbackTitle, latestText });
  if (kind === "input" || !thread.latestRun) return copy(null);
  if (botHandleFromChatTitle(threadTitle) === null) return null;
  const { runId } = thread.latestRun;
  return runAtomCommand(
    registry,
    orchestrationEnvironment.threadTranscript,
    {
      environmentId,
      input: { threadId },
    },
    { reportFailure: false },
  ).then((result) => {
    if (result._tag === "Success") {
      for (let i = result.value.items.length - 1; i >= 0; i--) {
        const { item, sourceThreadId } = result.value.items[i]!;
        if (
          sourceThreadId === threadId &&
          item.runId === runId &&
          item.type === "assistant_message" &&
          !item.streaming
        ) {
          return copy(item.text);
        }
      }
    }
    return copy(null);
  });
}
