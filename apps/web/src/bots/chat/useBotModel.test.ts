import {
  DEFAULT_MODEL,
  type ModelSelection,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import { Atom } from "effect/reactivity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import type { Bot } from "../botRoster";
import { botModelLabel } from "../details/botModelName";
import {
  CODEX as EFFORT_CODEX,
  EFFORT_PROVIDERS,
  OPUS_HIGH,
} from "../details/effortProviders.fixture";
import { makeBot, makeBotProject } from "../testing/fixtures";
import { listedEnvironmentModel, resolveBotModel } from "./botModel";
import { useBotModel } from "./useBotModel";

const CODEX = ProviderInstanceId.make("codex");
const CLAUDE = ProviderInstanceId.make("claudeAgent");

const mocks = vi.hoisted(() => ({
  environmentDefault: null as ModelSelection | null,
  providers: [] as ReadonlyArray<ServerProvider>,
}));

vi.mock("../empty/useDefaultBotModel", () => ({
  useDefaultBotModel: () => mocks.environmentDefault,
}));
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => Atom.make(mocks.providers)) as never,
    },
  };
});

function provider(
  instanceId: ProviderInstanceId,
  driver: string,
  models: ReadonlyArray<{ slug: string; name: string; aliases?: ReadonlyArray<string> }>,
): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-08T00:00:00.000Z",
    models: models.map((model) => ({ ...model, isCustom: false, capabilities: null })),
    skills: [],
    slashCommands: [],
  };
}

// The Codex catalog this environment lists; it does not include DEFAULT_MODEL.
const PROVIDERS = [
  provider(CODEX, "codex", [{ slug: "gpt-6.2-sol", name: "GPT-6.2 Sol" }]),
  provider(CLAUDE, "claudeAgent", [{ slug: "claude-opus-5-5", name: "Claude Opus 5.5" }]),
];

/** A bot with no model of its own, so it inherits the environment's. */
function inheritingBot(
  chat: "none" | "idle",
  shell: Partial<{ modelSelection: ModelSelection }> = {},
) {
  return makeBot({ chat, manifest: { provider: "", model: "" }, shell });
}

