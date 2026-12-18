import { T, useGT } from "gt-react";

import type { Bot } from "../botRoster";
import { RoutinesCard } from "../routines/RoutinesCard";
import { type BotEditView, useBotModelName } from "./BotEditRows";
import { PageRow, PageSection } from "./BotPageParts";
import { ConnectorsCard } from "./connections/ConnectorsCard";
import { useRunsOnLabel } from "./connections/DevicesCard";

/**
 * What the bot needs day to day: its model and machine, connectors and routines, and the rest
 * set aside under Advanced.
 */
export function BotSettingsTab({
  bot,
  onEdit,
  onOpenDevices,
  onOpenAdvanced,
}: {
  bot: Bot;
  onEdit: (view: BotEditView) => void;
  onOpenDevices: () => void;
  onOpenAdvanced: () => void;
}): React.ReactElement {
  const gt = useGT();
  const model = useBotModelName(bot);
  const runsOn = useRunsOnLabel(bot);
  return (
    <div className="flex min-w-0 flex-col">
      <PageSection name={gt`Model`} testId="bot-model-card" className="mt-3">
        <PageRow
          testId="bot-row-model"
          label={<T>Model</T>}
          value={model}
          onOpen={() => onEdit("model")}
        />
        <PageRow
          testId="bot-row-runs-on"
          label={<T>Runs on</T>}
          value={runsOn}
          onOpen={onOpenDevices}
        />
      </PageSection>
      <ConnectorsCard bot={bot} />
      <RoutinesCard bot={bot} />
      <PageSection name={gt`More settings`}>
        <PageRow testId="bot-row-advanced" label={<T>Advanced</T>} onOpen={onOpenAdvanced} />
      </PageSection>
    </div>
  );
}
