import {
  DEFAULT_UNIFIED_SETTINGS,
  type ModelSelection,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type UnifiedSettings,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { AsyncResult, Atom } from "effect/reactivity";
import { describe, expect, it, type Mock, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";

import { render } from "../../../test/render";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotPageWindow } from "../screen/BotPageWindow";
import { BotModelCard } from "./BotModelCard";
import {
  ASTRA,
  CLAUDE,
  CODEX,
  EFFORT_PROVIDERS,
  HAIKU,
  OPUS,
  OPUS_HIGH,
} from "./effortProviders.fixture";
import { KIRO_PROVIDER } from "./kiroProvider.fixture";
import { FX_PROVIDER, OPENCODE_PROVIDER, PI_PROVIDER } from "./qualifiedProviders.fixture";

const LONG_MODEL = "custom-research-model-with-a-very-long-name-for-weekend-errands-2026";
const LONG_NAME = "Weekend Errands Research Model With A Very Long Display Name 2026";
const CURRENT = createModelSelection(ProviderInstanceId.make("codex"), LONG_MODEL);
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-iynp";

type SaveModel = (values: { modelSelection: unknown }, avatar?: unknown) => Promise<{ ok: true }>;

const state = vi.hoisted(() => ({
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  settings: null as unknown as UnifiedSettings,
  save: null as unknown as Mock<SaveModel>,
  setChatModel: null as unknown as Mock<(value: unknown) => Promise<unknown>>,
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
    },
  };
});
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => state.settings) as never,
}));

// The editor reads the bot's files from the server; it opens on these values here.
vi.mock(import("../newBot/useEditBot"), () => ({
  useEditBot: () => ({
    initialValues: {
      name: "Scout",
      title: "Finds AI posts worth writing about",
      description: "",
      rules: "",
      modelSelection: null,
      environmentId: null,
    },
    initialAvatar: null,
    isPending: false,
    error: null,
    save: (values: { modelSelection: unknown }, avatar?: unknown) => state.save(values, avatar),
  }),
}));
// Saving the Model editor moves an idle chat on the same provider to the bot's model at once.
vi.mock(import("~/state/use-orchestration-command"), () => ({
  useOrchestrationCommand: (() => (value: unknown) => state.setChatModel(value)) as never,
}));

