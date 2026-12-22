import { useNavigate } from "@tanstack/react-router";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { T, useGT } from "gt-react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { isElectron } from "~/env";
import { useEnvironments } from "~/state/environments";

import type { Bot } from "../../botRoster";
import { BotSection, BotSectionAction, BotSectionEmpty } from "../BotSection";
import { EnvironmentPageShell } from "../environment/EnvironmentList";
import { type BotDevice, botDevices, isLocalTarget, targetAddress } from "./botDevices";

/** The machines this app knows, the one the bot's folder is on first. */
function useBotDevices(bot: Bot): BotDevice[] {
  const { environments } = useEnvironments();
  return botDevices(
    environments.map((environment) => ({
      environmentId: environment.environmentId,
      isLocal: isLocalTarget(environment.entry.target, isElectron),
      address: targetAddress(environment.entry.target),
      runtimeLabel: environment.serverConfig?.environment.label ?? null,
      savedLabel: environment.label,
      machine: resolveEnvironmentMachineKind(environment.serverConfig),
      phase: environment.connection.phase,
    })),
    bot.ref.environmentId,
  );
}

/**
 * Where the bot runs: this computer, or the other machine's name. A bot whose machine isn't known
 * yet counts as this computer.
 */
export function useRunsOn(bot: Bot): { readonly local: boolean; readonly label: string } {
  const gt = useGT();
  const device = useBotDevices(bot).find((entry) => entry.runsHere);
  if (!device || device.status === "this-computer" || device.name === null) {
    return { local: true, label: gt`This computer` };
  }
  return { local: false, label: device.name };
}

/** Where the bot runs, in a word: "This computer", or the other machine's name. */
export function useRunsOnLabel(bot: Bot): string {
  return useRunsOn(bot).label;
}

/** Runs on's page: the machine the bot's folder is on, and the other machines linked here. */
export function BotDevicesPage({
  bot,
  onBack,
}: {
  bot: Bot;
  onBack: () => void;
}): React.ReactElement {
  const gt = useGT();
  return (
    <EnvironmentPageShell title={gt`Runs on`} onBack={onBack}>
      <DevicesCard bot={bot} />
    </EnvironmentPageShell>
  );
}

/** Where the bot runs: the machine its folder is on, and the other machines linked to this app. */
function DevicesCard({ bot }: { bot: Bot }): React.ReactElement {
  const gt = useGT();
  const navigate = useNavigate();
  const devices = useBotDevices(bot);
  return (
    <BotSection
      label={<T>Devices</T>}
      action={
        <BotSectionAction
          label={gt`Add a device`}
          onClick={() => void navigate({ to: "/settings/connections" })}
        >
          <T>Add</T>
        </BotSectionAction>
      }
      testId="bot-devices-card"
      className="px-4 py-1"
    >
      {devices.length === 0 ? (
        <BotSectionEmpty>
          <T>No devices yet</T>
        </BotSectionEmpty>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {devices.map((device) => (
            <DeviceRow key={device.environmentId} device={device} />
          ))}
        </ul>
      )}
    </BotSection>
  );
}

function DeviceRow({ device }: { device: BotDevice }) {
  const gt = useGT();
  const status = {
    "this-computer": gt`This computer`,
    online: gt`Connected`,
    connecting: gt`Connecting`,
    offline: gt`Not connected`,
  }[device.status];
  return (
    <li
      data-testid="bot-device-row"
      className="flex min-h-14 min-w-0 items-center gap-3 border-b border-border/50 py-2.5 last:border-b-0 dark:border-white/6"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <EnvironmentMachineIcon kind={device.machine} aria-hidden className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-(length:--bots-text-body,0.9375rem)">
          {device.name ?? status}
        </span>
        {device.name === null ? null : (
          <span className="truncate text-sm text-muted-foreground">{status}</span>
        )}
      </div>
      {device.runsHere ? (
        <span className="shrink-0 text-sm text-muted-foreground">
          <T>Runs here</T>
        </span>
      ) : null}
    </li>
  );
}
