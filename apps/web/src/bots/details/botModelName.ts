import type { ModelSelection, ServerProvider } from "@t3tools/contracts";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { normalizeModelSlug, resolveSelectableModel } from "@t3tools/shared/model";
import { useGT } from "gt-react";

import { resolveModelPickerSelectedModel } from "~/components/chat/ModelPickerContent";
import { getDisplayModelName, type ModelEsque } from "~/components/chat/providerIconUtils";
import { getCustomModelOptionsByInstance } from "~/modelSelection";

type CatalogModel = Pick<ModelEsque, "slug" | "name" | "aliases" | "subProvider">;

/** The translated words a model label can fall back to. */
export interface BotModelLabels {
  readonly notSet: string;
  readonly defaultModel: string;
  readonly unlisted: string;
}

export function useBotModelLabels(): BotModelLabels {
  const gt = useGT();
  return { notSet: gt`Not set`, defaultModel: gt`Default model`, unlisted: gt`Unlisted model` };
}

/**
 * The listed model a selection stands for in its own provider instance: its slug, an alias (an
 * account alias or a retired slug such as Codex's `gpt-5-codex`) or a server-reported custom model.
 */
export function catalogModel(
  selection: ModelSelection,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
): CatalogModel | null {
  const provider = providers.find((candidate) => candidate.instanceId === selection.instanceId);
  if (!provider) return null;
  const options = (
    getCustomModelOptionsByInstance(settings, providers, selection.instanceId, selection.model).get(
      selection.instanceId,
    ) ?? []
  ).filter((option) => !option.isUnavailable);
  const slug = resolveSelectableModel(provider.driver, selection.model, options);
  const normalized = normalizeModelSlug(selection.model, provider.driver);
  return (
    resolveModelPickerSelectedModel({
      driverKind: provider.driver,
      model: selection.model,
      options,
    }) ??
    options.find((option) => option.slug === slug) ??
    // The server also reports custom models the picker reads from settings instead.
    provider.models.find(
      (candidate) => candidate.slug === selection.model || candidate.slug === normalized,
    ) ??
    null
  );
}

/**
 * The one name Bots shows for a model; a raw model ID never reaches the UI. A listed model reads
 * its name, or words made from its ID when the name is only that ID (Kiro names its default entry
 * by the model ID it stands for); an alias reads as the model it stands for. A caller that already
 * holds the catalog entry, such as a picker option, passes it as `listed` (null when unlisted).
 */
export function botModelLabel(
  selection: ModelSelection | null,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings,
  labels: BotModelLabels,
  listed?: CatalogModel | null,
): string {
  if (!selection) return labels.notSet;
  // The development replay engine advertises recording scenarios in place of models.
  if (selection.instanceId === "devReplay") {
    return (
      providers.find((candidate) => candidate.instanceId === selection.instanceId)?.displayName ||
      labels.unlisted
    );
  }
  const model = listed === undefined ? catalogModel(selection, providers, settings) : listed;
  if (!model) return labels.unlisted;
  return catalogEntryLabel(model) ?? labels.defaultModel;
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The part of a slug after its provider or backend: "Qwen3-32B" in "router/Qwen3-32B". */
function afterPrefix(id: string, separator: ":" | "/"): string | null {
  const index = id.indexOf(separator);
  return index > 0 ? id.slice(index + 1) : null;
}

/**
 * Whether a model's name is only one of its IDs: its slug, an alias, or the slug after its
 * provider prefix (OpenCode's "router/Qwen3-32B", fx's "codex:gpt-5.4-mini"). Any other name is
 * one someone chose, and it is shown as written.
 */
function isModelId(model: CatalogModel, value: string): boolean {
  return [model.slug, ...(model.aliases ?? [])].some((id) =>
    [id, afterPrefix(id, ":"), afterPrefix(id, "/")].some(
      (part) => part !== null && sameId(part, value),
    ),
  );
}

/** fx names its default entry by the model it runs: "Default (gpt-5.5)". */
const GENERATED_DEFAULT = /^default\s*\(\s*([^\s()]+)\s*\)$/i;

/**
 * A catalog entry's name, or words made from its ID when the name is only that ID; null for a
 * bare "default" entry with nothing else to go by.
 */
function catalogEntryLabel(model: CatalogModel): string | null {
  const name = model.name.trim();
  if (name && !isModelId(model, name)) {
    const generated = sameId(model.slug, "default") && GENERATED_DEFAULT.exec(name)?.[1];
    if (generated) return name.replace(generated, readableModelId(generated));
    // A real name is shown as written; botPickerOptionName keeps the picker row from trimming it.
    return name;
  }
  // Pi names a model by its full slug ("anthropic/claude-sonnet-4"), led by its sub-provider.
  // Only then is that qualifier dropped: fx's "local-model" on endpoint "local" keeps its whole ID.
  const bare = name && sameId(name, model.slug) ? getDisplayModelName({ ...model, name }) : name;
  const id = [bare, ...(model.aliases ?? []), model.slug]
    .map((candidate) => candidate.trim())
    .find((candidate) => candidate && !sameId(candidate, "default"));
  return id ? readableModelId(id) : null;
}

/**
 * The name a picker option carries so that its row, which drops a leading sub-provider from the
 * name, still shows `label`: Pi's "demo/demo-model" reads "Demo Model", not "Model".
 */
export function botPickerOptionName(label: string, subProvider: string | undefined): string {
  return subProvider && getDisplayModelName({ slug: "", name: label, subProvider }) !== label
    ? `${subProvider}: ${label}`
    : label;
}

const SHORT_NUMBER = /^\d{1,2}$/;

/**
 * Words made from a model ID: "claude-sonnet-4-5" reads "Claude Sonnet 4.5", "gpt-6-astra"
 * "GPT-6 Astra", "llama3:70b" "Llama3 70b"; a tag or vendor path stays as its own words.
 */
function readableModelId(id: string): string {
  const parts = id.split(/[-_\s:/]+/).filter(Boolean);
  const words: string[] = [];
  for (const [index, part] of parts.entries()) {
    const previous = parts[index - 1];
    if (SHORT_NUMBER.test(part) && previous !== undefined && SHORT_NUMBER.test(previous)) {
      words[words.length - 1] += `.${part}`;
    } else if (previous !== undefined && /^gpt$/i.test(previous) && /^\d/.test(part)) {
      words[words.length - 1] += `-${part}`;
    } else {
      words.push(/^gpt$/i.test(part) ? "GPT" : part.charAt(0).toUpperCase() + part.slice(1));
    }
  }
  return words.join(" ");
}
