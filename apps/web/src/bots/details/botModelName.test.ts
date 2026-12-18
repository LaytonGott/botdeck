import {
  ANTIGRAVITY_DEFAULT_MODEL,
  type ModelSelection,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it } from "vite-plus/test";

import { getDisplayModelName } from "~/components/chat/providerIconUtils";

import { botModelLabel, botPickerOptionName, catalogModel } from "./botModelName";
import { KIRO_PROVIDER } from "./kiroProvider.fixture";
import { FX_PROVIDER, OPENCODE_PROVIDER, PI_PROVIDER } from "./qualifiedProviders.fixture";

const CODEX = ProviderInstanceId.make("codex");
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const KIRO = ProviderInstanceId.make("kiro");
const ANTIGRAVITY = ProviderInstanceId.make("antigravity");
const REPLAY = ProviderInstanceId.make("devReplay");
const FX = FX_PROVIDER.instanceId;
const PI = PI_PROVIDER.instanceId;
const OPENCODE = OPENCODE_PROVIDER.instanceId;
const LABELS = { notSet: "Not set", defaultModel: "Default model", unlisted: "Unlisted model" };

function provider(
  instanceId: ProviderInstanceId,
  driver: string,
  models: ReadonlyArray<
    Pick<ServerProviderModel, "slug" | "name"> &
      Partial<Pick<ServerProviderModel, "shortName" | "aliases" | "isDefault" | "isCustom">>
  >,
): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-05T00:00:00.000Z",
    models: models.map((model) => ({ isCustom: false, ...model, capabilities: null })),
    skills: [],
    slashCommands: [],
  };
}