function readModels(bot: Bot) {
  let result: { model: ModelSelection | null } | undefined;
  function Probe() {
    result = { model: useBotModel(bot) };
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return result!;
}

const LABELS = { notSet: "Not set", defaultModel: "Default model", unlisted: "Unlisted model" };

function nameOf(
  selection: ModelSelection | null,
  providers: ReadonlyArray<ServerProvider> = PROVIDERS,
) {
  return botModelLabel(selection, providers, DEFAULT_UNIFIED_SETTINGS, LABELS);
}

const listed = (environmentDefault: ModelSelection | null) =>
  listedEnvironmentModel(environmentDefault, mocks.providers, DEFAULT_UNIFIED_SETTINGS);

function withProject(bot: Bot, defaultModelSelection: ModelSelection) {
  return { ...bot, project: makeBotProject({ ...bot.project, defaultModelSelection }) };
}

beforeEach(() => {
  mocks.environmentDefault = null;
  mocks.providers = PROVIDERS;
});

it("previews a listed model when the environment default is not in the catalog", () => {
  const model = listed(createModelSelection(CODEX, DEFAULT_MODEL));

  expect(model).toEqual(createModelSelection(CODEX, "gpt-6.2-sol"));
  expect(nameOf(model)).toBe("GPT-6.2 Sol");
});

it("keeps the environment default when the catalog lists it", () => {
  const model = listed(createModelSelection(CLAUDE, "claude-opus-5-5"));

  expect(model).toEqual(createModelSelection(CLAUDE, "claude-opus-5-5"));
  expect(nameOf(model)).toBe("Claude Opus 5.5");
});

it("calls the default unlisted before the providers load, never by its ID", () => {
  mocks.providers = [];
  const model = listed(createModelSelection(CODEX, DEFAULT_MODEL));

  expect(model).toEqual(createModelSelection(CODEX, DEFAULT_MODEL));
  expect(nameOf(model, [])).toBe("Unlisted model");
});

it("uses the default for a bot whose project and bot.json name no model", () => {
  mocks.environmentDefault = createModelSelection(CLAUDE, "claude-opus-5-5");
  expect(readModels(inheritingBot("none")).model).toEqual(mocks.environmentDefault);
});

it("prefers the bot's own model, effort included, over the environment's", () => {
  mocks.environmentDefault = createModelSelection(CLAUDE, "claude-opus-5-5");
  const own = createModelSelection(CODEX, "gpt-6.2-sol", [{ id: "reasoningEffort", value: "low" }]);
  const bot = withProject(makeBot({ chat: "none" }), own);

  expect(readModels(bot)).toEqual({ model: own });
});

it("is the bot's model even when its chat runs another one, so the next message moves the chat", () => {
  const own = createModelSelection(CLAUDE, "claude-opus-5-5");
  const chatModel = createModelSelection(CODEX, "gpt-6.2-sol");
  const bot = withProject(makeBot({ chat: "idle", shell: { modelSelection: chatModel } }), own);

  expect(bot.chat?.modelSelection).toEqual(chatModel);
  expect(readModels(bot)).toEqual({ model: own });
});

it("takes the bot.json model when the project has none and the provider lists it", () => {
  mocks.environmentDefault = createModelSelection(CLAUDE, "claude-opus-5-5");
  const bot = makeBot({ chat: "none", manifest: { provider: "codex", model: "gpt-6.2-sol" } });
  expect(bot.project.defaultModelSelection).toBeNull();

  expect(readModels(bot).model).toEqual(createModelSelection(CODEX, "gpt-6.2-sol"));
});

it("skips a bot.json model the provider does not list, or one without a usable provider", () => {
  mocks.environmentDefault = createModelSelection(CLAUDE, "claude-opus-5-5");
  // The fixture manifest names codex/gpt-test, which the Codex catalog does not list.
  expect(readModels(makeBot({ chat: "none" })).model).toEqual(mocks.environmentDefault);
  for (const manifest of [
    { provider: null, model: "gpt-6.2-sol" },
    { provider: "codex", model: null },
    { provider: "invalid slug", model: "gpt-6.2-sol" },
  ]) {
    expect(readModels(makeBot({ chat: "none", manifest })).model).toEqual(mocks.environmentDefault);
  }
});

it("is null until some model resolves", () => {
  expect(readModels(inheritingBot("none")).model).toBeNull();
});

it("writes out the effort the picker shows for the project and bot.json models", () => {
  const bot = makeBot({ manifest: { provider: "claudeAgent", model: "claude-opus-5-5" } });
  const settings = DEFAULT_UNIFIED_SETTINGS;
  expect(resolveBotModel(bot, null, EFFORT_PROVIDERS, settings)).toEqual(OPUS_HIGH);
  const unsupported = createModelSelection(EFFORT_CODEX, "gpt-6.3-astra", [
    { id: "reasoningEffort", value: "max" },
  ]);
  expect(resolveBotModel(withProject(bot, unsupported), null, EFFORT_PROVIDERS, settings)).toEqual(
    createModelSelection(EFFORT_CODEX, "gpt-6.3-astra", [
      { id: "reasoningEffort", value: "medium" },
    ]),
  );
});

it("keeps an environment default given as an alias whose model is not listed first", () => {
  mocks.providers = [
    provider(CLAUDE, "claudeAgent", [
      { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      { slug: "claude-opus-5-5", name: "Claude Opus 5.5", aliases: ["opus"] },
    ]),
  ];
  const model = listed(createModelSelection(CLAUDE, "opus"));

  expect(model).toEqual(createModelSelection(CLAUDE, "opus"));
  expect(nameOf(model, mocks.providers)).toBe("Claude Opus 5.5");
});

it("keeps a saved Codex default given by its retired slug instead of the first listed model", () => {
  mocks.providers = [
    provider(CLAUDE, "claudeAgent", [{ slug: "claude-opus-5-5", name: "Claude Opus 5.5" }]),
    provider(CODEX, "codex", [
      { slug: "gpt-6.2-sol", name: "GPT-6.2 Sol" },
      { slug: "gpt-5.4", name: "GPT-5.4" },
    ]),
  ];
  const model = listed(createModelSelection(CODEX, "gpt-5-codex"));

  expect(model).toEqual(createModelSelection(CODEX, "gpt-5-codex"));
  expect(nameOf(model, mocks.providers)).toBe("GPT-5.4");
});
