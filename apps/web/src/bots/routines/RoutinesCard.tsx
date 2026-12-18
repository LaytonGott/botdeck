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

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Skeleton } from "~/components/ui/skeleton";
import { toastManager } from "~/components/ui/toast";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../botRoster";
import { PageEmpty, PageLabelAction, PageSection } from "../details/BotPageParts";
import { BOTS_THEME } from "../screen/botsTheme";
import { useRetryBotChatLookup } from "../useBots";
import { AddRoutineForm } from "./AddRoutineForm";
import { routineScheduleLabel } from "./routineSchedule";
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
  const [adding, setAdding] = useState(false);
  const chatRef = bot.chatRef;

  return (
    <PageSection
      label={<T>Routines</T>}
      testId="bot-routines-card"
      action={
        chatRef ? (
          <PageLabelAction label={gt`Add a routine`} onClick={() => setAdding(true)}>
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
          <PageEmpty>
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
          open={adding}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </PageSection>
  );
}

/** Name and schedule; the row opens its menu: pause or resume, run now, edit. */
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
        <span className="min-w-0 flex-1 truncate">{routine.name}</span>
        <span className="max-w-[55%] min-w-0 shrink-0 truncate text-muted-foreground">
          {routine.enabled ? schedule : gt`Paused`}
        </span>
      </MenuTrigger>
      <MenuPopup align="end">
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
}: {
  bot: Bot;
  open: boolean;
  onClose: () => void;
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
          <AddRoutineForm bot={bot} onSent={onClose} />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function RoutinesError(props: { children: React.ReactNode; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex min-w-0 items-center justify-between gap-3 px-4.5 py-3"
      data-routines-error
    >
      <p className="min-w-0 text-sm text-destructive wrap-break-word">{props.children}</p>
      <Button size="xs" variant="outline" className="shrink-0" onClick={props.onRetry}>
        <T>Retry</T>
      </Button>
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
