import { routineName } from "@t3tools/client-runtime/bots/routines";
import type { ScheduledTask } from "@t3tools/contracts";
import { getLocale } from "gt-react-native";

import { m } from "../i18n/messages";
import {
  describeSchedule,
  formatNextScheduledTaskRun,
} from "../features/settings/scheduledTaskPresentation";

export interface BotRoutineRow {
  readonly key: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly schedule: string;
  readonly nextRun: string | null;
  readonly canRunNow: boolean;
  readonly status: "never" | "running" | "succeeded" | "failed";
}

/** What one routine row of a bot shows. `nextRun` is null for a paused routine or one with no next run. */
export function botRoutineRow(
  task: ScheduledTask,
  timeZone: string | undefined,
  locale = getLocale(),
): BotRoutineRow {
  return {
    key: task.id,
    name: routineName(task),
    enabled: task.enabled,
    schedule: describeSchedule(task, timeZone, m, locale),
    nextRun:
      task.enabled && task.nextRunAt !== null
        ? formatNextScheduledTaskRun(task.nextRunAt, Date.now(), m)
        : null,
    canRunNow: task.schedule.type !== "webhook" && task.lastRunStatus !== "running",
    status: task.lastRunStatus,
  };
}
