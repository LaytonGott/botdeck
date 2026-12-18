import type { EnvironmentId, ScheduledTask, ThreadId } from "@t3tools/contracts";

import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";

const NO_TASKS: ReadonlyArray<ScheduledTask> = [];

/** The routines bound to one bot chat. Empty until the environment answers or when no chat exists. */
export function useBotRoutines(
  environmentId: EnvironmentId,
  threadId: ThreadId | null,
): {
  tasks: ReadonlyArray<ScheduledTask>;
  timeZone: string | undefined;
  error: unknown;
  isPending: boolean;
} {
  const query = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const tasks =
    threadId === null || query.data === null
      ? NO_TASKS
      : query.data.tasks.filter((task) => task.threadId === threadId);
  return {
    tasks,
    timeZone: query.data?.timeZone,
    error: query.failure,
    isPending: query.isPending,
  };
}
