import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type RunId,
  type ScopedThreadRef,
} from "@t3tools/contracts";

import { getClientSettings, mergeEnvironmentSettings } from "~/hooks/useSettings";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { filesystemEnvironment } from "~/state/filesystem";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";

import { createRoomTurnDeps, type RoomTurnDeps } from "../../rooms/roomTurn";
import type { SkillInstallFile } from "./skillChecks";
import {
  parseSkillVerdict,
  type SkillCheckFailure,
  skillCheckModel,
  skillCheckPrompt,
  type SkillModelCheck,
} from "./skillModelCheck";

export const SKILL_CHECK_TIMEOUT_MS = 3 * 60_000;

export interface SkillCheckRunDeps extends Pick<
  RoomTurnDeps,
  | "start"
  | "observe"
  | "transcript"
  | "interrupt"
  | "connection"
  | "timer"
  | "newThreadId"
  | "newMessageId"
  | "now"
> {
  /**
   * Whether the threads `start` launches are kept from every tool that changes anything. The check
   * sends untrusted files only to such a thread.
   */
  readonly readOnlyThreads: boolean;
  /** The model the check runs on for the bot's project; null when none is set up. */
  model(environmentId: EnvironmentId, projectId: ProjectId): ModelSelection | null;
  /** The folder as an absolute path on the environment's machine (`~` expanded); null on failure. */
  resolveFolder(environmentId: EnvironmentId, folder: string): Promise<string | null>;
  /** Deletes the check's thread once it is done. */
  remove(thread: ScopedThreadRef): Promise<void>;
  /** A fresh random marker for the prompt's file boundaries. */
  boundary(): string;
}

export interface SkillCheckRequest {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  /**
   * Where the check's thread runs: the skill cache, never a clone, whose own `.claude` settings
   * and hooks the agent would load.
   */
  readonly cwd: string;
  readonly skill: { readonly name: string };
  readonly files: readonly SkillInstallFile[];
  readonly signal: AbortSignal;
}

export type SkillCheckOutcome =
  | { readonly ok: true; readonly check: SkillModelCheck }
  | { readonly ok: false; readonly reason: SkillCheckFailure | "aborted" };

type TurnResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: SkillCheckFailure | "aborted" };

export function createSkillCheckRunDeps(): SkillCheckRunDeps {
  const room = createRoomTurnDeps();
  const options = { reportFailure: false };
  return {
    start: room.start,
    observe: room.observe,
    transcript: room.transcript,
    interrupt: room.interrupt,
    connection: room.connection,
    timer: room.timer,
    newThreadId: room.newThreadId,
    newMessageId: room.newMessageId,
    now: room.now,
    boundary: randomUUID,
    // A Claude thread from a client command preapproves T3's own MCP tools, some of which write
    // (schedule_task); only a read-only sandbox narrows them, and no client command can ask for one.
    readOnlyThreads: false,
    model(environmentId, projectId) {
      const providers =
        appAtomRegistry.get(serverEnvironment.providersValueAtom(environmentId)) ??
        EMPTY_SERVER_PROVIDERS;
      const settings = mergeEnvironmentSettings(
        appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId)) ??
          DEFAULT_SERVER_SETTINGS,
        getClientSettings(),
      );
      return skillCheckModel(providers, settings, projectId);
    },
    async resolveFolder(environmentId, folder) {
      const result = await executeAtomQuery(
        appAtomRegistry,
        filesystemEnvironment.browse({
          environmentId,
          input: { partialPath: `${folder.replace(/[\\/]+$/, "")}/` },
        }),
        { refresh: true, reportFailure: false, reportDefect: false },
      );
      return result._tag === "Success" ? result.value.parentPath : null;
    },
    async remove({ environmentId, threadId }) {
      await runAtomCommand(
        appAtomRegistry,
        threadEnvironment.delete,
        { environmentId, input: { threadId } },
        options,
      );
    },
  };
}

/**
 * Has a cheap model read the skill in a thread of its own, only when that thread can't change
 * anything; the files are in the prompt, so the model needs no tools. A tool request ends the
 * check. The result never waits on the thread's interrupt or delete.
 */
