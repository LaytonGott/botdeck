import type { ModelSelection } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { cn } from "~/lib/utils";

import "~/index.css";

import { render } from "../../../test/render";
import { BOTS_THEME } from "../screen/botsTheme";
import type { Bot } from "../botRoster";
import { makeBot } from "../testing/fixtures";
import { BotModelCard } from "./BotModelCard";
import { ASTRA, CLAUDE, CODEX, HAIKU, OPUS, OPUS_HIGH } from "./effortProviders.fixture";

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { EFFORT_PROVIDERS } = await import("./effortProviders.fixture");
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
// A native select stands in for the model menu; the real BotModelField still turns a pick into
// the selection it reports.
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
    ProviderModelPicker: ((props: Parameters<typeof actual.ProviderModelPicker>[0]) => (
      <select
        aria-label="Model picker"
        className="min-w-0 rounded-lg border border-input bg-background px-2 py-1 text-sm text-foreground"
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

/** The editor's card: the model is a draft until Save, as in the Model editor. */
function Editor(props: {
  bot: Bot;
  initial: ModelSelection | null;
  onChange: (next: ModelSelection) => void;
  disabled: boolean;
}) {
  const [value, setValue] = useState(props.initial);
  return (
    <div className={cn(BOTS_THEME.card, "min-w-0 px-4 py-1")}>
      <BotModelCard
        bot={props.bot}
        value={value}
        onChange={(next) => {
          setValue(next);
          props.onChange(next);
        }}
        disabled={props.disabled}
      />
    </div>
  );
}

function column(): HTMLElement {
  const container = document.createElement("div");
  container.className = "flex w-80 flex-col bg-background p-4 text-foreground";
  return container;
}

async function renderCard(initial: ModelSelection | null, options: { disabled?: boolean } = {}) {
  // The chat runs GPT while the bot is Claude; the card only edits the bot's model.
  const bot = makeBot({ handle: "scout", shell: { modelSelection: ASTRA } });
  const onChange = vi.fn<(next: ModelSelection) => void>();
  const screen = await render(
    <Editor bot={bot} initial={initial} onChange={onChange} disabled={options.disabled ?? false} />,
    { container: column() },
  );
  return Object.assign(screen, { onChange });
}

const modelPicker = () => page.getByRole("group", { name: "Model" }).getByLabelText("Model picker");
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

describe("BotModelCard", () => {
  it("shows one Model picker and an Effort picker, aligned in one card, with no chat rows", async () => {
    await page.viewport(800, 400);
    await using screen = await renderCard(OPUS_HIGH);

    await expect.element(modelPicker()).toHaveValue("claudeAgent/claude-opus-5-5");
    await expect.element(effortPicker()).toHaveTextContent("High");
    for (const id of ["bot-model-row", "bot-effort-row"]) {
      const row = screen.getByTestId(id).element();
      const label = row.firstElementChild!.getBoundingClientRect();
      const picker = row.lastElementChild!.firstElementChild!.getBoundingClientRect();
      const center = (box: DOMRect) => box.top + box.height / 2;
      expect(Math.abs(center(label) - center(picker)), id).toBeLessThanOrEqual(4);
      expect(label.right, id).toBeLessThanOrEqual(picker.left);
    }
    const [model, effort] = ["bot-model-row", "bot-effort-row"].map((id) =>
      screen.getByTestId(id).element().lastElementChild!.getBoundingClientRect(),
    );
    expect(Math.abs(model!.left - effort!.left)).toBeLessThanOrEqual(0.5);
    expect(screen.container.textContent).not.toMatch(/This chat|New chats|next message/i);
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);
  });

  it("lists only the efforts the picked model supports", async () => {
    await using _screen = await renderCard(OPUS);
    expect(await effortChoices()).toEqual(["Low", "Medium", "High", "Max"]);

    await userEvent.selectOptions(modelPicker(), "codex/gpt-6.3-astra");
    expect(await effortChoices()).toEqual(["Low", "Medium", "High", "Extra High"]);
  });

  it("hides Effort for a model without levels", async () => {
    await using screen = await renderCard(OPUS_HIGH);
    await userEvent.selectOptions(modelPicker(), "claudeAgent/claude-haiku-4-5");

    expect(screen.onChange).toHaveBeenLastCalledWith(HAIKU);
    await expect.element(screen.getByTestId("bot-effort-row")).not.toBeInTheDocument();
    await expect.element(effortPicker()).not.toBeInTheDocument();
  });

  it("writes a picked effort into the model selection", async () => {
    await using screen = await renderCard(OPUS);
    await effortPicker().click();
    await page.getByRole("listbox").getByRole("option", { name: "Max" }).click();

    expect(screen.onChange).toHaveBeenCalledExactlyOnceWith(
      createModelSelection(CLAUDE, "claude-opus-5-5", [{ id: "effort", value: "max" }]),
    );
    await expect.element(effortPicker()).toHaveTextContent("Max");
  });

  it("keeps the effort on a model switch when listed, else takes the new model's default", async () => {
    await using screen = await renderCard(OPUS_HIGH);

    await userEvent.selectOptions(modelPicker(), "codex/gpt-6.3-astra");
    expect(screen.onChange).toHaveBeenLastCalledWith(
      createModelSelection(CODEX, "gpt-6.3-astra", [{ id: "reasoningEffort", value: "high" }]),
    );
    await expect.element(effortPicker()).toHaveTextContent("High");

    await effortPicker().click();
    await page.getByRole("listbox").getByRole("option", { name: "Extra High" }).click();
    await userEvent.selectOptions(modelPicker(), "claudeAgent/claude-opus-5-5");
    // Opus has no Extra High, so it starts on its own default, written out as shown.
    expect(screen.onChange).toHaveBeenLastCalledWith(OPUS_HIGH);
    await expect.element(effortPicker()).toHaveTextContent("High");
  });

  it("disables both pickers while the editor saves", async () => {
    await using _screen = await renderCard(OPUS_HIGH, { disabled: true });

    await expect.element(modelPicker()).toBeDisabled();
    await expect.element(effortPicker()).toBeDisabled();
  });
});
