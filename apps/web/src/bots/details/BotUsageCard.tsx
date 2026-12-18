import { useAtomValue } from "@effect/atom-react";
import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { UsageAccessDialog } from "~/components/usage/UsageAccessDialog";
import { useNowMinute } from "~/hooks/useNowMinute";
import { usePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { useEnvironment } from "~/state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { formatUpcomingTimestamp } from "~/timestampFormat";

import type { Bot } from "../botRoster";
import { botAccent, BOTS_THEME } from "../screen/botsTheme";
import { BotSection } from "./BotSection";
import { botUsageSummary, type BotUsageSummary } from "./botUsageSummary";

const EMPTY_USAGE_LIMIT_SOURCES: UsageLimitSourceSnapshots = [];

/** How much of the bot's model limit is used and when it resets, as one bar. */
export function BotUsageCard({ bot }: { bot: Bot }): React.ReactElement | null {
  const m = useMessages();
  const environmentId = bot.chatRef?.environmentId ?? bot.project.environmentId;
  const shell = useQuietThreadShell(bot.chatRef);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const sources =
    useEnvironment(environmentId)?.serverConfig?.usageLimitSources ?? EMPTY_USAGE_LIMIT_SOURCES;
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const providerInstanceId =
    shell === null ? null : (shell.runtime?.providerInstanceId ?? shell.modelSelection.instanceId);
  const summary = botUsageSummary(
    {
      providerInstanceId,
      model: shell?.modelSelection.model ?? null,
      providers,
      sources,
      now,
    },
    m,
  );
  if (summary === null || providerInstanceId === null) return null;

  return (
    <BotSection
      label={<T>Usage</T>}
      testId="bot-usage-card"
      className="gap-2 p-4"
      action={
        <Link
          to="/usage"
          className="shrink-0 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <T>All usage</T>
        </Link>
      }
    >
      {summary.kind === "limit" ? (
        <UsageLimit bot={bot} summary={summary} now={now} />
      ) : summary.kind === "needs-access" ? (
        <UsageAccess
          environmentId={environmentId}
          instanceId={providerInstanceId}
          providers={providers}
        />
      ) : (
        // The wrapped explanation needs 52 px; pulling into the card's padding keeps the card as
        // tall as the 44 px one-line state.
        <div className="-my-1 flex min-h-11 min-w-0 flex-col justify-center">
          <p className="text-sm leading-5 font-medium">
            <T>No usage to show</T>
          </p>
          <p className="text-xs leading-4 text-muted-foreground wrap-break-word">
            {summary.notice ?? <T>This model doesn't report usage. Chats still work as usual.</T>}
          </p>
        </div>
      )}
    </BotSection>
  );
}

function UsageLimit({
  bot,
  summary,
  now,
}: {
  bot: Bot;
  summary: Extract<BotUsageSummary, { kind: "limit" }>;
  now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { usedPercent, label, resetsAt } = summary;
  const fill = botAccent(bot.manifest).solid;
  const resetTime =
    resetsAt === null ? "" : formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-11 min-w-0 items-center justify-between gap-3">
        <span className="shrink-0 text-xl font-semibold tabular-nums">
          {gt`${{ usedPercent }}% used`}
        </span>
        <span className="min-w-0 truncate text-sm text-muted-foreground">{label}</span>
      </div>
      <div
        role="meter"
        aria-label={gt`Usage`}
        aria-valuenow={usedPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={gt`${{ usedPercent }}% used`}
        className={cn("h-1.5 w-full overflow-hidden rounded-full", BOTS_THEME.usageTrack)}
      >
        <div
          data-testid="bot-usage-fill"
          className={cn("h-full rounded-full", fill)}
          style={{ width: `${usedPercent}%` }}
        />
      </div>
      {resetTime ? (
        <p className="truncate text-sm text-muted-foreground">{gt`Resets ${{ time: resetTime }}`}</p>
      ) : null}
    </div>
  );
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccess({
  environmentId,
  instanceId,
  providers,
}: {
  environmentId: EnvironmentId;
  instanceId: ProviderInstanceId;
  providers: ReadonlyArray<ServerProvider>;
}) {
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  return (
    <div className="flex min-h-11 min-w-0 items-center justify-between gap-3">
      <p className="min-w-0 text-sm text-muted-foreground wrap-break-word">
        <T>Allow access to see usage</T>
      </p>
      {canAnswer && provider !== undefined ? (
        <Button size="micro" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
          <T context="allow reading an agent's usage limits">Set up</T>
        </Button>
      ) : null}
      {open && provider !== undefined ? (
        <UsageAccessDialog
          prompts={[{ environmentId, environmentLabel: "", instanceId, driver: provider.driver }]}
          onOpenChange={setOpen}
        />
      ) : null}
    </div>
  );
}