export async function runSkillModelCheck(
  deps: SkillCheckRunDeps,
  request: SkillCheckRequest,
): Promise<SkillCheckOutcome> {
  const { environmentId, projectId, signal } = request;
  if (signal.aborted) return { ok: false, reason: "aborted" };
  if (!deps.readOnlyThreads) return { ok: false, reason: "no-read-only" };
  const model = deps.model(environmentId, projectId);
  if (model === null) return { ok: false, reason: "no-model" };

  const thread: ScopedThreadRef = { environmentId, threadId: deps.newThreadId() };
  const messageId = deps.newMessageId();
  const outcome = Promise.withResolvers<TurnResult>();
  let settled = false;
  const settle = (result: TurnResult) => {
    if (settled) return;
    settled = true;
    outcome.resolve(result);
  };
  const abort = () => settle({ ok: false, reason: "aborted" });
  signal.addEventListener("abort", abort);
  const clearDeadline = deps.timer(SKILL_CHECK_TIMEOUT_MS, () =>
    settle({ ok: false, reason: "timeout" }),
  );
  const disconnect = deps.connection(environmentId, (connected) => {
    if (!connected) settle({ ok: false, reason: "disconnected" });
  });

  let runId: RunId | null = null;
  let unsubscribe: (() => void) | undefined;
  const readReply = async (finished: RunId) => {
    const rows = await deps.transcript(thread);
    for (let index = rows.length - 1; index >= 0; index--) {
      const { item, sourceThreadId } = rows[index]!;
      if (
        sourceThreadId === thread.threadId &&
        item.runId === finished &&
        item.type === "assistant_message" &&
        !item.streaming
      ) {
        return item.text;
      }
    }
    return null;
  };
  const launch = async (): Promise<boolean> => {
    const cwd = await deps.resolveFolder(environmentId, request.cwd).catch(() => null);
    // A lookup that answers after the deadline or a leave must not start the run.
    if (settled) return false;
    if (cwd === null) {
      settle({ ok: false, reason: "failed" });
      return false;
    }
    const createdAt = deps.now();
    const title = `Skill check: ${request.skill.name}`;
    const accepted = await deps
      .start(environmentId, {
        threadId: thread.threadId,
        createdAt,
        message: {
          messageId,
          role: "user",
          text: skillCheckPrompt(request.skill.name, request.files, deps.boundary()),
          attachments: [],
        },
        modelSelection: model,
        runtimeMode: "approval-required",
        interactionMode: "default",
        resendAfterSocketLoss: false,
        bootstrap: {
          createThread: {
            projectId,
            title,
            modelSelection: model,
            runtimeMode: "approval-required",
            interactionMode: "default",
            branch: null,
            worktreePath: cwd,
            createdAt,
          },
        },
      })
      .then(
        () => true,
        () => {
          settle({ ok: false, reason: "failed" });
          return false;
        },
      );
    if (!accepted || settled) return accepted;
    unsubscribe = deps.observe(thread, (event) => {
      const run = event.runs.find((candidate) => candidate.userMessageId === messageId);
      if (!run) return;
      runId = run.id;
      switch (run.status) {
        case "completed":
          void readReply(run.id).then(
            (text) =>
              settle(text === null ? { ok: false, reason: "bad-answer" } : { ok: true, text }),
            () => settle({ ok: false, reason: "failed" }),
          );
          return;
        case "failed":
        case "cancelled":
        case "rolled_back":
        case "interrupted":
          settle({ ok: false, reason: "failed" });
          return;
      }
      if (
        event.activeRunId === run.id &&
        (event.hasPendingApprovals || event.hasPendingUserInput)
      ) {
        settle({ ok: false, reason: "needs-approval" });
      }
    });
    return true;
  };
  const launched = launch().catch(() => {
    settle({ ok: false, reason: "failed" });
    return false;
  });

  const result = await outcome.promise;
  signal.removeEventListener("abort", abort);
  clearDeadline();
  disconnect();
  void launched.then(async (accepted) => {
    unsubscribe?.();
    if (!accepted) return;
    if (!result.ok) await deps.interrupt(thread, messageId, runId).catch(() => {});
    await deps.remove(thread).catch(() => {});
  });

  if (!result.ok) return result;
  const verdict = parseSkillVerdict(result.text);
  if (verdict === null) return { ok: false, reason: "bad-answer" };
  return { ok: true, check: { ...verdict, model: model.model, checkedAt: deps.now() } };
}
