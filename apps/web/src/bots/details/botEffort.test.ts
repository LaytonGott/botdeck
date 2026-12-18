import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderOptionDescriptor,
  type ServerProvider,
} from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { createModelCapabilities, createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it } from "vite-plus/test";

import {
  botEffortDescriptor,
  botEffortValue,
  keepBotEffort,
  withBotEffort,
  withShownBotEffort,
} from "./botEffort";

const CODEX = ProviderInstanceId.make("codex");
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const SETTINGS = DEFAULT_UNIFIED_SETTINGS;

function effort(
  id: string,
  levels: ReadonlyArray<string>,
  defaultLevel: string,
  extra: Partial<Extract<ProviderOptionDescriptor, { type: "select" }>> = {},
): ProviderOptionDescriptor {
  return {
    id,
    label: "Reasoning",
    type: "select",
    options: levels.map((level) => ({
      id: level,
      label: level[0]!.toUpperCase() + level.slice(1),
      ...(level === defaultLevel ? { isDefault: true } : {}),
    })),
    currentValue: defaultLevel,
    ...extra,
  };
}

function provider(
  instanceId: ProviderInstanceId,
  driver: string,
  models: ReadonlyArray<{ slug: string; descriptors: ReadonlyArray<ProviderOptionDescriptor> }>,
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
    models: models.map(({ slug, descriptors }) => ({
      slug,
      name: slug,
      isCustom: false,
      capabilities: createModelCapabilities({ optionDescriptors: descriptors }),
    })),
    skills: [],
    slashCommands: [],
  };
}

const PROVIDERS = [
  provider(CLAUDE, "claudeAgent", [
    {
      slug: "claude-opus-5-5",
      descriptors: [
        effort("effort", ["low", "medium", "high", "max", "ultrathink"], "high", {
          promptInjectedValues: ["ultrathink"],
        }),
        { id: "fastMode", label: "Fast", type: "boolean", currentValue: false },
      ],
    },
    { slug: "claude-haiku", descriptors: [] },
  ]),
  provider(CODEX, "codex", [
    {
      slug: "gpt-6.3-astra",
      descriptors: [effort("reasoningEffort", ["low", "medium", "high", "xhigh"], "medium")],
    },
  ]),
];

const OPUS = createModelSelection(CLAUDE, "claude-opus-5-5");
const ASTRA = createModelSelection(CODEX, "gpt-6.3-astra");
const HAIKU = createModelSelection(CLAUDE, "claude-haiku");
const opusAt = (value: string) =>
  createModelSelection(CLAUDE, "claude-opus-5-5", [{ id: "effort", value }]);
const astraAt = (value: string) =>
  createModelSelection(CODEX, "gpt-6.3-astra", [{ id: "reasoningEffort", value }]);

const levels = (selection: Parameters<typeof botEffortDescriptor>[0]) =>
  botEffortDescriptor(selection, PROVIDERS, SETTINGS)?.options.map((option) => option.id) ?? null;

describe("botEffortDescriptor", () => {
  it("lists only the levels the picked model offers, leaving out prompt-only ones", () => {
    expect(levels(OPUS)).toEqual(["low", "medium", "high", "max"]);
    expect(levels(ASTRA)).toEqual(["low", "medium", "high", "xhigh"]);
  });

  it("has none for a model without effort, an unknown model or no model", () => {
    expect(levels(HAIKU)).toBeNull();
    expect(levels(createModelSelection(ProviderInstanceId.make("gone"), "x"))).toBeNull();
    expect(levels(null)).toBeNull();
  });

  it("shows the selection's level, or the model's default when it has none", () => {
    expect(botEffortValue(botEffortDescriptor(OPUS, PROVIDERS, SETTINGS))).toBe("high");
    const low = createModelSelection(CLAUDE, "claude-opus-5-5", [{ id: "effort", value: "low" }]);
    expect(botEffortValue(botEffortDescriptor(low, PROVIDERS, SETTINGS))).toBe("low");
    expect(botEffortValue(null)).toBeNull();
  });

  it("shows the model's default for a stored level it does not list, or a prompt-only one", () => {
    expect(botEffortValue(botEffortDescriptor(astraAt("max"), PROVIDERS, SETTINGS))).toBe("medium");
    expect(botEffortValue(botEffortDescriptor(opusAt("ultrathink"), PROVIDERS, SETTINGS))).toBe(
      "high",
    );
  });

  it("shows the first level when the model marks no default", () => {
    const plain = [
      provider(CODEX, "codex", [
        {
          slug: "gpt-plain",
          descriptors: [effort("reasoningEffort", ["low", "high"], "none", { currentValue: "" })],
        },
      ]),
    ];
    const descriptor = botEffortDescriptor(
      createModelSelection(CODEX, "gpt-plain"),
      plain,
      SETTINGS,
    );
    expect(botEffortValue(descriptor)).toBe("low");
  });
});

describe("withShownBotEffort", () => {
  it("writes out the effort the picker shows, so a turn sends it", () => {
    expect(withShownBotEffort(OPUS, PROVIDERS, SETTINGS)).toEqual(opusAt("high"));
    expect(withShownBotEffort(astraAt("max"), PROVIDERS, SETTINGS)).toEqual(astraAt("medium"));
    expect(withShownBotEffort(opusAt("ultrathink"), PROVIDERS, SETTINGS)).toEqual(opusAt("high"));
  });

  it("keeps a listed level, and a model without effort, as they are", () => {
    const low = astraAt("low");
    expect(withShownBotEffort(low, PROVIDERS, SETTINGS)).toBe(low);
    expect(withShownBotEffort(HAIKU, PROVIDERS, SETTINGS)).toBe(HAIKU);
  });
});

describe("withBotEffort", () => {
  it("stores the effort in the selection's options, as T3 does, keeping its other options", () => {
    const fast = createModelSelection(CLAUDE, "claude-opus-5-5", [
      { id: "fastMode", value: true },
      { id: "effort", value: "low" },
    ]);
    const descriptor = botEffortDescriptor(fast, PROVIDERS, SETTINGS)!;
    expect(withBotEffort(fast, descriptor, "max")).toEqual(
      createModelSelection(CLAUDE, "claude-opus-5-5", [
        { id: "fastMode", value: true },
        { id: "effort", value: "max" },
      ]),
    );
  });
});

describe("keepBotEffort", () => {
  it("keeps the shown effort when the new model lists it, under that model's option id", () => {
    const high = createModelSelection(CLAUDE, "claude-opus-5-5", [{ id: "effort", value: "high" }]);
    expect(keepBotEffort(high, ASTRA, PROVIDERS, SETTINGS)).toEqual(
      createModelSelection(CODEX, "gpt-6.3-astra", [{ id: "reasoningEffort", value: "high" }]),
    );
  });

  it("stores the new model's default when it does not list the effort", () => {
    expect(keepBotEffort(opusAt("max"), ASTRA, PROVIDERS, SETTINGS)).toEqual(astraAt("medium"));
  });

  it("stores the new model's default when nothing was shown before", () => {
    expect(keepBotEffort(HAIKU, ASTRA, PROVIDERS, SETTINGS)).toEqual(astraAt("medium"));
    expect(keepBotEffort(null, OPUS, PROVIDERS, SETTINGS)).toEqual(opusAt("high"));
  });

  it("drops options for a model without effort", () => {
    expect(keepBotEffort(opusAt("high"), HAIKU, PROVIDERS, SETTINGS)).toEqual(HAIKU);
  });
});
