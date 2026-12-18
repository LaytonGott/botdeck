import type { ScheduledTask, ThreadId } from "@t3tools/contracts";

export function routineName(task: Pick<ScheduledTask, "prompt" | "title">): string {
  const name = /^\[Routine:([^\]\r\n]*)\]/.exec(task.prompt)?.[1]?.trim();
  return name || task.title;
}

export function enabledRoutineCount(
  tasks: ReadonlyArray<Pick<ScheduledTask, "enabled" | "threadId">>,
  botChatThreadId: ThreadId | null | undefined,
): number {
  if (botChatThreadId == null) return 0;
  let count = 0;
  for (const task of tasks) {
    if (task.enabled && task.threadId === botChatThreadId) count++;
  }
  return count;
}
