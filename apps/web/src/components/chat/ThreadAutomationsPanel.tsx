import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";
import { CalendarClockIcon, EllipsisIcon, PencilIcon, PlayIcon, Settings2Icon } from "lucide-react";
import { useId, useState } from "react";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScheduledTask,
  type ThreadId,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { ScheduledRelativeLabel } from "../settings/ScheduledTasksSettings";
import { scheduleLabel } from "../settings/scheduledTasksSettings.logic";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

import { readEnvironmentScope } from "../../state/session";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
} from "./threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { BOTS_THEME } from "~/bots/screen/botsTheme";

const STATUS_DOT_CLASS: Record<ScheduledTask["lastRunStatus"], string> = {
  never: "bg-muted-foreground/40",
  running: "bg-info",
  succeeded: "bg-emerald-500",
  failed: "bg-destructive",
};

function RoutineStatus({ status, id }: { status: "running" | "failed"; id: string }) {
  const gt = useGT();
  const label = status === "running" ? gt`Running now` : gt`Last run failed`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          id={id}
          data-routine-run-status={status}
          className={cn(
            "absolute -right-1 -top-1 rounded-full ring-2 ring-card",
            status === "running"
              ? cn("size-2", STATUS_DOT_CLASS.running)
              : "size-2.5 border-2 border-destructive bg-card",
          )}
        />
      }
    />
  );
}

type ScheduleFormatter = typeof scheduleLabel;

function taskScheduleLine(
  task: ScheduledTask,
  timestampFormat: TimestampFormat,
  timeZone: string | undefined,
  resolve: MessageResolver,
  formatSchedule: ScheduleFormatter,
) {
  return (
    <>
      {formatSchedule(task.schedule, timestampFormat, timeZone, task.nextRunAt, resolve)}
      {task.blockedByPolicy !== undefined ? (
        ` · ${task.blockedByPolicy}`
      ) : task.enabled && task.nextRunAt !== null ? (
        <>
          {" · "}
          <T>
            next <ScheduledRelativeLabel value={task.nextRunAt} />
          </T>
        </>
      ) : task.enabled ? (
        ""
      ) : (
        <>
          {" · "}
          <T context="automation state">paused</T>
        </>
      )}
    </>
  );
}