const CODEX_PROVIDER = provider(CODEX, "codex", [
  { slug: "gpt-6-astra", name: "GPT-6 Astra" },
  { slug: "gpt-5.4", name: "GPT-5.4" },
]);
const CLAUDE_PROVIDER = provider(CLAUDE, "claudeAgent", [
  { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", shortName: "Sonnet 5.5" },
  { slug: "claude-opus-5-5", name: "Claude Opus 5.5", aliases: ["opus"] },
]);
const SETTINGS = DEFAULT_UNIFIED_SETTINGS;

function label(
  selection: ModelSelection | null,
  providers: ReadonlyArray<ServerProvider>,
  settings: UnifiedSettings = SETTINGS,
) {
  return botModelLabel(selection, providers, settings, LABELS);
}

describe("botModelLabel", () => {
  it.each([
    {
      rule: "listed with a name",
      selection: createModelSelection(CLAUDE, "claude-opus-5-5"),
      providers: [CLAUDE_PROVIDER],
      expected: "Claude Opus 5.5",
    },
    {
      rule: "listed with a full name beside a short one",
      selection: createModelSelection(CLAUDE, "claude-sonnet-5-5"),
      providers: [CLAUDE_PROVIDER],
      expected: "Claude Sonnet 5.5",
    },
    {
      rule: "ID-only",
      selection: createModelSelection(CODEX, "gpt-6-astra"),
      providers: [provider(CODEX, "codex", [{ slug: "gpt-6-astra", name: "gpt-6-astra" }])],
      expected: "GPT-6 Astra",
    },
    {
      rule: "ID-only Claude model with a split version",
      selection: createModelSelection(CLAUDE, "claude-opus-5-5"),
      providers: [
        provider(CLAUDE, "claudeAgent", [{ slug: "claude-opus-5-5", name: "claude-opus-5-5" }]),
      ],
      expected: "Claude Opus 5.5",
    },
    {
      rule: "nameless",
      selection: createModelSelection(CODEX, "gpt-5.1-codex-max"),
      providers: [provider(CODEX, "codex", [{ slug: "gpt-5.1-codex-max", name: "" }])],
      expected: "GPT-5.1 Codex Max",
    },
    {
      rule: "recased Codex ID",
      selection: createModelSelection(CODEX, "gpt-6-astra"),
      providers: [provider(CODEX, "codex", [{ slug: "gpt-6-astra", name: "GPT-6-Astra" }])],
      expected: "GPT-6 Astra",
    },
    {
      rule: "server-reported custom",
      selection: createModelSelection(CODEX, "gpt-house-tune"),
      providers: [
        provider(CODEX, "codex", [
          { slug: "gpt-6-astra", name: "GPT-6 Astra" },
          { slug: "gpt-house-tune", name: "gpt-house-tune", isCustom: true },
        ]),
      ],
      expected: "GPT House Tune",
    },
    {
      rule: "custom model with a tag",
      selection: createModelSelection(CODEX, "llama3:70b"),
      providers: [provider(CODEX, "codex", [{ slug: "llama3:70b", name: "llama3:70b" }])],
      expected: "Llama3 70b",
    },
    {
      rule: "ID-only model whose ID holds a colon",
      selection: createModelSelection(CLAUDE, "gw--model:free"),
      providers: [
        provider(CLAUDE, "claudeAgent", [{ slug: "gw--model:free", name: "gw--model:free" }]),
      ],
      expected: "Gw Model Free",
    },
    {
      rule: "fx model with a tag after its backend",
      selection: createModelSelection(FX, "local:llama3:70b"),
      providers: [FX_PROVIDER],
      expected: "Llama3 70b",
    },
    {
      rule: "nameless model with an unconfirmed prefix",
      selection: createModelSelection(FX, "codex:gpt-5.4-mini"),
      providers: [provider(FX, "fx", [{ slug: "codex:gpt-5.4-mini", name: "" }])],
      expected: "Codex GPT-5.4 Mini",
    },
    {
      rule: "fx backend-qualified ID-only",
      selection: createModelSelection(FX, "codex:gpt-5.4-mini"),
      providers: [FX_PROVIDER],
      expected: "GPT-5.4 Mini",
    },
    {
      rule: "fx gateway model named by its vendor path",
      selection: createModelSelection(FX, "gateway:anthropic/claude-sonnet-5.5"),
      providers: [FX_PROVIDER],
      expected: "Anthropic Claude Sonnet 5.5",
    },
    {
      rule: "fx default entry named by the model it runs",
      selection: createModelSelection(FX, "default"),
      providers: [FX_PROVIDER],
      expected: "Default (GPT-5.5)",
    },
    {
      rule: "fx endpoint model whose ID starts with the endpoint",
      selection: createModelSelection(FX, "local:local-model"),
      providers: [FX_PROVIDER],
      expected: "Local Model",
    },
    {
      rule: "fx endpoint model whose ID is one word",
      selection: createModelSelection(FX, "local:model"),
      providers: [FX_PROVIDER],
      expected: "Model",
    },
    {
      rule: "OpenCode model named by its ID after the provider",
      selection: createModelSelection(OPENCODE, "router/Qwen3-32B"),
      providers: [OPENCODE_PROVIDER],
      expected: "Qwen3 32B",
    },
    {
      rule: "OpenCode model with a real name",
      selection: createModelSelection(OPENCODE, "anthropic/claude-sonnet-4"),
      providers: [OPENCODE_PROVIDER],
      expected: "Claude Sonnet 4",
    },
    {
      rule: "Pi nameless model named by its full slug",
      selection: createModelSelection(PI, "anthropic/claude-sonnet-4"),
      providers: [PI_PROVIDER],
      expected: "Claude Sonnet 4",
    },
    {
      rule: "Pi nameless model whose ID starts with its provider",
      selection: createModelSelection(PI, "demo/demo-model"),
      providers: [PI_PROVIDER],
      expected: "Demo Model",
    },
    {
      rule: "Pi real name, shown as written",
      selection: createModelSelection(PI, "openai/gpt-6-astra"),
      providers: [PI_PROVIDER],
      expected: "openai: GPT-6 Astra",
    },
    {
      rule: "real name that starts with its sub-provider",
      selection: createModelSelection(OPENCODE, "mistral/mistral-large-latest"),
      providers: [OPENCODE_PROVIDER],
      expected: "Mistral Large",
    },
    {
      rule: "Kiro default entry",
      selection: createModelSelection(KIRO, "default"),
      providers: [KIRO_PROVIDER],
      expected: "Claude Sonnet 4.5",
    },
    {
      rule: "Kiro default entry chosen by the model ID it stands for",
      selection: createModelSelection(KIRO, "claude-sonnet-4.5"),
      providers: [KIRO_PROVIDER],
      expected: "Claude Sonnet 4.5",
    },
    {
      rule: '"default" ID with no name',
      selection: createModelSelection(KIRO, "default"),
      providers: [provider(KIRO, "kiro", [{ slug: "default", name: "" }])],
      expected: "Default model",
    },
    {
      rule: '"default" ID named only "default"',
      selection: createModelSelection(KIRO, "default"),
      providers: [provider(KIRO, "kiro", [{ slug: "default", name: "default" }])],
      expected: "Default model",
    },
    {
      rule: "alias",
      selection: createModelSelection(CLAUDE, "opus"),
      providers: [CLAUDE_PROVIDER],
      expected: "Claude Opus 5.5",
    },
    {
      rule: "retired slug",
      selection: createModelSelection(CODEX, "gpt-5-codex"),
      providers: [CODEX_PROVIDER],
      expected: "GPT-5.4",
    },
    {
      rule: "unlisted",
      selection: createModelSelection(CODEX, "gpt-unknown"),
      providers: [CODEX_PROVIDER],
      expected: "Unlisted model",
    },
    {
      rule: "provider missing",
      selection: createModelSelection(ProviderInstanceId.make("gone"), "gpt-6.2-sol"),
      providers: [CODEX_PROVIDER],
      expected: "Unlisted model",
    },
    {
      rule: "no providers at all",
      selection: createModelSelection(CODEX, "gpt-6-astra"),
      providers: [],
      expected: "Unlisted model",
    },
    {
      rule: "not set",
      selection: null,
      providers: [CODEX_PROVIDER],
      expected: "Not set",
    },
    {
      rule: "dev replay",
      selection: createModelSelection(REPLAY, "question"),
      providers: [
        {
          ...provider(REPLAY, "acpRegistry", [{ slug: "question", name: "Question" }]),
          displayName: "Replay (dev)",
        },
      ],
      expected: "Replay (dev)",
    },
  ])("$rule reads $expected", ({ selection, providers, expected }) => {
    expect(label(selection, providers)).toBe(expected);
  });

  it("names Antigravity's default by the account model it stands for, as the picker does", () => {
    const sonnet = { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", shortName: "Sonnet" };
    const pro = { slug: "gemini-3.5-pro", name: "Gemini 3.5 Pro", shortName: "Gemini Pro" };
    const selection = createModelSelection(ANTIGRAVITY, ANTIGRAVITY_DEFAULT_MODEL);
    const byAlias = provider(ANTIGRAVITY, "antigravity", [
      { slug: ANTIGRAVITY_DEFAULT_MODEL, name: "Default" },
      { ...sonnet, isDefault: true },
      { ...pro, aliases: [ANTIGRAVITY_DEFAULT_MODEL] },
    ]);
    expect(label(selection, [byAlias])).toBe("Gemini 3.5 Pro");

    const byDefaultFlag = provider(ANTIGRAVITY, "antigravity", [
      { slug: ANTIGRAVITY_DEFAULT_MODEL, name: "Default" },
      pro,
      { ...sonnet, isDefault: true },
    ]);
    expect(label(selection, [byDefaultFlag])).toBe("Claude Sonnet 5.5");
  });

  it("names a settings custom model by the name its settings give it", () => {
    const settings: UnifiedSettings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [CODEX]: {
          driver: ProviderDriverKind.make("codex"),
          config: { customModels: [{ slug: "gpt-house-tune", name: "House Tune" }] },
        },
      },
    };
    const selection = createModelSelection(CODEX, "gpt-house-tune");
    expect(label(selection, [CODEX_PROVIDER], settings)).toBe("House Tune");
  });

  it("shows a name set in settings exactly as written, even when it looks like an ID", () => {
    const settings: UnifiedSettings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [CODEX]: {
          driver: ProviderDriverKind.make("codex"),
          config: { customModels: [{ slug: "gpt-house-tune", name: "fast" }] },
        },
      },
    };
    const selection = createModelSelection(CODEX, "gpt-house-tune");
    expect(label(selection, [CODEX_PROVIDER], settings)).toBe("fast");
  });

  it("formats only fx's default entry, never a custom name shaped like it", () => {
    const settings: UnifiedSettings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [CODEX]: {
          driver: ProviderDriverKind.make("codex"),
          config: { customModels: [{ slug: "gpt-house-tune", name: "Default (fast)" }] },
        },
      },
    };
    const selection = createModelSelection(CODEX, "gpt-house-tune");
    expect(label(selection, [CODEX_PROVIDER], settings)).toBe("Default (fast)");
    expect(label(createModelSelection(FX, "default"), [FX_PROVIDER])).toBe("Default (GPT-5.5)");
  });

  it("gives every model in one provider's catalog its own label", () => {
    for (const catalog of [
      CODEX_PROVIDER,
      CLAUDE_PROVIDER,
      KIRO_PROVIDER,
      FX_PROVIDER,
      PI_PROVIDER,
      OPENCODE_PROVIDER,
    ]) {
      const labels = catalog.models.map((model) =>
        label(createModelSelection(catalog.instanceId, model.slug), [catalog]),
      );
      expect(new Set(labels).size, catalog.instanceId).toBe(catalog.models.length);
      expect(labels, catalog.instanceId).not.toContain(LABELS.unlisted);
    }
  });

  it("names a picker option from its own entry without resolving the catalog again", () => {
    const [option] = FX_PROVIDER.models;
    const selection = createModelSelection(FX, "default");
    expect(botModelLabel(selection, [], SETTINGS, LABELS, option)).toBe("Default (GPT-5.5)");
    expect(botModelLabel(selection, [FX_PROVIDER], SETTINGS, LABELS, null)).toBe("Unlisted model");
  });

  it("keeps models that share a tag apart", () => {
    const providers = [
      provider(CODEX, "codex", [
        { slug: "llama3:70b", name: "llama3:70b" },
        { slug: "qwen3:70b", name: "qwen3:70b" },
      ]),
    ];
    const names = ["llama3:70b", "qwen3:70b"].map((model) =>
      label(createModelSelection(CODEX, model), providers),
    );
    expect(names).toEqual(["Llama3 70b", "Qwen3 70b"]);
  });

  it("names a model the same by its own slug and by a retired slug", () => {
    for (const model of ["gpt-5.4", "gpt-5-codex"]) {
      expect(label(createModelSelection(CODEX, model), [CODEX_PROVIDER])).toBe("GPT-5.4");
    }
  });
});

