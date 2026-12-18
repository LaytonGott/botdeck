import {
  ANTIGRAVITY_DEFAULT_MODEL,
  type ModelSelection,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";

import type { ModelEsque } from "~/components/chat/providerIconUtils";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "~/providerInstances";

/** The first model the picker lists: the first ready provider instance, then its first current model. */
export function firstListedModel(
  entries: ReadonlyArray<ProviderInstanceEntry>,
  optionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>,
): ModelSelection | null {
  for (const entry of entries) {
    if (!isProviderInstancePickerReady(entry)) continue;
    const option = optionsByInstance
      .get(entry.instanceId)
      ?.find(
        (candidate) =>
          !candidate.isLegacy &&
          !candidate.isUnavailable &&
          !(entry.driverKind === "antigravity" && candidate.slug === ANTIGRAVITY_DEFAULT_MODEL),
      );
    if (option) return createModelSelection(entry.instanceId, option.slug);
  }
  return null;
}
