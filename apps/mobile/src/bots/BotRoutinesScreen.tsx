import { useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  EnvironmentId,
  ProjectId,
  ScheduledTaskId,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../components/ui/AppText";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { ListToggleRow } from "../components/ui/ListToggleRow";
import { ScreenScrollView } from "../components/ui/ScreenScrollView";
import { SheetHeader } from "../components/ui/SheetHeader";
import { SettingsSection } from "../features/settings/components/SettingsSection";
import { cn } from "../lib/cn";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { botRoutineRow, type BotRoutineRow } from "./botRoutineRow";
import { useBotRoutines } from "./useBotRoutines";
import { useBots } from "./useBots";

const STATUS = {
  never: { label: msg("Not run yet"), dot: "bg-foreground-muted" },
  running: { label: msg("Running"), dot: "bg-warning" },
  succeeded: { label: msg("Last run succeeded"), dot: "bg-primary" },
  failed: { label: msg("Last run failed"), dot: "bg-danger-foreground" },
} as const;

type RoutineAction = "run" | "toggle";

export function BotRoutinesScreen(
  props: StaticScreenProps<{ environmentId: string; projectId: string }>,
): React.ReactElement {
  const navigation = useNavigation();
  const gt = useGT();
  const environmentId = EnvironmentId.make(props.route.params.environmentId);
  const projectId = ProjectId.make(props.route.params.projectId);
  const { bots, isPending: botsPending } = useBots();
  const bot = bots.find(
    (candidate) =>
      candidate.ref.environmentId === environmentId && candidate.ref.projectId === projectId,
  );
  const routines = useBotRoutines(environmentId, bot?.chatRef?.threadId ?? null);
  // A live stream stays `waiting` after each snapshot, so only the first snapshot ends loading.
  const snapshot = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const name = bot?.manifest.name;

  const body =
    bot === undefined ? (
      botsPending ? (
        <Loading />
      ) : (
        <EmptyState
          variant="plain"
          title={gt`Bot not found`}
          detail={gt`It may have been removed, or its environment is not connected.`}
        />
      )
    ) : bot.chatRef === null ? (
      bot.chatLookup === "pending" ? (
        <Loading />
      ) : (
        <EmptyState
          variant="plain"
          title={gt`This bot has no chat yet`}
          detail={gt`Routines run in a bot's chat.`}
        />
      )
    ) : routines.error ? (
      <Text className="p-4 text-base text-danger-foreground">
        {routines.error instanceof Error && routines.error.message.trim().length > 0
          ? gt`Could not load routines: ${{ error: routines.error.message }}`
          : gt`Could not load routines.`}
      </Text>
    ) : snapshot.data === null ? (
      <Loading />
    ) : routines.tasks.length === 0 ? (
      <EmptyState
        variant="plain"
        title={gt`No routines yet`}
        detail={gt`Ask ${{ name: bot.manifest.name }} in its chat to set one up.`}
      />
    ) : (
      <RoutineList
        environmentId={environmentId}
        rows={routines.tasks.map((task) => botRoutineRow(task, routines.timeZone))}
      />
    );

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={
          name === undefined
            ? gt({ context: "sheet title, a bot's scheduled routines" })`Routines`
            : gt({
                context: "sheet title, a named bot's scheduled routines",
              })`${{ name }}'s routines`
        }
        onClose={() => navigation.goBack()}
      />
      <ScreenScrollView
        className="flex-1"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 px-4 pt-2 pb-8"
      >
        {body}
      </ScreenScrollView>
    </View>
  );
}

function Loading() {
  return (
    <Text className="p-4 text-center text-base text-foreground-muted">
      <T>Loading routines…</T>
    </Text>
  );
}

function RoutineList(props: {
  readonly environmentId: EnvironmentId;
  readonly rows: ReadonlyArray<BotRoutineRow>;
}) {
  const gt = useGT();
  const { environmentId } = props;
  const canToggle = useAtomValue(
    serverEnvironment.setScheduledTaskEnabled.permissionAtom(environmentId),
  );
  const canRun = useAtomValue(serverEnvironment.runScheduledTaskNow.permissionAtom(environmentId));
  const setEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "bot routine enabled",
    reportFailure: false,
  });
  const runNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "bot routine run",
    reportFailure: false,
  });
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(() => new Map());

  const settle = (
    key: string,
    title: string,
    result: AtomCommandResult<unknown, unknown> | null,
  ) => {
    setBusy((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    setErrors((current) => {
      const next = new Map(current);
      if (result?._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        next.set(key, `${title}: ${String(squashAtomCommandFailure(result))}`);
      } else {
        next.delete(key);
      }
      return next;
    });
  };

  const act = async (row: BotRoutineRow, action: RoutineAction, enabled: boolean) => {
    if (busy.has(row.key)) return;
    setBusy((current) => new Set(current).add(row.key));
    const allowed = readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
    const id = ScheduledTaskId.make(row.key);
    const result = !allowed
      ? null
      : action === "run"
        ? await runNow({ environmentId, input: { id } })
        : await setEnabled({ environmentId, input: { id, enabled } });
    settle(
      row.key,
      action === "run" ? gt`Could not run routine` : gt`Could not update routine`,
      result,
    );
  };

  return (
    <SettingsSection title={gt`Routines`}>
      {props.rows.map((row, index) => (
        <RoutineRow
          key={row.key}
          row={row}
          first={index === 0}
          busy={busy.has(row.key)}
          error={errors.get(row.key) ?? null}
          canToggle={canToggle}
          canRun={canRun}
          onToggle={(enabled) => void act(row, "toggle", enabled)}
          onRun={() => void act(row, "run", row.enabled)}
        />
      ))}
    </SettingsSection>
  );
}

function RoutineRow(props: {
  readonly row: BotRoutineRow;
  readonly first: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly canToggle: boolean;
  readonly canRun: boolean;
  readonly onToggle: (enabled: boolean) => void;
  readonly onRun: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { row } = props;
  const status = STATUS[row.status];
  const when = row.enabled ? row.nextRun : gt({ context: "a routine that is turned off" })`Paused`;
  return (
    <View className={props.first ? undefined : "border-t border-border-subtle"}>
      <ListToggleRow
        label={row.name}
        description={when === null ? row.schedule : gt`${{ schedule: row.schedule }} · ${{ when }}`}
        value={row.enabled}
        disabled={props.busy || !props.canToggle}
        onValueChange={props.onToggle}
      />
      <View className="flex-row items-center gap-3 px-4 pb-3">
        <View className="min-w-0 flex-1 flex-row items-center gap-2">
          <View className={cn("size-2 rounded-full", status.dot)} />
          <Text textRole="footnote" className="shrink text-foreground-muted" numberOfLines={1}>
            {m(status.label)}
          </Text>
        </View>
        <Button
          size="compact"
          label={gt`Run now`}
          accessibilityLabel={gt`Run ${{ name: row.name }} now`}
          loading={props.busy}
          disabled={!row.canRunNow || !props.canRun}
          onPress={props.onRun}
        />
      </View>
      {props.error === null ? null : (
        <Text textRole="footnote" className="px-4 pb-3 text-danger-foreground">
          {props.error}
        </Text>
      )}
    </View>
  );
}
