import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderOptionDescriptor,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelCapabilities, createModelSelection } from "@t3tools/shared/model";

export const CLAUDE = ProviderInstanceId.make("claudeAgent");
export const CODEX = ProviderInstanceId.make("codex");

function effort(
  id: string,
  levels: ReadonlyArray<readonly [string, string]>,
  defaultLevel: string,
  promptInjectedValues?: ReadonlyArray<string>,
): ProviderOptionDescriptor {
  return {
    id,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- provider catalog data, as the server sends it
    label: "Reasoning",
    type: "select",
    options: levels.map(([level, label]) => ({
      id: level,
      label,
      ...(level === defaultLevel ? { isDefault: true } : {}),
    })),
    currentValue: defaultLevel,
    ...(promptInjectedValues ? { promptInjectedValues: [...promptInjectedValues] } : {}),
  };
}

function provider(
  instanceId: ProviderInstanceId,
  driver: string,
  models: ReadonlyArray<{
    slug: string;
    name: string;
    descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  }>,
): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-12T00:00:00.000Z",
    models: models.map(({ slug, name, descriptors }) => ({
      slug,
      name,
      isCustom: false,
      capabilities: createModelCapabilities({ optionDescriptors: descriptors }),
    })),
    skills: [],
    slashCommands: [],
  };
}

/** Claude lists Low to Max (Ultrathink only by prompt); Codex lists Low to Extra High; Haiku has none. */
export const EFFORT_PROVIDERS: ReadonlyArray<ServerProvider> = [
  provider(CLAUDE, "claudeAgent", [
    {
      slug: "claude-opus-5-5",
      name: "Claude Opus 5.5",
      descriptors: [
        effort(
          "effort",
          [
            ["low", "Low"],
            ["medium", "Medium"],
            ["high", "High"],
            ["max", "Max"],
            ["ultrathink", "Ultrathink"],
          ],
          "high",
          ["ultrathink"],
        ),
      ],
    },
    { slug: "claude-haiku-4-5", name: "Claude Haiku 4.5", descriptors: [] },
  ]),
  provider(CODEX, "codex", [
    {
      slug: "gpt-6.3-astra",
      name: "GPT-6.3 Astra",
      descriptors: [
        effort(
          "reasoningEffort",
          [
            ["low", "Low"],
            ["medium", "Medium"],
            ["high", "High"],
            ["xhigh", "Extra High"],
          ],
          "medium",
        ),
      ],
    },
  ]),
];

export const OPUS = createModelSelection(CLAUDE, "claude-opus-5-5");
export const OPUS_HIGH = createModelSelection(CLAUDE, "claude-opus-5-5", [
  { id: "effort", value: "high" },
]);
export const HAIKU = createModelSelection(CLAUDE, "claude-haiku-4-5");
export const ASTRA = createModelSelection(CODEX, "gpt-6.3-astra");