export function ThreadAutomationsPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly resolveTaskTitle?: (task: ScheduledTask) => string;
  readonly heading?: string;
  /** Rows show only name, schedule and switch; edit and run now sit in a row menu. */
  readonly chromeless?: boolean;
  readonly formatSchedule?: ScheduleFormatter;
  /** Classes on the task list that restyle its checked switches, e.g. a bot's accent; omitted keeps primary. */
  readonly switchCheckedClassName?: string;
}) {
  const statusId = useId();
  const canOperate = useAtomValue(
    serverEnvironment.runScheduledTaskNow.permissionAtom(props.environmentId),
  );
  const tasksQuery = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} }),
    useMessages(),
  );
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "thread automation toggle",
  });
  const runTaskNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "thread automation run now",
  });
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const navigate = useNavigate();
  const gt = useGT();
  const m = useMessages();
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const taskTitle = props.resolveTaskTitle ?? ((task: ScheduledTask) => task.title);
  const heading = props.heading ?? gt`Automations`;
  const formatSchedule = props.formatSchedule ?? scheduleLabel;

  const boundTasks = (tasksQuery.data?.tasks ?? []).filter(
    (task) => task.threadId === props.threadId,
  );

  if (tasksQuery.error === null && boundTasks.length === 0) return null;

  const reportFailure = (title: string, error: unknown) => {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: thrownErrorMessage(error, m) ?? String(error),
      }),
    );
  };

  const toggleEnabled = async (task: ScheduledTask, enabled: boolean) => {
    if (
      busyTaskId !== null ||
      !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    )
      return;
    setBusyTaskId(task.id);
    const result = await setTaskEnabled({
      environmentId: props.environmentId,
      input: { id: task.id, enabled },
    });
    setBusyTaskId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportFailure(gt`Could not update automation`, squashAtomCommandFailure(result));
    }
  };

  const runNow = async (task: ScheduledTask) => {
    if (
      busyTaskId !== null ||
      !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    )
      return;
    setBusyTaskId(task.id);
    const result = await runTaskNow({
      environmentId: props.environmentId,
      input: { id: task.id },
    });
    setBusyTaskId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportFailure(gt`Could not run automation`, squashAtomCommandFailure(result));
    }
  };

  const editTask = (task: ScheduledTask) =>
    void navigate({
      to: "/settings/scheduled-tasks",
      search: { environmentId: props.environmentId, taskId: task.id },
    });
  const canRunNow = (task: ScheduledTask) =>
    canOperate && busyTaskId === null && task.lastRunStatus !== "running";

  const body = (
    <>
      <ul
        className={cn(
          props.chromeless
            ? "m-0 list-none p-0"
            : "m-0 max-h-[13.5rem] list-none overflow-y-auto p-0",
          props.switchCheckedClassName,
        )}
      >
        {boundTasks.map((task) => (
          <li
            key={task.id}
            className={cn(
              "group flex items-center rounded-lg py-1.5",
              THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,
            )}
          >
            <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
              <CalendarClockIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} />
              {props.chromeless ? (
                // Quiet rows flag only a run that needs a look: one in progress or one that failed.
                task.lastRunStatus === "running" || task.lastRunStatus === "failed" ? (
                  <RoutineStatus status={task.lastRunStatus} id={`${statusId}-${task.id}`} />
                ) : null
              ) : (
                <span
                  className={cn(
                    "absolute -right-1 -top-1 size-1.5 rounded-full",
                    STATUS_DOT_CLASS[task.lastRunStatus],
                  )}
                  aria-hidden
                />
              )}
            </span>
            <SharedTooltipTrigger
              render={<div className="min-w-0 flex-1" />}
              label={
                <>
                  <p className="font-medium">{taskTitle(task)}</p>
                  <p className="text-muted-foreground">
                    {taskScheduleLine(
                      task,
                      timestampFormat,
                      tasksQuery.data?.timeZone,
                      m,
                      formatSchedule,
                    )}
                  </p>
                </>
              }
              side="left"
            >
              <span
                className={cn(
                  "block truncate text-sm text-foreground/80",
                  props.chromeless ? "font-normal" : "font-medium",
                )}
              >
                {taskTitle(task)}
              </span>
              <p className="truncate text-2xs text-muted-foreground">
                {taskScheduleLine(
                  task,
                  timestampFormat,
                  tasksQuery.data?.timeZone,
                  m,
                  formatSchedule,
                )}
              </p>
            </SharedTooltipTrigger>
            {props.chromeless ? (
              <Menu>
                <SharedTooltipTrigger
                  render={
                    <MenuTrigger
                      render={
                        <ThreadDetailsControl
                          size="icon-xs"
                          variant="ghost"
                          part="icon"
                          aria-label={gt`Actions for ${{ title: taskTitle(task) }}`}
                        />
                      }
                    />
                  }
                  label={
                    <>
                      <T>More actions</T>
                    </>
                  }
                >
                  <EllipsisIcon className="size-3.5" />
                </SharedTooltipTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => editTask(task)}>
                    <PencilIcon />
                    <T>Edit automation</T>
                  </MenuItem>
                  {task.schedule.type === "webhook" ? null : (
                    <MenuItem disabled={!canRunNow(task)} onClick={() => void runNow(task)}>
                      <PlayIcon />
                      <T>Run now</T>
                    </MenuItem>
                  )}
                </MenuPopup>
              </Menu>
            ) : (
              <>
                <SharedTooltipTrigger
                  render={
                    <ThreadDetailsControl
                      size="icon-xs"
                      variant="ghost"
                      part="icon"
                      aria-label={gt`Edit ${{ title: taskTitle(task) }}`}
                      onClick={() => editTask(task)}
                    >
                      <PencilIcon className="size-3.5" />
                    </ThreadDetailsControl>
                  }
                  label={
                    <>
                      <T>Edit automation</T>
                    </>
                  }
                />
                {/* Webhook tasks need a request from their URL. */}
                {task.schedule.type === "webhook" ? null : (
                  <SharedTooltipTrigger
                    render={
                      <ThreadDetailsControl
                        size="icon-xs"
                        variant="ghost"
                        part="icon"
                        aria-label={gt`Run ${{ title: taskTitle(task) }} now`}
                        disabled={!canRunNow(task)}
                        onClick={() => void runNow(task)}
                      >
                        <PlayIcon className="size-3.5" />
                      </ThreadDetailsControl>
                    }
                    label={
                      <>
                        <T>Run now</T>
                      </>
                    }
                  />
                )}
              </>
            )}
            <Switch
              aria-describedby={
                props.chromeless &&
                (task.lastRunStatus === "running" || task.lastRunStatus === "failed")
                  ? `${statusId}-${task.id}`
                  : undefined
              }
              checked={task.enabled}
              disabled={!canOperate || busyTaskId !== null}
              aria-label={
                task.enabled
                  ? gt`Pause ${{ title: taskTitle(task) }}`
                  : gt`Resume ${{ title: taskTitle(task) }}`
              }
              onCheckedChange={(enabled) => void toggleEnabled(task, enabled)}
            />
          </li>
        ))}
      </ul>
      {/* Kept last: the details card treats a section whose last child is empty as empty. */}
      {tasksQuery.error === null ? null : props.chromeless ? (
        <Empty size="compact">
          <EmptyHeader>
            <EmptyTitle>{gt`Could not load scheduled tasks`}</EmptyTitle>
            <EmptyDescription>{tasksQuery.error}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <p className="px-2.5 py-1.5 text-2xs text-destructive">
          <T>
            Could not load automations: <Var>{tasksQuery.error}</Var>
          </T>
        </p>
      )}
    </>
  );

  if (props.chromeless)
    return (
      <div data-thread-automations-panel className={BOTS_THEME.routineList}>
        {body}
      </div>
    );

  return (
    <ThreadDetailsSection
      headingId="thread-details-automations-heading"
      title={heading}
      data-thread-automations-panel
      actions={
        <SharedTooltipTrigger
          render={
            <ThreadDetailsControl
              size="icon-xs"
              variant="ghost"
              part="icon"
              aria-label={gt`Manage scheduled tasks`}
              onClick={() =>
                void navigate({
                  to: "/settings/scheduled-tasks",
                  search: { environmentId: props.environmentId },
                })
              }
            >
              <Settings2Icon className="size-3.5" />
            </ThreadDetailsControl>
          }
          label={
            <>
              <T>Manage scheduled tasks</T>
            </>
          }
        />
      }
    >
      {body}
    </ThreadDetailsSection>
  );
}
