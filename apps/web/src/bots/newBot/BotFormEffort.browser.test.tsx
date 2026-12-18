import type { ModelSelection } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { render } from "../../../test/render";
import { CLAUDE, CODEX, OPUS_HIGH } from "../details/effortProviders.fixture";
import { BotForm } from "./BotForm";
import type { EnvironmentDefaultModelProps } from "./EnvironmentDefaultModel";
import { EMPTY_BOT_FORM_VALUES, type BotFormValues } from "./botFormValues";

const SCREENSHOTS = "../../../../../.t3/screenshots/model";

const picker = vi.hoisted(() => ({ real: false }));

vi.mock("~/state/environments", () => ({
  useEnvironments: () => ({
    environments: [
      { environmentId: "env-a", label: "This PC", connection: { phase: "connected" } },
    ],
  }),
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { EFFORT_PROVIDERS } = await import("../details/effortProviders.fixture");
  const providers = Atom.make(EFFORT_PROVIDERS);
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => providers) as never,
    },
  };
});
vi.mock(import("~/hooks/useSettings"), async (original) => {
  const { DEFAULT_UNIFIED_SETTINGS } = await import("@t3tools/contracts");
  return {
    ...(await original()),
    useEnvironmentSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
  };
});
// A native select stands in for the model menu; the real BotModelField turns a pick into the
// selection it reports. The screenshot shows the real trigger.
vi.mock(import("~/components/chat/ProviderModelPicker"), async (original) => {
  const actual = await original();
  const { ProviderInstanceId } = await import("@t3tools/contracts");
  const options = [
    ["claudeAgent", "claude-opus-5-5", "Claude Opus 5.5"],
    ["claudeAgent", "claude-haiku-4-5", "Claude Haiku 4.5"],
    ["codex", "gpt-6.3-astra", "GPT-6.3 Astra"],
  ] as const;
  return {
    ...actual,
    ProviderModelPicker: ((props: Parameters<typeof actual.ProviderModelPicker>[0]) =>
      picker.real ? (
        <actual.ProviderModelPicker {...props} />
      ) : (
        <select
          aria-label="Model picker"
          className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm text-foreground"
          disabled={props.disabled}
          value={`${props.activeInstanceId}/${props.model}`}
          onChange={(event) => {
            const option = options[event.currentTarget.selectedIndex]!;
            props.onInstanceModelChange(ProviderInstanceId.make(option[0]), option[1]);
          }}
        >
          {options.map(([instanceId, model, label]) => (
            <option key={`${instanceId}/${model}`} value={`${instanceId}/${model}`}>
              {label}
            </option>
          ))}
        </select>
      )) as typeof actual.ProviderModelPicker,
  };
});

/** A new bot starts on Claude Opus 5.5 at High, the first ready provider's defaults. */
function StartingModel({ children }: EnvironmentDefaultModelProps) {
  return children(OPUS_HIGH);
}

const FILLED: BotFormValues = {
  ...EMPTY_BOT_FORM_VALUES,
  name: "Scout Bot",
  description: "Reads the news every morning and keeps a short list.",
};

async function renderForm(onSubmit: (values: BotFormValues) => void = () => {}) {
  await page.viewport(1277, 860);
  return render(
    <Dialog open>
      <DialogPopup className="max-w-lg">
        <DialogTitle>New Bot</DialogTitle>
        <BotForm
          initialValues={FILLED}
          existingHandles={() => []}
          defaultModelSource={StartingModel}
          busy={false}
          error={null}
          onSubmit={onSubmit}
          onCancel={() => {}}
        />
      </DialogPopup>
    </Dialog>,
  );
}

const modelPicker = () => page.getByLabelText("Model picker");
const effortPicker = () => page.getByRole("combobox", { name: "Effort" });

async function effortChoices(): Promise<string[]> {
  await effortPicker().click();
  const menu = page.getByRole("listbox");
  await expect.element(menu.getByRole("option").first()).toBeVisible();
  const names = menu
    .getByRole("option")
    .elements()
    .map((option) => option.textContent?.trim() ?? "");
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
  return names;
}

describe("BotForm model and effort", () => {
  it("starts on the fallback model with its default effort, listing only its levels", async () => {
    await using _screen = await renderForm();

    await expect.element(modelPicker()).toHaveValue("claudeAgent/claude-opus-5-5");
    await expect.element(effortPicker()).toHaveTextContent("High");
    expect(await effortChoices()).toEqual(["Low", "Medium", "High", "Max"]);

    await userEvent.selectOptions(modelPicker(), "codex/gpt-6.3-astra");
    expect(await effortChoices()).toEqual(["Low", "Medium", "High", "Extra High"]);
    await userEvent.selectOptions(modelPicker(), "claudeAgent/claude-haiku-4-5");
    await expect.element(effortPicker()).not.toBeInTheDocument();
  });

  it("creates the bot with the picked model and effort", async () => {
    const onSubmit = vi.fn<(values: BotFormValues) => void>();
    await using _screen = await renderForm(onSubmit);

    await effortPicker().click();
    await page.getByRole("listbox").getByRole("option", { name: "Max" }).click();
    await page.getByRole("button", { name: "Create bot" }).click();
    expect(onSubmit.mock.calls[0]![0].modelSelection).toEqual(
      createModelSelection(CLAUDE, "claude-opus-5-5", [{ id: "effort", value: "max" }]),
    );

    // Astra has no Max, so it takes its own default; a pick there is kept.
    await userEvent.selectOptions(modelPicker(), "codex/gpt-6.3-astra");
    await expect.element(effortPicker()).toHaveTextContent("Medium");
    await effortPicker().click();
    await page.getByRole("listbox").getByRole("option", { name: "Extra High" }).click();
    await page.getByRole("button", { name: "Create bot" }).click();
    const expected: ModelSelection = createModelSelection(CODEX, "gpt-6.3-astra", [
      { id: "reasoningEffort", value: "xhigh" },
    ]);
    expect(onSubmit.mock.calls[1]![0].modelSelection).toEqual(expected);
  });

  it("looks right in light and dark", async () => {
    picker.real = true;
    await using _screen = await renderForm();
    await expect.element(page.getByRole("button", { name: "Claude Opus 5.5" })).toBeVisible();
    await expect.element(effortPicker()).toHaveTextContent("High");
    const root = document.documentElement;
    try {
      for (const theme of ["light", "dark"]) {
        root.classList.toggle("dark", theme === "dark");
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
        await page.screenshot({ path: `${SCREENSHOTS}/new-bot-model-${theme}.png` });
      }
    } finally {
      root.classList.remove("dark");
      picker.real = false;
    }
  });
});
