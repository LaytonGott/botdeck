import type { ScheduledTask } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useMessages } from "gt-react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import type { Bot } from "../botRoster";
import { enabledRoutineCount, routineName } from "../botRoutines";

export interface BotRoutine {
  readonly taskId: ScheduledTask["id"];
  readonly name: string;
  readonly enabled: boolean;
  readonly nextRunAt: string | null;
  readonly schedule: ScheduledTask["schedule"];
  readonly lastRunStatus: ScheduledTask["lastRunStatus"];
  readonly lastRunError: string | null;
  /** Why the server will not run it, whatever `enabled` says. */
  readonly blockedByPolicy: string | null;
}

export interface BotRoutinesState {
  readonly routines: ReadonlyArray<BotRoutine>;
  readonly enabledCount: number;
  /** The zone the server reads schedules in. */
  readonly timeZone: string | undefined;
  readonly isPending: boolean;
  readonly error: unknown;
  readonly refresh: () => void;
}

export const routinesQuery = Atom.family(
  (live: ReturnType<typeof serverEnvironment.scheduledTasksLive>) =>
    Atom.transform(live, (get) => {
      const result = get(live);
      if (AsyncResult.isInitial(result)) {
        const timeout = setTimeout(
          () => get.setSelf(AsyncResult.fail(new Error("Timed out loading routines"))),
          10_000,
        );
        get.addFinalizer(() => clearTimeout(timeout));
      }
      return result;
    }),
);

export function useBotRoutines(bot: Pick<Bot, "ref" | "chatRef">): BotRoutinesState {
  const threadId = bot.chatRef?.threadId;
  const query = useEnvironmentQuery(
    threadId === undefined
      ? null
      : routinesQuery(
          serverEnvironment.scheduledTasksLive({ environmentId: bot.ref.environmentId, input: {} }),
        ),
    useMessages(),
  );
  const tasks = query.data?.tasks ?? [];
  return {
    routines: tasks
      .filter((task) => task.threadId === threadId)
      .map((task) => ({
        taskId: task.id,
        name: routineName(task),
        enabled: task.enabled,
        nextRunAt: task.nextRunAt,
        schedule: task.schedule,
        lastRunStatus: task.lastRunStatus,
        lastRunError: task.lastRunError,
        blockedByPolicy: task.blockedByPolicy ?? null,
      })),
    enabledCount: enabledRoutineCount(tasks, threadId),
    timeZone: query.data?.timeZone,
    isPending: threadId !== undefined && query.data === null && query.error === null,
    error: query.error,
    refresh: query.refresh,
  };
}
