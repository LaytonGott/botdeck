import {
  getDescriptorStringValue,
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ModelSelection, ProviderOptionDescriptor, ServerProvider } from "@t3tools/contracts";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { createModelSelection, getProviderOptionDescriptors } from "@t3tools/shared/model";

import { providerInstanceEntriesFor } from "~/providerInstances";
import { getProviderModelCapabilities } from "~/providerModels";

export type BotEffortDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;

/**
 * The model's reasoning effort setting, listing only the levels a picker may offer, with the
 * selection's level (or the model's default) as its current value. Null when the model has none.
 */
export function botEffortDescriptor(
  selection: ModelSelection | null,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): BotEffortDescriptor | null {
  if (!selection) return null;
  const entry = providerInstanceEntriesFor(providers, settings, null).find(
    (candidate) => candidate.instanceId === selection.instanceId,
  );
  if (!entry) return null;
  const caps = getProviderModelCapabilities(entry.models, selection.model, entry.driverKind);
  const descriptor = getProviderOptionDescriptors({ caps, selections: selection.options }).find(
    isReasoningSelect,
  );
  if (!descriptor) return null;
  const options = selectableProviderOptionChoices(descriptor);
  const shown =
    options.find((option) => option.id === descriptor.currentValue) ??
    options.find((option) => option.isDefault) ??
    options[0];
  return shown ? { ...descriptor, options, currentValue: shown.id } : null;
}

/** The effort level the descriptor shows, when it is one the picker lists. */
export function botEffortValue(descriptor: BotEffortDescriptor | null): string | null {
  const value = getDescriptorStringValue(descriptor);
  return value !== null && descriptor?.options.some((option) => option.id === value) ? value : null;
}

/** The selection with its effort set to `value`; its other options stay as they are. */
export function withBotEffort(
  selection: ModelSelection,
  descriptor: BotEffortDescriptor,
  value: string,
): ModelSelection {
  return createModelSelection(selection.instanceId, selection.model, [
    ...(selection.options ?? []).filter((option) => option.id !== descriptor.id),
    { id: descriptor.id, value },
  ]);
}

/**
 * The selection with the effort its picker shows written out, so a turn sends what the picker
 * says: a level the model does not list becomes its default. Unchanged when it already is, or
 * when the model has no effort setting.
 */
export function withShownBotEffort(
  selection: ModelSelection,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): ModelSelection {
  const descriptor = botEffortDescriptor(selection, providers, settings);
  const shown = botEffortValue(descriptor);
  if (!descriptor || shown === null) return selection;
  const stored = selection.options?.find((option) => option.id === descriptor.id)?.value;
  return stored === shown ? selection : withBotEffort(selection, descriptor, shown);
}

/**
 * A newly picked model keeps the effort shown before when it lists that level; otherwise it
 * starts on its own default effort. Either way the effort is written out.
 */
export function keepBotEffort(
  previous: ModelSelection | null,
  next: ModelSelection,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): ModelSelection {
  const bare = createModelSelection(next.instanceId, next.model);
  const effort = botEffortValue(botEffortDescriptor(previous, providers, settings));
  const descriptor = botEffortDescriptor(bare, providers, settings);
  return descriptor && effort !== null && descriptor.options.some((option) => option.id === effort)
    ? withBotEffort(bare, descriptor, effort)
    : withShownBotEffort(bare, providers, settings);
}
