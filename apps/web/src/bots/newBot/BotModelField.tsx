import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  ModelSelection,
  ProviderInstanceId,
  ServerProvider,
} from "@t3tools/contracts";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import { T } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import type { ModelEsque } from "~/components/chat/providerIconUtils";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";

import { keepBotEffort } from "../details/botEffort";
import {
  botModelLabel,
  type BotModelLabels,
  botPickerOptionName,
  catalogModel,
  useBotModelLabels,
} from "../details/botModelName";
import { firstListedModel } from "./firstListedModel";

export interface BotModelFieldProps {
  readonly environmentId: EnvironmentId | null;
  readonly value: ModelSelection | null;
  readonly onChange: (next: ModelSelection) => void;
  readonly disabled?: boolean;
  /** Start-aligns the model name and shows a chevron, like the Effort select beside it. */
  readonly dropdown?: boolean;
}

export function BotModelField(props: BotModelFieldProps) {
  if (props.environmentId === null) {
    return (
      <Button variant="outline" size="sm" disabled className="w-full justify-start">
        <T>Pick an environment first</T>
      </Button>
    );
  }
  return <BotModelPicker {...props} environmentId={props.environmentId} />;
}

/** Each option reads the label Bots shows for that model everywhere else; it is its own entry. */
function withShownNames(
  byInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
  labels: BotModelLabels,
): ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>> {
  return new Map(
    [...byInstance].map(([instanceId, options]) => [
      instanceId,
      options.map((option) => {
        const selection = createModelSelection(instanceId, option.slug);
        const listed = option.isUnavailable ? null : option;
        const name = botPickerOptionName(
          botModelLabel(selection, providers, settings, labels, listed),
          option.subProvider,
        );
        return name === option.name ? option : { ...option, name };
      }),
    ]),
  );
}

function BotModelPicker({
  environmentId,
  value,
  onChange,
  disabled,
  dropdown,
}: BotModelFieldProps & { readonly environmentId: EnvironmentId }) {
  const labels = useBotModelLabels();
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const instanceEntries = providerInstanceEntriesFor(providers, settings, null);
  const modelOptionsByInstance = withShownNames(
    getCustomModelOptionsByInstance(
      settings,
      providers,
      value?.instanceId ?? null,
      value?.model ?? null,
    ),
    providers,
    settings,
    labels,
  );
  // Until the user picks, the trigger previews the picker's first model without reporting it.
  const shown = value ?? firstListedModel(instanceEntries, modelOptionsByInstance);
  const listed = value && catalogModel(value, providers, settings);
  const shownSlug = listed?.slug ?? shown?.model ?? "";
  const shownInstanceId =
    shown?.instanceId ?? instanceEntries[0]?.instanceId ?? ("" as ProviderInstanceId);

  return (
    <ProviderModelPicker
      environmentId={environmentId}
      disabled={disabled ?? false}
      activeInstanceId={shownInstanceId}
      model={shownSlug}
      lockedProvider={null}
      instanceEntries={instanceEntries}
      modelOptionsByInstance={modelOptionsByInstance}
      isComposerOwned={false}
      // The field's label already says Model, so the trigger names only the model, field-wide.
      triggerLabel={botModelLabel(shown, providers, settings, labels)}
      triggerClassName={cn(
        SETTINGS_PICKER_TRIGGER_CLASSNAME,
        "w-full shrink sm:max-w-none",
        dropdown && "text-start",
      )}
      {...(dropdown
        ? {
            triggerSuffix: (
              <ChevronDownIcon
                aria-hidden
                data-composer-control-chevron
                className="-me-1 size-3.5 shrink-0 opacity-70"
              />
            ),
          }
        : {})}
      onInstanceModelChange={(instanceId, model) => {
        if (value && instanceId === value.instanceId && model === shownSlug) return;
        // A new model keeps the effort shown when it lists that level, else takes its own default.
        onChange(
          keepBotEffort(value, createModelSelection(instanceId, model), providers, settings),
        );
      }}
    />
  );
}
