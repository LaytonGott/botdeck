import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type MessageId,
  type ModelSelection,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadTranscript,
  type RunId,
  type ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { getClientSettings, mergeEnvironmentSettings } from "~/hooks/useSettings";
import { newMessageId, newThreadId } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { orchestrationEnvironment, threadTitlesRead } from "~/state/orchestration";
import { environmentPresentations } from "~/state/presentation";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "~/state/threads";
import type { Bot } from "../botRoster";
import { defaultBotModel, resolveBotModel } from "../chat/botModel";
import { setMemberThread } from "./roomStore";
import { roomThreadTitle, type StoredRoom } from "./roomTypes";
import { roomFiles } from "./useRooms";

export const ROOM_TURN_TIMEOUT_MS = 10 * 60_000;
export type RoomTurnResult =
  | { readonly kind: "reply"; readonly text: string }
  | {
      readonly kind: "waiting";
      readonly reason: "approval" | "question";
      readonly thread: ScopedThreadRef;
    };
const FailureReason = Schema.Literals([
  "failed",
  "timeout",
  "disconnected",
  "aborted",
  "no-model",
  "no-reply",
]);
export type RoomTurnFailure = typeof FailureReason.Type;

export class RoomTurnError extends Schema.TaggedError<
  RoomTurnError,
  { readonly brand: unique symbol }
>()("RoomTurnError", { reason: FailureReason }) {
  override get message() {
    return this.reason;
  }
}
const isRoomTurnError = Schema.is(RoomTurnError);

interface ThreadEvent {
  runs: ReadonlyArray<Pick<OrchestrationV2Run, "id" | "userMessageId" | "status">>;
  activeRunId: RunId | null;
  hasPendingApprovals: boolean;
  hasPendingUserInput: boolean;
}

export interface RoomTurnDeps {
  /** The bot's one model, resolved as its chat and drawer resolve it; null when none resolves. */
  model(bot: Bot): ModelSelection | null;
  /** Checks the stored thread by ID, including threads outside the shell window. */
  exists(thread: ScopedThreadRef): Promise<boolean>;
  /** Submits one prompt and resolves on acceptance. */
  start(environmentId: EnvironmentId, input: StartThreadTurnInput): Promise<void>;
  /** Interrupts just the identified submission, even if another run is active. */
  interrupt(thread: ScopedThreadRef, messageId: MessageId, runId: RunId | null): Promise<void>;
  /** Emits the current connection immediately and subsequent connection changes. */
  connection(environmentId: EnvironmentId, notify: (connected: boolean) => void): () => void;
  /** Emits current and subsequent thread state, including a completed first observation. */
  observe(thread: ScopedThreadRef, notify: (event: ThreadEvent) => void): () => void;
  /** Reads the transcript after completion. */
  transcript(thread: ScopedThreadRef): Promise<OrchestrationV2ThreadTranscript["items"]>;
  /** Updates the host room file using its serialized writer. */
  update: typeof roomFiles.update;
  /** Allocates a persistent room thread identity. */
  newThreadId: typeof newThreadId;
  /** Allocates the correlation ID for this send. */
  newMessageId: typeof newMessageId;
  /** Supplies the submission timestamp. */
  now(): string;
  /** Schedules one deadline and returns its cancellation function. */
  timer(delay: number, fire: () => void): () => void;
}

export function createRoomTurnDeps(): RoomTurnDeps {
  const options = { reportFailure: false };
  const transcript: RoomTurnDeps["transcript"] = async ({ environmentId, threadId }) => {
    const result = await runAtomCommand(
      appAtomRegistry,
      orchestrationEnvironment.threadTranscript,
      { environmentId, input: { threadId } },
      options,
    );
    if (result._tag !== "Success") throw new RoomTurnError({ reason: "failed" });
    return result.value.items;
  };
  return {
    model(bot) {
      const { environmentId } = bot.ref;
      const providers =
        appAtomRegistry.get(serverEnvironment.providersValueAtom(environmentId)) ??
        EMPTY_SERVER_PROVIDERS;
      const settings = mergeEnvironmentSettings(
        appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId)) ??
          DEFAULT_SERVER_SETTINGS,
        getClientSettings(),
      );
      return resolveBotModel(bot, defaultBotModel(providers, settings), providers, settings);
    },
    newThreadId,
    newMessageId,
    transcript,
    update: roomFiles.update,
    now: () => new Date().toISOString(),
    timer(delay, fire) {
      const id = setTimeout(fire, delay);
      return () => clearTimeout(id);
    },
    async exists(thread) {
      const shell = appAtomRegistry.get(environmentThreadShells.threadShellAtom(thread));
      if (shell) return shell.deletedAt === null;
      const result = await runAtomCommand(
        appAtomRegistry,
        threadTitlesRead,
        { environmentId: thread.environmentId, input: { threadIds: [thread.threadId] } },
        options,
      );
      if (result._tag !== "Success") throw new RoomTurnError({ reason: "failed" });
      return Object.hasOwn(result.value, thread.threadId);
    },
    async start(environmentId, input) {
      const result = await runAtomCommand(
        appAtomRegistry,
        threadEnvironment.startTurn,
        { environmentId, input },
        options,
      );
      if (result._tag !== "Success") throw new RoomTurnError({ reason: "failed" });
    },
    async interrupt(thread, messageId, knownRunId) {
      // Stop may precede the first detail snapshot. A thread-wide interrupt could stop another sender.
      const runId =
        knownRunId ??
        (await transcript(thread)).find(
          ({ item, sourceThreadId }) =>
            sourceThreadId === thread.threadId &&
            item.type === "user_message" &&
            item.messageId === messageId,
        )?.item.runId;
      if (runId)
        await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.interruptTurn,
          { environmentId: thread.environmentId, input: { threadId: thread.threadId, runId } },
          options,
        );
    },
    connection(environmentId, notify) {
      return appAtomRegistry.subscribe(
        environmentPresentations.connectionPhaseAtom(environmentId),
        (phase) => notify(phase === "connected"),
        { immediate: true },
      );
    },
    observe(thread, notify) {
      const event = Atom.make((get) => {
        const shell = get(environmentThreadShells.quietThreadShellAtom(thread));
        const detail = get(environmentThreadDetails.quietThreadAtom(thread));
        return {
          runs: detail?.projection.runs ?? [],
          activeRunId: shell?.runtime?.activeRunId ?? null,
          hasPendingApprovals: shell?.hasPendingApprovals ?? false,
          hasPendingUserInput: shell?.hasPendingUserInput ?? false,
        };
      });
      return appAtomRegistry.subscribe(event, notify, { immediate: true });
    },
  };
}

