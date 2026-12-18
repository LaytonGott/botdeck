import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";

import { botEffortDescriptor, botEffortValue, withBotEffort } from "../details/botEffort";

export interface BotEffortFieldProps {
  readonly environmentId: EnvironmentId;
  readonly value: ModelSelection | null;
  readonly onChange: (next: ModelSelection) => void;
  readonly disabled?: boolean;
  /** The field's label element; the trigger is named by it. */
  readonly labelId: string;
  /** Lays out the label and picker; not called when the model has no effort levels. */
  readonly children: (picker: ReactNode) => ReactNode;
}

/** Picks the bot's effort among the levels its model lists; renders nothing for a model with none. */
export function BotEffortField({
  environmentId,
  value,
  onChange,
  disabled,
  labelId,
  children,
}: BotEffortFieldProps) {
  const gt = useGT();
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const descriptor = botEffortDescriptor(value, providers, settings);
  if (!value || !descriptor) return null;
  const current = botEffortValue(descriptor);
  const label = descriptor.options.find((option) => option.id === current)?.label ?? gt`Default`;
  return children(
    <Select
      // A new model brings new levels; a fresh Select never resets the value to its first one.
      key={`${value.instanceId}/${value.model}`}
      value={current ?? ""}
      disabled={disabled ?? false}
      onValueChange={(next) => {
        if (typeof next !== "string" || next === current) return;
        if (!descriptor.options.some((option) => option.id === next)) return;
        onChange(withBotEffort(value, descriptor, next));
      }}
    >
      <SelectTrigger size="sm" className="w-full min-w-0" aria-labelledby={labelId}>
        <SelectValue>{label}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="start" alignItemWithTrigger={false}>
        {descriptor.options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>,
  );
}