function codexProvider(): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-11-03T00:00:00.000Z",
    models: [{ slug: LONG_MODEL, name: LONG_NAME, isCustom: true, capabilities: null }],
    skills: [],
    slashCommands: [],
  };
}

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("BotModelCard layout", () => {
  it("truncates a long model name inside a 320 px column", async () => {
    const bot = makeBot({ handle: "scout", shell: { modelSelection: CURRENT } });
    state.providers = Atom.make<ReadonlyArray<ServerProvider>>([codexProvider()]);
    state.settings = DEFAULT_UNIFIED_SETTINGS;
    await page.viewport(320, 480);
    const container = document.createElement("div");
    container.className = "flex w-80 flex-col bg-background p-4 text-foreground";
    await using screen = await render(
      <div data-testid="card" className={cn(BOTS_THEME.card, "min-w-0 px-4 py-1")}>
        <BotModelCard bot={bot} value={CURRENT} onChange={() => {}} disabled={false} />
      </div>,
      { container },
    );

    const card = screen.getByTestId("card");
    for (const id of ["bot-model-row"]) {
      const row = screen.getByTestId(id).element();
      const trigger = row.querySelector<HTMLElement>("[data-chat-provider-model-picker]");
      await vi.waitFor(() => expect(trigger?.textContent, id).toContain(LONG_NAME));
      expect(trigger!.textContent, id).not.toContain(LONG_MODEL);
      const cardBox = card.element().getBoundingClientRect();
      const triggerBox = trigger!.getBoundingClientRect();
      expect(triggerBox.right, id).toBeLessThanOrEqual(cardBox.right);
      expect(triggerBox.left, id).toBeGreaterThanOrEqual(cardBox.left);
      const label = trigger!.querySelector<HTMLElement>("[data-chat-provider-model-picker-label]");
      expect(label!.scrollWidth, id).toBeGreaterThan(label!.clientWidth);
      const rowLabel = row.firstElementChild!.getBoundingClientRect();
      const center = (box: DOMRect) => box.top + box.height / 2;
      expect(Math.abs(center(rowLabel) - center(triggerBox)), id).toBeLessThanOrEqual(4);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    await screenshotBothThemes("model-card-long-name-320");
  });
});

const MODEL_SCREENSHOTS = "../../../../../.t3/screenshots/model";

/** Claude Opus 5.5 on High is the bot's model, while its chat was left on GPT-6.3 Astra. */
function botOnOpus(chat: ModelSelection | null) {
  const base = makeBot({
    manifest: { model: OPUS.model, avatar: { shape: "circle", color: "red" } },
    ...(chat ? { shell: { modelSelection: chat } } : { chat: "none" as const }),
  });
  return { ...base, project: { ...base.project, defaultModelSelection: OPUS_HIGH } };
}

async function screenshotModel(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // The avatar's blink repeats forever; wait only for the theme's color transitions.
      const transitions = document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
      await Promise.all(transitions.map((animation) => animation.finished));
      await page.screenshot({ path: `${MODEL_SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** The bot page window, open, as the shell places it. */
function placed(bot: ReturnType<typeof botOnOpus>) {
  useBotsScreenStore.setState({ detailsOpen: true });
  return <BotPageWindow bot={bot} />;
}

/** Every control in the bot page that shows a model picker. */
function modelPickers(): Element[] {
  return [...document.querySelectorAll("[role=dialog] [data-chat-provider-model-picker]")];
}

function setupPanel() {
  state.providers = Atom.make(EFFORT_PROVIDERS);
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.save = vi.fn<SaveModel>(async () => ({ ok: true as const }));
  state.setChatModel = vi.fn<(value: unknown) => Promise<unknown>>(async () =>
    AsyncResult.success(undefined),
  );
  return {
    [Symbol.dispose]: () => useBotsScreenStore.setState(useBotsScreenStore.getInitialState(), true),
  };
}

it("shows the bot's model on Settings, and edits model and effort in one Model card", async () => {
  using _panel = setupPanel();
  await page.viewport(1277, 736);
  // The chat was left on GPT-6.3 Astra at Extra High.
  const chatModel = createModelSelection(CODEX, "gpt-6.3-astra", [
    { id: "reasoningEffort", value: "xhigh" },
  ]);
  await using screen = await render(placed(botOnOpus(chatModel)));

  const row = screen.getByTestId("bot-row-model");
  await expect.element(row.getByText("Claude Opus 5.5", { exact: true })).toBeVisible();
  // The page names only the model; its effort shows in the editor.
  expect(row.element().textContent).toBe("ModelClaude Opus 5.5");
  expect(modelPickers()).toHaveLength(0);

  await row.click();
  const model = screen.getByRole("group", { name: "Model" });
  const effort = screen.getByRole("combobox", { name: "Effort" });
  await expect
    .element(model.getByRole("button", { name: "Claude Opus 5.5", exact: true }))
    .toBeVisible();
  await expect.element(effort).toHaveTextContent("High");
  expect(modelPickers()).toHaveLength(1);
  expect(document.body.innerText).not.toMatch(/This chat|New chats|next message/i);
  // The two pickers share one column and one right edge.
  const picker = modelPickers()[0]!.getBoundingClientRect();
  const effortBox = effort.element().getBoundingClientRect();
  expect(Math.abs(picker.left - effortBox.left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(picker.right - effortBox.right)).toBeLessThanOrEqual(0.5);
  await screenshotModel("drawer-model-editor");

  await effort.click();
  const levels = page.getByRole("listbox");
  await expect.element(levels.getByRole("option", { name: "Max" })).toBeVisible();
  expect(
    levels
      .getByRole("option")
      .elements()
      .map((option) => option.textContent?.trim()),
  ).toEqual(["Low", "Medium", "High", "Max"]);
  await screenshotModel("drawer-effort-menu");
  await levels.getByRole("option", { name: "Max" }).click();
  await expect.element(effort).toHaveTextContent("Max");

  // GPT-6.3 Astra has no Max, so it starts on its own default effort.
  await model.getByRole("button", { name: "Claude Opus 5.5", exact: true }).click();
  await page.getByRole("button", { name: /Codex/ }).click();
  await page.getByRole("option", { name: /Astra/ }).click();
  await expect
    .element(model.getByRole("button", { name: "GPT-6.3 Astra", exact: true }))
    .toBeVisible();
  await expect.element(effort).toHaveTextContent("Medium");

  await screen.getByRole("button", { name: "Save", exact: true }).click();
  await vi.waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  // The effort the picker shows is stored with the model, so turns send it.
  const astraMedium = createModelSelection(CODEX, "gpt-6.3-astra", [
    { id: "reasoningEffort", value: "medium" },
  ]);
  expect(state.save.mock.calls[0]![0].modelSelection).toEqual(astraMedium);
  // The chat already runs on this Codex instance, so its model moves now, not with the next message.
  await vi.waitFor(() => expect(state.setChatModel).toHaveBeenCalledOnce());
  expect(state.setChatModel.mock.calls[0]![0]).toMatchObject({
    input: { modelSelection: astraMedium },
  });
});

it("saves the effort the picker shows, never a stored level the model does not list", async () => {
  using _panel = setupPanel();
  await page.viewport(1277, 736);
  const base = botOnOpus(null);
  // Stored by hand: GPT-6.3 Astra lists no Max, so the picker falls back to its default.
  const stored = createModelSelection(CODEX, "gpt-6.3-astra", [
    { id: "reasoningEffort", value: "max" },
  ]);
  const bot = { ...base, project: { ...base.project, defaultModelSelection: stored } };
  await using screen = await render(placed(bot));

  await screen.getByTestId("bot-row-model").click();
  await expect
    .element(screen.getByRole("combobox", { name: "Effort" }))
    .toHaveTextContent("Medium");
  await screen.getByRole("button", { name: "Save", exact: true }).click();

  await vi.waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0]![0].modelSelection).toEqual(
    createModelSelection(CODEX, "gpt-6.3-astra", [{ id: "reasoningEffort", value: "medium" }]),
  );
});

it("saves a picked effort with the bot's model, and leaves a chat on another provider to the next message", async () => {
  using _panel = setupPanel();
  await page.viewport(1277, 736);
  await using screen = await render(placed(botOnOpus(ASTRA)));

  await screen.getByTestId("bot-row-model").click();
  await screen.getByRole("combobox", { name: "Effort" }).click();
  await page.getByRole("listbox").getByRole("option", { name: "Low" }).click();
  await screen.getByRole("button", { name: "Save", exact: true }).click();

  await vi.waitFor(() => expect(state.save).toHaveBeenCalledOnce());
  expect(state.save.mock.calls[0]![0].modelSelection).toEqual(
    createModelSelection(CLAUDE, "claude-opus-5-5", [{ id: "effort", value: "low" }]),
  );
  // The chat runs Codex; T3 switches provider instances on a turn, which sends the bot's model.
  expect(state.setChatModel).not.toHaveBeenCalled();
});

it("names a no-chat bot's model on Settings, and hides Effort for a model without levels", async () => {
  using _panel = setupPanel();
  await page.viewport(1277, 736);
  const base = botOnOpus(null);
  const bot = { ...base, project: { ...base.project, defaultModelSelection: HAIKU } };
  await using screen = await render(placed(bot));

  const row = screen.getByTestId("bot-row-model");
  await expect.element(row.getByText("Claude Haiku 4.5", { exact: true })).toBeVisible();
  await row.click();
  await expect
    .element(
      screen
        .getByRole("group", { name: "Model" })
        .getByRole("button", { name: "Claude Haiku 4.5", exact: true }),
    )
    .toBeVisible();
  await expect.element(screen.getByTestId("bot-effort-row")).not.toBeInTheDocument();
  expect(document.body.innerText).not.toMatch(/claude-haiku-4-5/);
});

it("lines the editor's Save up with the card's right edge", async () => {
  using _panel = setupPanel();
  await page.viewport(1277, 736);
  await using screen = await render(placed(botOnOpus(ASTRA)));

  await screen.getByTestId("bot-edit-profile").click();
  const save = screen.getByRole("button", { name: "Save", exact: true });
  await expect.element(save).toBeVisible();
  const card = document.querySelector<HTMLElement>("[role=dialog] form fieldset")!;
  expect(
    Math.abs(save.element().getBoundingClientRect().right - card.getBoundingClientRect().right),
  ).toBeLessThanOrEqual(1);
});

const LABEL_SCREENSHOTS = "../../../../../.t3/screenshots/bot-820t";
const KIRO_ON: UnifiedSettings = {
  ...DEFAULT_UNIFIED_SETTINGS,
  // Kiro, fx, Pi and OpenCode are off until their instances are turned on.
  providerInstances: Object.fromEntries(
    [KIRO_PROVIDER, FX_PROVIDER, PI_PROVIDER, OPENCODE_PROVIDER].map((provider) => [
      provider.instanceId,
      { driver: provider.driver, enabled: true },
    ]),
  ),
};

async function screenshotLabel(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      const transitions = document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
      await Promise.all(transitions.map((animation) => animation.finished));
      await page.screenshot({ path: `${LABEL_SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

it.each([
  {
    case: "an ID-only model (Kiro's default entry)",
    model: createModelSelection(KIRO_PROVIDER.instanceId, "default"),
    label: "Claude Sonnet 4.5",
    shot: "kiro-default",
  },
  {
    case: "an fx model named by its backend-qualified ID",
    model: createModelSelection(FX_PROVIDER.instanceId, "codex:gpt-5.4-mini"),
    label: "GPT-5.4 Mini",
    shot: null,
  },
  {
    case: "an fx gateway model named by its vendor path",
    model: createModelSelection(FX_PROVIDER.instanceId, "gateway:anthropic/claude-sonnet-5.5"),
    label: "Anthropic Claude Sonnet 5.5",
    shot: null,
  },
  {
    case: "an fx model with a tag after its backend",
    model: createModelSelection(FX_PROVIDER.instanceId, "local:llama3:70b"),
    label: "Llama3 70b",
    shot: null,
  },
  {
    case: "an fx endpoint model whose ID starts with the endpoint",
    model: createModelSelection(FX_PROVIDER.instanceId, "local:local-model"),
    label: "Local Model",
    shot: "fx-local-model",
  },
  {
    case: "an OpenCode model named by its ID after the provider",
    model: createModelSelection(OPENCODE_PROVIDER.instanceId, "router/Qwen3-32B"),
    label: "Qwen3 32B",
    shot: null,
  },
  {
    case: "a real name that starts with its sub-provider",
    model: createModelSelection(OPENCODE_PROVIDER.instanceId, "mistral/mistral-large-latest"),
    label: "Mistral Large",
    shot: null,
  },
  {
    case: "a nameless Pi model",
    model: createModelSelection(PI_PROVIDER.instanceId, "anthropic/claude-sonnet-4"),
    label: "Claude Sonnet 4",
    shot: null,
  },
  {
    case: "a nameless Pi model whose ID starts with its provider",
    model: createModelSelection(PI_PROVIDER.instanceId, "demo/demo-model"),
    label: "Demo Model",
    shot: null,
  },
  {
    case: "an unlisted model",
    model: createModelSelection(CODEX, "gpt-retired"),
    label: "Unlisted model",
    shot: null,
  },
  {
    case: "a named model",
    model: HAIKU,
    label: "Claude Haiku 4.5",
    shot: "named",
  },
])("names $case the same in the Model row, the card trigger and the picker", async (input) => {
  using _panel = setupPanel();
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([
    ...EFFORT_PROVIDERS,
    KIRO_PROVIDER,
    FX_PROVIDER,
    PI_PROVIDER,
    OPENCODE_PROVIDER,
  ]);
  state.settings = KIRO_ON;
  await page.viewport(1277, 736);
  const base = botOnOpus(null);
  const bot = { ...base, project: { ...base.project, defaultModelSelection: input.model } };
  await using screen = await render(placed(bot));

  const row = screen.getByTestId("bot-row-model");
  await expect.element(row).toHaveTextContent(`Model${input.label}`);
  if (input.shot) await screenshotLabel(`details-${input.shot}`);

  await row.click();
  const trigger = screen
    .getByRole("group", { name: "Model" })
    .getByRole("button", { name: input.label, exact: true });
  await expect.element(trigger).toBeVisible();
  if (input.shot) await screenshotLabel(`model-card-${input.shot}`);

  await trigger.click();
  // The row names its provider after the model for screen readers.
  const name = new RegExp(`^${input.label.replaceAll(".", "\\.")}\\s*,`);
  const option = page.getByRole("listbox").getByRole("option", { name });
  await expect.element(option).toBeVisible();
  await expect.element(option).toHaveAttribute("aria-selected", "true");
  // No raw model ID anywhere: Kiro's entry stands for claude-sonnet-4.5.
  expect(document.body.innerText).not.toMatch(
    /gpt-retired|claude-sonnet-4|claude-haiku-4-5|gpt-5\.4-mini|codex:|gateway:|local:|anthropic\/|demo-model|local-model|llama3:|Qwen3-32B|router\/|mistral-large|mistral\//,
  );
});
