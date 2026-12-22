import { useAtomValue } from "@effect/atom-react";
import {
  type AuthEnvironmentScope,
  AuthAccessWriteScope,
  AuthOrchestrationOperateScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  type ProjectId,
  requiredScopesForServerSettingsPatch,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useEnvironment } from "~/state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../../botRoster";
import { useBotModel } from "../../chat/useBotModel";
import { BOTS_THEME } from "../../screen/botsTheme";
import { PAGE_LABEL_ACTION, PageEmpty, PageRow, PageSection } from "../BotPageParts";
import { connectorIcon, connectorLabels } from "../logos/brandLogos";
import { ConnectorIconTile } from "../logos/LogoTiles";
import {
  type BotConnector,
  botConnectors,
  connectorDetail,
  connectorKind,
  providerWithoutConnectors,
  withBotConnectorSwitched,
} from "./botConnectors";
import { ConnectAppsHint } from "./ConnectAppsHint";
import { useRunsOn } from "./DevicesCard";

function switchPatch(
  settings: ServerSettings,
  projectId: ProjectId,
  name: string,
  enabled: boolean,
): ServerSettingsPatch {
  return {
    projectSettingsOverrides: {
      [projectId]: withBotConnectorSwitched(settings, projectId, name, enabled),
    },
  };
}

/** The scopes this connection holds among those a settings patch can need. */
function useHeldScopes(environmentId: Bot["ref"]["environmentId"]) {
  const settingsWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const providersManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const accessWrite = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const orchestrationOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  return (scope: AuthEnvironmentScope) =>
    (scope === AuthSettingsWriteScope && settingsWrite) ||
    (scope === AuthProvidersManageScope && providersManage) ||
    (scope === AuthAccessWriteScope && accessWrite) ||
    (scope === AuthOrchestrationOperateScope && orchestrationOperate);
}

/** The bot's provider when it gets no connectors (Pi, Muse Code), by name, else null. */
function useProviderWithoutConnectors(bot: Bot): string | null {
  const model = useBotModel(bot);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(bot.ref.environmentId)) ??
    EMPTY_SERVER_PROVIDERS;
  return providerWithoutConnectors(
    model === null
      ? undefined
      : providers.find((provider) => provider.instanceId === model.instanceId),
  );
}

/**
 * The MCP servers the bot's sessions get, each with a switch for this bot alone. The switch is
 * stored as the bot's project override, so the user's own setting for everyone else stays.
 */
export function ConnectorsCard({ bot }: { bot: Bot }): React.ReactElement {
  const gt = useGT();
  const { environmentId, projectId } = bot.ref;
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const environment = useEnvironment(environmentId);
  const holds = useHeldScopes(environmentId);
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [saving, setSaving] = useState<string | null>(null);
  const overridesSupported =
    environment?.serverConfig?.environment.capabilities.projectSettingsOverrides === true;
  const shown = settings === null ? null : botConnectors(settings, projectId);
  const labels = connectorLabels(shown?.connectors.map((connector) => connector.name) ?? []);
  const runsOn = useRunsOn(bot);
  const unsupportedProvider = useProviderWithoutConnectors(bot);
  const kindText = (connector: BotConnector) =>
    connectorKind(connector) === "online"
      ? gt`Online app`
      : runsOn.local
        ? gt`Runs on this computer`
        : gt`Runs on ${{ machine: runsOn.label }}`;

  // The patch carries the bot's whole override, so its own servers and scripts need their scopes.
  const missingScope = (patch: ServerSettingsPatch) =>
    requiredScopesForServerSettingsPatch(patch).find((scope) => !holds(scope)) ?? null;
  const missingReason = (scope: AuthEnvironmentScope) =>
    scope === AuthProvidersManageScope
      ? gt`This connection can't manage providers`
      : scope === AuthOrchestrationOperateScope
        ? gt`This connection can't run project scripts`
        : gt`This connection can't change settings`;

  const switchConnector = async (connector: BotConnector, enabled: boolean) => {
    // The stream may have moved on since render; build the patch from the newest settings.
    const latest = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
    if (latest === null) return;
    const patch = switchPatch(latest, projectId, connector.name, enabled);
    const missing = missingScope(patch);
    if (missing !== null) {
      toastManager.add({
        type: "error",
        title: gt`Could not change ${{ name: labels.get(connector.name) ?? connector.name }}`,
        description: missingReason(missing),
      });
      return;
    }
    setSaving(connector.name);
    const result = await update({ environmentId, input: { patch } }).catch(() => null);
    setSaving(null);
    if (result?._tag !== "Success") {
      toastManager.add({
        type: "error",
        title: gt`Could not change ${{ name: labels.get(connector.name) ?? connector.name }}`,
        description: gt`Try again in a moment.`,
      });
    }
  };

  return (
    <PageSection
      label={<T>Connectors</T>}
      action={<ConnectAppsAction />}
      note={
        unsupportedProvider === null ? (
          <T>Your own connectors are also used by this bot.</T>
        ) : (
          <span data-testid="bot-connectors-provider-note">
            {gt`${{ provider: unsupportedProvider }} doesn't use connectors yet, so these don't reach this bot. The switches stay saved for when it does.`}
          </span>
        )
      }
      testId="bot-connectors-card"
      className={BOTS_THEME.pageSwitches}
    >
      {shown === null ? (
        <PageEmpty>
          <T>Loading connectors</T>
        </PageEmpty>
      ) : shown.connectors.length === 0 ? (
        <PageEmpty>
          <T>No connectors yet</T>
        </PageEmpty>
      ) : (
        shown.connectors.map((connector) => {
          const missing =
            settings === null
              ? null
              : missingScope(switchPatch(settings, projectId, connector.name, !connector.enabled));
          const reason = missing === null ? null : missingReason(missing);
          return (
            <PageRow
              key={connector.name}
              testId="bot-connector-row"
              icon={<ConnectorIconTile icon={connectorIcon(connector)} />}
              label={
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{labels.get(connector.name)}</span>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <span
                          data-testid="bot-connector-kind"
                          className="mt-0.5 truncate text-sm leading-4.5 text-muted-foreground"
                        />
                      }
                    >
                      {kindText(connector)}
                    </TooltipTrigger>
                    <TooltipPopup variant="code" side="bottom" align="start">
                      {connectorDetail(connector)}
                    </TooltipPopup>
                  </Tooltip>
                  {reason === null ? null : (
                    <span
                      data-testid="bot-connector-locked"
                      className="mt-0.5 truncate text-xs leading-4 text-muted-foreground"
                    >
                      {reason}
                    </span>
                  )}
                </span>
              }
              end={
                <Switch
                  aria-label={gt`Use ${{ name: labels.get(connector.name) ?? connector.name }}`}
                  checked={connector.enabled}
                  disabled={!overridesSupported || reason !== null || saving !== null}
                  onCheckedChange={(checked) => void switchConnector(connector, checked)}
                />
              }
            />
          );
        })
      )}
    </PageSection>
  );
}

function ConnectAppsAction() {
  return (
    <Popover>
      <PopoverTrigger render={<button type="button" className={PAGE_LABEL_ACTION} />}>
        <T>Link apps</T>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" width="sm">
        <ConnectAppsHint />
      </PopoverPopup>
    </Popover>
  );
}
