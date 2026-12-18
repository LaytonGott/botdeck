import { useAtomValue } from "@effect/atom-react";
import { AuthSettingsWriteScope } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useEnvironment } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { PAGE_LABEL_ACTION, PageEmpty, PageRow, PageSection } from "../BotPageParts";
import { connectorIcon, connectorLabels } from "../logos/brandLogos";
import { ConnectorIconTile } from "../logos/LogoTiles";
import { type BotConnector, botConnectors, withBotConnectorSwitched } from "./botConnectors";

/**
 * The MCP servers the bot's sessions get, each with a switch for this bot alone. The switch is
 * stored as the bot's project override, so the user's own setting for everyone else stays.
 */
export function ConnectorsCard({ bot }: { bot: Bot }): React.ReactElement {
  const gt = useGT();
  const { environmentId, projectId } = bot.ref;
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const environment = useEnvironment(environmentId);
  const mayWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [saving, setSaving] = useState<string | null>(null);
  const canSwitch =
    mayWrite &&
    environment?.serverConfig?.environment.capabilities.projectSettingsOverrides === true;
  const shown = settings === null ? null : botConnectors(settings, projectId);
  const labels = connectorLabels(shown?.connectors.map((connector) => connector.name) ?? []);

  const switchConnector = async (connector: BotConnector, enabled: boolean) => {
    // The stream may have moved on since render; build the patch from the newest settings.
    const latest = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
    if (latest === null) return;
    setSaving(connector.name);
    const result = await update({
      environmentId,
      input: {
        patch: {
          projectSettingsOverrides: {
            [projectId]: withBotConnectorSwitched(latest, projectId, connector.name, enabled),
          },
        },
      },
    }).catch(() => null);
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
      note={<T>Your own connectors are also used by this bot.</T>}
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
        shown.connectors.map((connector) => (
          <PageRow
            key={connector.name}
            testId="bot-connector-row"
            icon={<ConnectorIconTile icon={connectorIcon(connector)} />}
            label={labels.get(connector.name)}
            end={
              <Switch
                aria-label={gt`Use ${{ name: labels.get(connector.name) ?? connector.name }}`}
                checked={connector.enabled}
                disabled={!canSwitch || saving !== null}
                onCheckedChange={(checked) => void switchConnector(connector, checked)}
              />
            }
          />
        ))
      )}
    </PageSection>
  );
}

/** Connectors are added by asking a bot: the app has no page for adding one by hand yet. */
function ConnectAppsAction() {
  return (
    <Popover>
      <PopoverTrigger render={<button type="button" className={PAGE_LABEL_ACTION} />}>
        <T>Connect apps</T>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" width="sm">
        <div className="flex flex-col gap-2">
          <PopoverTitle>
            <T>Connect apps</T>
          </PopoverTitle>
          <p className="text-sm text-muted-foreground">
            <T>
              Ask any bot to add an app's MCP server, for example: "Connect my GitHub." Once added,
              it shows here with its own switch.
            </T>
          </p>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