describe("catalogModel", () => {
  it("resolves an alias only inside its own provider instance", () => {
    const alias = createModelSelection(CLAUDE, "opus");
    expect(catalogModel(alias, [CLAUDE_PROVIDER], SETTINGS)?.slug).toBe("claude-opus-5-5");
    expect(catalogModel(createModelSelection(CODEX, "opus"), [CLAUDE_PROVIDER], SETTINGS)).toBe(
      null,
    );
  });

  it("finds Kiro's default entry by its slug and by the model ID it stands for", () => {
    for (const model of ["default", "claude-sonnet-4.5"]) {
      const selection = createModelSelection(KIRO, model);
      expect(catalogModel(selection, [KIRO_PROVIDER], SETTINGS)?.slug).toBe("default");
    }
  });
});

describe("botPickerOptionName", () => {
  it("lets the picker row show the label even when it starts with the sub-provider", () => {
    for (const [label, subProvider] of [
      ["Demo Model", "demo"],
      ["Claude Sonnet 4", "anthropic"],
      ["GPT-5.4 Mini", undefined],
    ] as const) {
      const name = botPickerOptionName(label, subProvider);
      expect(getDisplayModelName({ slug: "", name, subProvider })).toBe(label);
    }
    expect(botPickerOptionName("Claude Sonnet 4", "anthropic")).toBe("Claude Sonnet 4");
  });
});
