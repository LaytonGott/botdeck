import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { PauseIcon, PencilIcon, PlayIcon, RotateCwIcon } from "lucide-react";
import { useState } from "react";

import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { Skeleton } from "~/components/ui/skeleton";
import { toastManager } from "~/components/ui/toast";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../botRoster";
import { PageEmpty, PageLabelAction, PageSection } from "../details/BotPageParts";
import { KnowledgeError } from "../details/knowledge/knowledgeParts";
import { BOTS_THEME } from "../screen/botsTheme";
import { useRetryBotChatLookup } from "../useBots";
import { AddRoutineForm } from "./AddRoutineForm";
import { routineScheduleCompactLabel, routineScheduleLabel } from "./routineSchedule";
import { type BotRoutine, useBotRoutines } from "./useBotRoutines";

/**
 * The bot's routines: scheduled tasks bound to its Bot Chat, one row each with its schedule.
 * A row's menu pauses, runs or edits it; Add asks the bot to set a new one up.
 */
export function RoutinesCard(props: { bot: Bot }): React.ReactElement | null {
  const { bot } = props;
  const gt = useGT();
  const { routines, isPending, error, refresh, timeZone } = useBotRoutines(bot);
  const retryChatLookup = useRetryBotChatLookup();
  // Each opening of Add counts up, so a send from an earlier opening cannot close a later one.
  const [adding, setAdding] = useState({ open: false, opening: 0 });
  const chatRef = bot.chatRef;

  return (
    <PageSection
      label={<T>Routines</T>}
      testId="bot-routines-card"
      action={
        chatRef ? (
          <PageLabelAction
            label={gt`Add a routine`}
            onClick={() => setAdding((current) => ({ open: true, opening: current.opening + 1 }))}
          >
            <T>Add</T>
          </PageLabelAction>
        ) : null
      }
    >
      {chatRef === null ? (
        bot.chatLookup === "pending" ? (
          <RoutineSkeletons />
        ) : bot.chatLookup === "failed" ? (
          <RoutinesError onRetry={() => retryChatLookup(bot)}>
            <T>Could not check for this bot's chat.</T>
          </RoutinesError>
        ) : (
          <PageEmpty>
            <T>Start a chat first</T>
          </PageEmpty>
        )
      ) : error !== null ? (
        <RoutinesError onRetry={refresh}>
          <T>Could not load routines</T>
        </RoutinesError>
      ) : routines.length === 0 ? (
        isPending ? (
          <RoutineSkeletons />
        ) : (
          <PageEmpty
            hint={gt`Add one to have ${{ name: bot.manifest.name }} do something on a schedule.`}
          >
            <T>No routines yet</T>
          </PageEmpty>
        )
      ) : (
        routines.map((routine) => (
          <RoutineRow key={routine.taskId} bot={bot} routine={routine} timeZone={timeZone} />
        ))
      )}
      {chatRef ? (
        <AddRoutineDialog
          key={scopedProjectKey(bot.ref)}
          bot={bot}
          open={adding.open}
          onClose={() => setAdding((current) => ({ ...current, open: false }))}
          onSent={() => {
            const { opening } = adding;
            setAdding((current) =>
              current.opening === opening ? { ...current, open: false } : current,
            );
          }}
        />
      ) : null}
    </PageSection>
  );
}

/**
 * Name and a short schedule; the name keeps its room first. The row opens its menu: the full
 * schedule and what stops or runs it now, then pause or resume, run now, edit.
 */
