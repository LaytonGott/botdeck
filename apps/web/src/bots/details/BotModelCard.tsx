import type { ModelSelection } from "@t3tools/contracts";
import { T } from "gt-react";
import { type ReactNode, useId } from "react";

import { cn } from "~/lib/utils";

import type { Bot } from "../botRoster";
import { BotEffortField } from "../newBot/BotEffortField";
import { BotModelField } from "../newBot/BotModelField";
import { BOTS_THEME } from "../screen/botsTheme";

/**
 * The Model editor's card: the bot's one model and, when that model has levels, its effort.
 * Both are a draft until the editor saves; the bot's chat then runs on them.
 */
export function BotModelCard({
  bot,
  value,
  onChange,
  disabled,
}: {
  bot: Bot;
  value: ModelSelection | null;
  onChange: (next: ModelSelection) => void;
  disabled: boolean;
}): React.ReactElement {
  const modelLabelId = useId();
  const effortLabelId = useId();
  const { environmentId } = bot.ref;
  return (
    // One label column for both rows, as wide as the longest label, so the pickers start together.
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      <ModelRow testId="bot-model-row" labelId={modelLabelId} label={<T>Model</T>}>
        <BotModelField
          dropdown
          environmentId={environmentId}
          value={value}
          disabled={disabled}
          onChange={onChange}
        />
      </ModelRow>
      <BotEffortField
        environmentId={environmentId}
        value={value}
        disabled={disabled}
        labelId={effortLabelId}
        onChange={onChange}
      >
        {(picker) => (
          <ModelRow
            testId="bot-effort-row"
            labelId={effortLabelId}
            label={<T>Effort</T>}
            className="border-t border-border/60 dark:border-white/6"
          >
            {picker}
          </ModelRow>
        )}
      </BotEffortField>
    </div>
  );
}

function ModelRow({
  testId,
  labelId,
  label,
  className,
  children,
}: {
  testId: string;
  labelId: string;
  label: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      data-testid={testId}
      className={cn(BOTS_THEME.cardRow, "col-span-2 grid grid-cols-subgrid", className)}
    >
      <span id={labelId}>{label}</span>
      {/* The settings trigger is shrink-0 and unbounded below sm; cap it so a long model name truncates. */}
      <div className="flex min-w-0 [&_[data-chat-provider-model-picker]]:max-w-full">
        {children}
      </div>
    </div>
  );
}
