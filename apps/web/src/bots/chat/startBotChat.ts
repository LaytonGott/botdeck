import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import {
  type EnvironmentId,
  type MessageId,
  type ModelSelection,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";

import { botChatTitle } from "../botManifest";
import type { Bot } from "../botRoster";

export function startChatMessage(owner: string) {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Agent prompts stay in English.
  return `Read AGENTS.md and MEMORY.md, then say hello to ${owner || "your person"} in one sentence.`;
}

export const START_CHAT_MESSAGE = startChatMessage("");

export interface StartBotChatIds {
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly createdAt: string;
}

export function buildStartBotChatInput(
  { ref, manifest }: Pick<Bot, "ref" | "manifest">,
  modelSelection: ModelSelection,
  { threadId, messageId, createdAt }: StartBotChatIds,
  text = START_CHAT_MESSAGE,
): { environmentId: EnvironmentId; input: StartThreadTurnInput } {
  return {
    environmentId: ref.environmentId,
    input: {
      threadId,
      createdAt,
      message: { messageId, role: "user", text, attachments: [] },
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      bootstrap: {
        createThread: {
          projectId: ref.projectId,
          title: botChatTitle(manifest.handle),
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          createdAt,
        },
      },
    },
  };
}

export function createSingleFlight<T>(): (key: string, run: () => Promise<T>) => Promise<T> {
  const pending = new Map<string, Promise<T>>();
  return (key, run) => {
    const existing = pending.get(key);
    if (existing) return existing;

    const flight = Promise.resolve()
      .then(run)
      .finally(() => {
        pending.delete(key);
      });
    pending.set(key, flight);
    return flight;
  };
}

export const startBotChatOnce = createSingleFlight<
  { ok: true; chatRef: ScopedThreadRef } | { ok: false; message: string }
>();
