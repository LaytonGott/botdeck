import type { MessageId, ModelSelection, ScopedThreadRef } from "@t3tools/contracts";
import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";

import type { Bot } from "../botRoster";

const ROUTINE_REQUEST_PREFIX = "Set up this routine: ";
const ROUTINE_REQUEST_MAX_CHARS = 1_000;

export function routineRequestText(text: string): string | null {
  const body = text.replace(/\s+/g, " ").trim().slice(0, ROUTINE_REQUEST_MAX_CHARS).trim();
  return body === "" ? null : ROUTINE_REQUEST_PREFIX + body;
}

export function buildRoutineRequestInput(
  chatRef: ScopedThreadRef,
  text: string,
  ids: { messageId: MessageId; createdAt: string },
  modelSelection: ModelSelection,
): { environmentId: ScopedThreadRef["environmentId"]; input: StartThreadTurnInput } {
  return {
    environmentId: chatRef.environmentId,
    input: {
      threadId: chatRef.threadId,
      message: { messageId: ids.messageId, role: "user", text, attachments: [] },
      // The bot's chat always runs on the bot's model and effort.
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      dispatchMode: "queue",
      createdAt: ids.createdAt,
    },
  };
}

export type RoutineRequestResult =
  | { readonly status: "sent" }
  | { readonly status: "empty" }
  | { readonly status: "no-chat" }
  | { readonly status: "no-model" }
  | { readonly status: "failed"; readonly error: unknown };

export interface RoutineRequestDeps {
  /** The bot's model, sent with the request; without one nothing is sent. */
  readonly modelSelection: ModelSelection | null;
  readonly send: (request: ReturnType<typeof buildRoutineRequestInput>) => Promise<void>;
  readonly newIds: () => { messageId: MessageId; createdAt: string };
}

export async function requestRoutine(
  bot: Pick<Bot, "chatRef">,
  text: string,
  deps: RoutineRequestDeps,
): Promise<RoutineRequestResult> {
  if (bot.chatRef === null) return { status: "no-chat" };
  const requestText = routineRequestText(text);
  if (requestText === null) return { status: "empty" };
  if (deps.modelSelection === null) return { status: "no-model" };
  try {
    await deps.send(
      buildRoutineRequestInput(bot.chatRef, requestText, deps.newIds(), deps.modelSelection),
    );
    return { status: "sent" };
  } catch (error) {
    return { status: "failed", error };
  }
}