function RoutineRow({
  bot,
  routine,
  timeZone,
}: {
  bot: Bot;
  routine: BotRoutine;
  timeZone: string | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { environmentId } = bot.ref;
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const canOperate = useAtomValue(
    serverEnvironment.runScheduledTaskNow.permissionAtom(environmentId),
  );
  const setEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "bot routine toggle",
  });
  const runNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "bot routine run now",
  });
  const [busy, setBusy] = useState(false);
  const schedule = routineScheduleLabel(
    routine.schedule,
    timestampFormat,
    timeZone,
    routine.nextRunAt,
    m,
  );
  const shortSchedule = routineScheduleCompactLabel(
    routine.schedule,
    timestampFormat,
    timeZone,
    routine.nextRunAt,
    m,
  );
  const status =
    routine.blockedByPolicy !== null
      ? { text: routine.blockedByPolicy, alert: true }
      : routine.lastRunStatus === "running"
        ? { text: gt`Running now`, alert: false }
        : routine.lastRunStatus === "failed"
          ? {
              text: routine.lastRunError
                ? gt`Last run failed: ${{ error: routine.lastRunError }}`
                : gt`Last run failed`,
              alert: true,
            }
          : routine.enabled
            ? null
            : { text: gt`Paused`, alert: false };

  const act = async (run: () => Promise<AtomCommandResult<unknown, unknown>>, failure: string) => {
    if (busy || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    setBusy(true);
    const result = await run();
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: failure,
        description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
      });
    }
  };

  return (
    <Menu>
      <MenuTrigger
        render={
          <button
            type="button"
            data-testid="bot-routine-row"
            aria-label={gt`${{ name: routine.name }}, ${{ schedule }}`}
            className={cn(BOTS_THEME.pageRow, BOTS_THEME.pageRowAction)}
          />
        }
      >
        <span className="min-w-0 flex-auto truncate">{routine.name}</span>
        {/* Shrinks ten thousand times faster than the name: a narrow row cuts the schedule first. */}
        <span className="min-w-0 flex-[0_10000_auto] truncate text-muted-foreground">
          {routine.enabled ? shortSchedule : gt`Paused`}
        </span>
      </MenuTrigger>
      <MenuPopup align="end">
        <div
          data-testid="bot-routine-menu-status"
          className="flex max-w-72 min-w-0 flex-col gap-0.5 px-2 py-1.5 text-xs"
        >
          <span className="text-muted-foreground wrap-break-word">{schedule}</span>
          {status ? (
            <span
              className={cn(
                "wrap-anywhere",
                status.alert ? "text-destructive-foreground" : "text-muted-foreground",
              )}
            >
              {status.text}
            </span>
          ) : null}
        </div>
        <MenuSeparator />
        <MenuItem
          disabled={!canOperate || busy}
          onClick={() =>
            void act(
              () =>
                setEnabled({
                  environmentId,
                  input: { id: routine.taskId, enabled: !routine.enabled },
                }),
              gt`Could not update the routine`,
            )
          }
        >
          {routine.enabled ? <PauseIcon /> : <RotateCwIcon />}
          {routine.enabled ? <T>Pause</T> : <T>Resume</T>}
        </MenuItem>
        {routine.schedule.type === "webhook" ? null : (
          <MenuItem
            disabled={!canOperate || busy || routine.lastRunStatus === "running"}
            onClick={() =>
              void act(
                () => runNow({ environmentId, input: { id: routine.taskId } }),
                gt`Could not run the routine`,
              )
            }
          >
            <PlayIcon />
            <T>Run now</T>
          </MenuItem>
        )}
        <MenuItem
          onClick={() =>
            void navigate({
              to: "/settings/scheduled-tasks",
              search: { environmentId, taskId: routine.taskId },
            })
          }
        >
          <PencilIcon />
          <T>Edit routine</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** Add: asks the bot, in its own chat, to set up a routine described in a sentence. */
function AddRoutineDialog({
  bot,
  open,
  onClose,
  onSent,
}: {
  bot: Bot;
  open: boolean;
  onClose: () => void;
  /** Closes the dialog only while it is still the opening the request was sent from. */
  onSent: () => void;
}) {
  const gt = useGT();
  const name = bot.manifest.name;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>Add a routine</T>
          </DialogTitle>
          <DialogDescription>
            {gt`Ask ${{ name }} to set one up, for example: "Every day at 9pm, write a recap."`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <AddRoutineForm bot={bot} onSent={onSent} />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function RoutinesError(props: { children: React.ReactNode; onRetry: () => void }) {
  return (
    <div className="px-4.5" data-routines-error>
      <KnowledgeError onRetry={props.onRetry}>{props.children}</KnowledgeError>
    </div>
  );
}

/** Shaped like the rows: name, then the schedule. */
function RoutineSkeletons() {
  const gt = useGT();
  return (
    <div role="status" aria-label={gt`Loading routines`} className="flex min-w-0 flex-col">
      {[0, 1].map((row) => (
        <div key={row} className={BOTS_THEME.pageRow} data-routine-skeleton-row>
          <Skeleton className="h-3.5 w-2/5" />
          <span className="flex-1" />
          <Skeleton className="h-3.5 w-1/4" />
        </div>
      ))}
    </div>
  );
}
