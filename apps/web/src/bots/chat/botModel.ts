import { type ModelSelection, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import * as Schema from "effect/Schema";

import { getCustomModelOptionsByInstance } from "~/modelSelection";
import {
  deriveProviderInstanceEntries,
  isProviderInstancePickerReady,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "~/providerInstances";

import type { Bot } from "../botRoster";
import { withShownBotEffort } from "../details/botEffort";
import { catalogModel } from "../details/botModelName";
import { firstListedModel } from "../newBot/firstListedModel";

const isProviderInstanceId = Schema.is(ProviderInstanceId);

/** The environment default when its instance lists it (by slug or alias), else the picker's first model. */
export function listedEnvironmentModel(
  environmentDefault: ModelSelection | null,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): ModelSelection | null {
  if (environmentDefault && catalogModel(environmentDefault, providers, settings) !== null) {
    return environmentDefault;
  }
  return (
    firstListedModel(
      providerInstanceEntriesFor(providers, settings, null),
      getCustomModelOptionsByInstance(settings, providers),
    ) ?? environmentDefault
  );
}

/**
 * The model a bot without one of its own starts on: the first ready provider's default model,
 * as the picker lists it, effort written out. Bots pick their own model, so the environment's
 * default model setting is not read.
 */
export function defaultBotModel(
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): ModelSelection | null {
  const readyProviders = deriveProviderInstanceEntries(providers)
    .filter(
      (entry) =>
        entry.snapshot.auth.status !== "unauthenticated" && isProviderInstancePickerReady(entry),
    )
    .map((entry) => entry.snapshot);
  const model = listedEnvironmentModel(
    resolveProjectDefaultProviderModelSelection(readyProviders, settings, null),
    providers,
    settings,
  );
  return model && withShownBotEffort(model, providers, settings);
}

/** The model .bot/bot.json names, when its provider instance lists that model. */
function listedManifestModel(
  { provider, model }: Bot["manifest"],
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): ModelSelection | null {
  if (!isProviderInstanceId(provider) || !model?.trim()) return null;
  const selection = createModelSelection(provider, model);
  return catalogModel(selection, providers, settings) !== null ? selection : null;
}

/**
 * The bot's one model, effort written out: the bot project's default, else the model its
 * bot.json names when the provider lists it, else `defaultModel` (see {@link defaultBotModel}).
 * The drawer shows it, and every turn the bots UI or a room starts for the bot sends it.
 */
export function resolveBotModel(
  { project, manifest }: Pick<Bot, "project" | "manifest">,
  defaultModel: ModelSelection | null,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): ModelSelection | null {
  const own = project.defaultModelSelection ?? listedManifestModel(manifest, providers, settings);
  return own ? withShownBotEffort(own, providers, settings) : defaultModel;
}