export async function askRoomMember(
  deps: RoomTurnDeps,
  {
    stored,
    bot,
    prompt,
    signal,
  }: {
    stored: StoredRoom;
    bot: Bot;
    prompt: string;
    signal: AbortSignal;
  },
): Promise<RoomTurnResult> {
  if (signal.aborted) throw new RoomTurnError({ reason: "aborted" });
  const modelSelection = deps.model(bot);
  if (!modelSelection) throw new RoomTurnError({ reason: "no-model" });
  const { environmentId, projectId } = bot.ref;
  const { handle } = bot.manifest;
  const messageId = deps.newMessageId();
  const cancelled = Promise.withResolvers<never>();
  let stopped: RoomTurnError | undefined;
  let accepted: ScopedThreadRef | undefined;
  let runId: RunId | null = null;
  const interrupt = () => {
    if (accepted && (stopped?.reason === "timeout" || stopped?.reason === "aborted")) {
      void deps.interrupt(accepted, messageId, runId).catch(() => {});
    }
  };
  const stop = (reason: RoomTurnFailure) => {
    if (stopped) return;
    stopped = new RoomTurnError({ reason });
    cancelled.reject(stopped);
    interrupt();
  };
  const abort = () => stop("aborted");
  signal.addEventListener("abort", abort);
  const clearDeadline = deps.timer(ROOM_TURN_TIMEOUT_MS, () => stop("timeout"));
  const disconnect = deps.connection(environmentId, (connected) => {
    if (!connected) stop("disconnected");
  });
  let unsubscribe: (() => void) | undefined;

  async function execute(modelSelection: ModelSelection): Promise<RoomTurnResult> {
    if (stopped) throw stopped;
    const saved = stored.room.memberThreads[handle];
    const existing = saved ? { environmentId, threadId: ThreadId.make(saved) } : null;
    const reuse = existing && (await deps.exists(existing));
    if (stopped) throw stopped;
    const thread = reuse ? existing : { environmentId, threadId: deps.newThreadId() };
    const createdAt = deps.now();
    await deps.start(environmentId, {
      threadId: thread.threadId,
      createdAt,
      message: { messageId, text: prompt, role: "user", attachments: [] },
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      dispatchMode: "queue",
      resendAfterSocketLoss: false,
      ...(reuse
        ? {}
        : {
            bootstrap: {
              createThread: {
                projectId,
                title: roomThreadTitle(stored.room.name, handle),
                modelSelection,
                runtimeMode: "full-access",
                interactionMode: "default",
                branch: null,
                worktreePath: null,
                createdAt,
              },
            },
          }),
    });
    accepted = thread;
    interrupt();
    const saveThread = () =>
      deps.update(stored.host, stored.hostCwd, (file) =>
        setMemberThread(file, stored.room.id, handle, thread.threadId),
      );
    const persist = reuse
      ? undefined
      : saveThread()
          .catch(saveThread)
          .catch((error: unknown) => {
            console.warn(
              "Could not save room member thread",
              stored.room.id,
              handle,
              thread.threadId,
              error,
            );
          });
    if (stopped) {
      await persist;
      throw stopped;
    }

    const outcome = Promise.withResolvers<RunId | Extract<RoomTurnResult, { kind: "waiting" }>>();
    unsubscribe = deps.observe(thread, (event) => {
      const run = event.runs.find((r) => r.userMessageId === messageId);
      if (!run) return;
      runId = run.id;
      switch (run.status) {
        case "completed":
          outcome.resolve(run.id);
          return;
        case "failed":
        case "cancelled":
        case "rolled_back":
        case "interrupted":
          outcome.reject(new RoomTurnError({ reason: "failed" }));
          return;
      }
      if (event.activeRunId !== run.id) return;
      if (event.hasPendingApprovals || event.hasPendingUserInput)
        outcome.resolve({
          kind: "waiting",
          reason: event.hasPendingApprovals ? "approval" : "question",
          thread,
        });
    });
    const [result] = await Promise.all([outcome.promise, persist]);
    if (stopped) throw stopped;
    if (typeof result !== "string") return result;
    const rows = await deps.transcript(thread);
    for (let i = rows.length - 1; i >= 0; i--) {
      const { item, sourceThreadId } = rows[i]!;
      if (
        sourceThreadId === thread.threadId &&
        item.runId === result &&
        item.type === "assistant_message" &&
        !item.streaming
      )
        return { kind: "reply", text: item.text };
    }
    throw new RoomTurnError({ reason: "no-reply" });
  }
  try {
    return await Promise.race([cancelled.promise, execute(modelSelection)]);
  } catch (error) {
    throw isRoomTurnError(error) ? error : new RoomTurnError({ reason: "failed" });
  } finally {
    unsubscribe?.();
    disconnect();
    clearDeadline();
    signal.removeEventListener("abort", abort);
  }
}
