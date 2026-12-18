import { EnvironmentId, type ModelSelection, ProviderInstanceId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES } from "../botManifest";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { BotForm } from "./BotForm";
import type { EnvironmentDefaultModelProps } from "./EnvironmentDefaultModel";
import { EMPTY_BOT_FORM_VALUES, type BotFormValues } from "./botFormValues";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");
const MODEL = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
const MODEL_B = createModelSelection(ProviderInstanceId.make("claude"), "build-default");

const environments = vi.hoisted(() => ({
  list: [] as Array<{ environmentId: string; label: string; connected: boolean }>,
  defaults: {} as Record<string, unknown>,
}));

function FakeDefaultModel({ environmentId, children }: EnvironmentDefaultModelProps) {
  return children((environments.defaults[environmentId] as ModelSelection | undefined) ?? null);
}

vi.mock("~/state/environments", () => ({
  useEnvironments: () => ({
    environments: environments.list.map((entry) => ({
      environmentId: entry.environmentId,
      label: entry.label,
      connection: { phase: entry.connected ? "connected" : "disconnected" },
    })),
  }),
}));

vi.mock("./BotModelField", async () => {
  const [{ createModelSelection }, { ProviderInstanceId }, { Button }] = await Promise.all([
    import("@t3tools/shared/model"),
    import("@t3tools/contracts"),
    import("~/components/ui/button"),
  ]);
  return {
    BotModelField: (props: {
      environmentId: string | null;
      value: { model: string } | null;
      onChange: (next: unknown) => void;
      disabled?: boolean;
    }) => (
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={props.disabled}
        onClick={() =>
          props.onChange(createModelSelection(ProviderInstanceId.make("codex"), "gpt-test"))
        }
      >
        {props.value ? `Model ${props.value.model}` : `Pick model on ${props.environmentId}`}
      </Button>
    ),
  };
});

function setEnvironments(count: 1 | 2) {
  connectOnly(...(count === 2 ? [ENV_A, ENV_B] : [ENV_A]));
}

function connectOnly(...connected: ReadonlyArray<EnvironmentId>) {
  environments.defaults = {};
  environments.list = [
    { environmentId: ENV_A, label: "This Mac", connected: connected.includes(ENV_A) },
    { environmentId: ENV_B, label: "Build box", connected: connected.includes(ENV_B) },
  ];
}

interface DialogOverrides {
  readonly initialValues?: BotFormValues;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly takenHandles?: ReadonlyArray<string>;
  readonly onSubmit?: (values: BotFormValues, avatar?: unknown) => void;
  readonly onCancel?: () => void;
}

function dialog(overrides: DialogOverrides = {}) {
  return (
    <Dialog open>
      <DialogPopup className="max-w-lg" showCloseButton={!overrides.busy}>
        <DialogTitle>New bot</DialogTitle>
        <BotForm
          initialValues={overrides.initialValues ?? EMPTY_BOT_FORM_VALUES}
          existingHandles={(environmentId) =>
            environmentId === ENV_A ? (overrides.takenHandles ?? []) : []
          }
          defaultModelSource={FakeDefaultModel}
          busy={overrides.busy ?? false}
          error={overrides.error ?? null}
          onSubmit={overrides.onSubmit ?? (() => {})}
          onCancel={overrides.onCancel ?? (() => {})}
        />
      </DialogPopup>
    </Dialog>
  );
}

const nameInput = () => page.getByLabelText("Name", { exact: true });
const jobInput = () => page.getByLabelText("What's its job, in plain words?", { exact: true });
const createButton = () => page.getByRole("button", { name: /(Create bot|Creating…)$/ });
const cancelButton = () => page.getByRole("button", { name: "Cancel", exact: true });
const avatarPreview = () => page.getByRole("img", { name: "Avatar preview" });

/** Any CSS color as sRGB channels and alpha, read back from a canvas so oklch values resolve too. */
function rgbaOf(color: string): [number, number, number, number] {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a];
}

const rgbOf = (color: string) => rgbaOf(color).slice(0, 3);

function contrastRatio(a: string, b: string): number {
  const luminance = (color: string) => {
    const [r, g, b] = rgbOf(color).map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [high, low] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

/** The background showing behind an element: its ancestors' fills painted over each other. */
function surfaceBehind(element: Element): string {
  const layers: Array<string> = [];
  for (let node = element.parentElement; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor;
    layers.unshift(color);
    if (rgbaOf(color)[3] === 255) break;
  }
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  for (const layer of ["white", ...layers]) {
    context.fillStyle = layer;
    context.fillRect(0, 0, 1, 1);
  }
  const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

function otherShapeThan(shape: string | null): string {
  return shape === "hexagon" ? "Diamond" : "Hexagon";
}

describe("BotForm", () => {
  it("keeps Create bot live and points at the first field to fix", async () => {
    setEnvironments(1);
    await using _screen = await render(dialog());

    await expect.element(createButton()).toBeEnabled();
    await jobInput().click();
    await createButton().click();
    await expect.element(page.getByText("Give the bot a name")).toBeVisible();
    await expect.element(nameInput()).toHaveFocus();
  });

  it("focuses the missing job when a name is set", async () => {
    setEnvironments(1);
    await using _screen = await render(
      dialog({ initialValues: { ...EMPTY_BOT_FORM_VALUES, name: "Scout Bot" } }),
    );

    await expect.element(page.getByText(/^Handle:/)).not.toBeInTheDocument();
    await createButton().click();
    await expect.element(page.getByText("Say what the bot does")).toBeVisible();
    await expect.element(jobInput()).toHaveFocus();
  });

  it("requires a model before submitting the completed fields", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          name: "Scout Bot",
          description: "Tracks down sources",
        },
        onSubmit,
      }),
    );
    await createButton().click();
    await expect.element(page.getByText("Pick a model")).toBeVisible();
    await page.getByRole("button", { name: `Pick model on ${ENV_A}` }).click();
    expect(onSubmit).not.toHaveBeenCalled();
    await createButton().click();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("names the letters-or-digits rule only after the name is left", async () => {
    setEnvironments(1);
    await using _screen = await render(dialog());

    await expect.element(page.getByText("Use letters or digits")).not.toBeInTheDocument();
    await expect.element(page.getByText("Give the bot a name")).not.toBeInTheDocument();
    await nameInput().fill("!!! ???");
    await expect.element(page.getByText("Use letters or digits")).not.toBeInTheDocument();
    await userEvent.tab();
    await expect.element(page.getByText("Use letters or digits")).toBeVisible();
    await expect.element(page.getByText(/^Handle:/)).not.toBeInTheDocument();
  });

  it("blocks a name another bot already uses, without showing its handle", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        onSubmit,
        takenHandles: ["scout"],
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          description: "Finds things",
          modelSelection: MODEL,
        },
      }),
    );

    await nameInput().fill("Scout");
    await userEvent.tab();
    await expect.element(page.getByText("Another bot already has this name")).toBeVisible();
    await expect.element(page.getByText(/@scout/)).not.toBeInTheDocument();
    await createButton().click();
    expect(onSubmit).not.toHaveBeenCalled();
    await nameInput().fill("Scout Two");
    await expect
      .element(page.getByText("Another bot already has this name"))
      .not.toBeInTheDocument();
    await createButton().click();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("submits the job as description, its first sentence as role, no rules and the face", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(dialog({ onSubmit }));

    await nameInput().fill("Scout Bot");
    await jobInput().fill("Reads the news. Keeps a short list of what matters.");
    await page.getByRole("button", { name: "Hexagon" }).click();
    await page.getByRole("button", { name: "Teal" }).click();
    await page.getByRole("button", { name: `Pick model on ${ENV_A}` }).click();
    await expect
      .element(page.getByRole("combobox", { name: "Environment" }))
      .not.toBeInTheDocument();
    await createButton().click();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      {
        name: "Scout Bot",
        title: "Reads the news",
        description: "Reads the news. Keeps a short list of what matters.",
        rules: "",
        modelSelection: MODEL,
        environmentId: ENV_A,
      },
      { shape: "hexagon", color: "teal" },
    );
  });

  it("opens on a face from the palette and hands it over untouched", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        onSubmit,
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          name: "Scout",
          description: "Finds things",
          modelSelection: MODEL,
        },
      }),
    );

    // A fresh random face is the bot's starting face, not a custom one, so there is nothing to reset.
    await expect.element(page.getByText("Random face")).toBeVisible();
    await expect.element(page.getByText("Custom face")).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    await createButton().click();
    const avatar = onSubmit.mock.calls[0]?.[1] as { shape: string; color: string };
    expect(BOT_AVATAR_SHAPES).toContain(avatar.shape);
    expect(BOT_AVATAR_COLORS).toContain(avatar.color);
  });

  it("offers Reset only after a pick, and Reset goes back to the starting face", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        onSubmit,
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          name: "Scout",
          description: "Finds things",
          modelSelection: MODEL,
        },
      }),
    );
    const preview = page.getByRole("img", { name: "Avatar preview" });
    const starting = {
      shape: preview.element().getAttribute("data-bot-avatar-shape"),
      color: preview.element().getAttribute("data-bot-avatar-color"),
    };
    // Pressing the shape the face already has picks it, so Reset is offered.
    const pressedShape = page
      .getByRole("group", { name: "Shape" })
      .element()
      .querySelector<HTMLElement>('[aria-pressed="true"]')!;
    pressedShape.click();
    await expect.element(page.getByText("Custom face")).toBeVisible();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect.element(page.getByText("Random face")).toBeVisible();

    const otherShape = starting.shape === "hexagon" ? "Diamond" : "Hexagon";
    await page.getByRole("button", { name: otherShape, exact: true }).click();
    await expect.element(page.getByText("Custom face")).toBeVisible();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect.element(page.getByText("Random face")).toBeVisible();
    await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", starting.shape!);
    await expect.element(preview).toHaveAttribute("data-bot-avatar-color", starting.color!);
    await expect.element(page.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();

    await createButton().click();
    expect(onSubmit.mock.calls[0]?.[1]).toEqual(starting);
  });

  it("submits with Enter in the name once valid", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        onSubmit,
        initialValues: { ...EMPTY_BOT_FORM_VALUES, name: "Scout", modelSelection: MODEL },
      }),
    );

    await nameInput().click();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Say what the bot does")).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();

    await jobInput().fill("Tracks down sources");
    await nameInput().click();
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("disables both buttons while busy, says it is creating and shows the submit error", async () => {
    setEnvironments(1);
    await using _screen = await render(
      dialog({
        busy: true,
        error: "Couldn't write the bot",
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          name: "Scout",
          description: "Finds things",
          modelSelection: MODEL,
        },
      }),
    );

    await expect.element(createButton()).toBeDisabled();
    await expect.element(createButton()).toHaveTextContent("Creating…");
    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await expect.element(nameInput()).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("alert")).toHaveTextContent("Couldn't write the bot");
  });

  it("offers the environment select with two connected environments", async () => {
    setEnvironments(2);
    const onSubmit = vi.fn();
    await using _screen = await render(dialog({ onSubmit }));

    await expect.element(page.getByText(`Pick model on null`)).toBeVisible();
    const labels = [
      ...document.querySelectorAll('fieldset > * > [data-slot="label"], fieldset > * > label'),
    ].map((label) => label.textContent?.trim());
    expect(labels).toEqual(["Name", "What's its job, in plain words?", "Model", "Avatar"]);
    // The destination is a secondary choice in the footer, beside Cancel, not a fifth field.
    const environment = page.getByLabelText("Environment").element();
    expect(environment.closest("fieldset")).toBeNull();
    expect(environment.closest('[data-slot="dialog-footer"]')).not.toBeNull();
    await page.getByLabelText("Environment").click();
    await page.getByRole("option", { name: "Build box" }).click();
    await expect.element(page.getByLabelText("Environment")).toHaveTextContent("Build box");
    await nameInput().fill("Scout");
    await jobInput().fill("Tracks down sources");
    await page.getByRole("button", { name: `Pick model on ${ENV_B}` }).click();
    await createButton().click();

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: ENV_B }),
      expect.anything(),
    );
  });

  it("points at the destination when none is chosen, before asking for a model", async () => {
    setEnvironments(2);
    const onSubmit = vi.fn();
    await using _screen = await render(dialog({ onSubmit }));

    await nameInput().fill("Scout");
    await jobInput().fill("Tracks down sources");
    await createButton().click();
    const environment = page.getByLabelText("Environment");
    await expect.element(environment).toHaveFocus();
    await expect.element(environment).toHaveAttribute("aria-invalid", "true");
    await expect.element(page.getByText("Pick a model")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await environment.click();
    await page.getByRole("option", { name: "This Mac" }).click();
    await expect.element(environment).not.toHaveAttribute("aria-invalid");
    await expect.element(page.getByText("Pick a model")).toBeVisible();
  });

  it("follows the destination's default model when the environment changes", async () => {
    connectOnly(ENV_A, ENV_B);
    environments.defaults = { [ENV_A]: MODEL, [ENV_B]: MODEL_B };
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        onSubmit,
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          name: "Scout",
          description: "Finds things",
          environmentId: ENV_A,
        },
      }),
    );

    await expect.element(page.getByRole("button", { name: "Model gpt-test" })).toBeVisible();
    await page.getByLabelText("Environment").click();
    await page.getByRole("option", { name: "Build box" }).click();
    await expect.element(page.getByRole("button", { name: "Model build-default" })).toBeVisible();
    await createButton().click();

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: ENV_B, modelSelection: MODEL_B }),
      expect.anything(),
    );
  });

  it("focuses the name first when a taken name comes with other problems", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(dialog({ onSubmit, takenHandles: ["scout"] }));

    await nameInput().fill("Scout");
    await jobInput().click();
    await createButton().click();

    await expect.element(page.getByText("Another bot already has this name")).toBeVisible();
    await expect.element(page.getByText("Say what the bot does")).not.toBeInTheDocument();
    await expect.element(nameInput()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    await nameInput().fill("Scout Two");
    await expect.element(page.getByText("Say what the bot does")).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows only the name error on an empty Create, then the job error once the name is valid", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(dialog({ onSubmit }));

    await createButton().click();
    await expect.element(nameInput()).toHaveFocus();
    await expect.element(page.getByText("Give the bot a name")).toBeVisible();
    await expect.element(page.getByText("Say what the bot does")).not.toBeInTheDocument();
    await expect.element(page.getByText("Pick a model")).not.toBeInTheDocument();
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);

    await nameInput().fill("Scout");
    await expect.element(page.getByText("Give the bot a name")).not.toBeInTheDocument();
    await expect.element(page.getByText("Say what the bot does")).toBeVisible();
    await expect.element(jobInput()).toHaveAttribute("aria-invalid", "true");
    await createButton().click();
    await expect.element(jobInput()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("targets the only connected environment, not a disconnected one from initialValues", async () => {
    connectOnly(ENV_B);
    const onSubmit = vi.fn();
    await using _screen = await render(
      dialog({
        onSubmit,
        takenHandles: ["scout"],
        initialValues: {
          ...EMPTY_BOT_FORM_VALUES,
          name: "Scout",
          description: "Finds things",
          modelSelection: MODEL,
          environmentId: ENV_A,
        },
      }),
    );

    await expect.element(page.getByLabelText("Environment")).not.toBeInTheDocument();
    await createButton().click();
    await expect
      .element(page.getByText("Another bot already has this name"))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: `Pick model on ${ENV_B}` }))
      .toBeVisible();
    await expect.element(page.getByText("Pick a model")).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
    await page.getByRole("button", { name: `Pick model on ${ENV_B}` }).click();
    await createButton().click();

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: ENV_B, modelSelection: MODEL }),
      expect.anything(),
    );
  });

  it("drops the chosen environment and its model when that environment disconnects", async () => {
    connectOnly(ENV_A, ENV_B);
    const onSubmit = vi.fn();
    const initialValues: BotFormValues = {
      ...EMPTY_BOT_FORM_VALUES,
      name: "Scout",
      description: "Finds things",
      modelSelection: MODEL,
      environmentId: ENV_A,
    };
    await using screen = await render(dialog({ initialValues, onSubmit }));

    await expect.element(page.getByRole("button", { name: "Model gpt-test" })).toBeVisible();
    connectOnly(ENV_B);
    await screen.rerender(dialog({ initialValues, onSubmit }));

    await expect.element(page.getByLabelText("Environment")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: `Pick model on ${ENV_B}` }))
      .toBeVisible();
    await createButton().click();
    await expect.element(page.getByText("Pick a model")).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("renders in the user's language", async () => {
    setEnvironments(1);
    await using _screen = await render(dialog(), { locale: "de" });

    await expect.element(page.getByRole("button", { name: /Bot erstellen$/ })).toBeVisible();
    await expect
      .element(page.getByLabelText("Was ist seine Aufgabe, in einfachen Worten?"))
      .toBeVisible();
    await page.getByLabelText("Name", { exact: true }).fill("!!!");
    await userEvent.tab();
    await expect.element(page.getByText("Verwende Buchstaben oder Ziffern")).toBeVisible();
  });

  it("starts from initialValues again when reopened after cancel", async () => {
    setEnvironments(1);
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open form
          </button>
          {open &&
            dialog({
              initialValues: { ...EMPTY_BOT_FORM_VALUES, name: "Scout" },
              onCancel: () => setOpen(false),
            })}
        </>
      );
    }
    await using screen = await render(<Harness />);

    await nameInput().fill("Abandoned draft");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect.element(nameInput()).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Open form" }).click();
    await expect.element(nameInput()).toHaveValue("Scout");
  });

  it("keeps the first shape and color pick when it leaves an empty field, naming it only on submit", async () => {
    setEnvironments(1);
    const onSubmit = vi.fn();
    await using _screen = await render(dialog({ onSubmit }));

    await nameInput().click();
    const shape = otherShapeThan(avatarPreview().element().getAttribute("data-bot-avatar-shape"));
    await page.getByRole("button", { name: shape, exact: true }).click();
    await expect
      .element(avatarPreview())
      .toHaveAttribute("data-bot-avatar-shape", shape.toLowerCase());
    await expect.element(page.getByText("Give the bot a name")).not.toBeInTheDocument();
    expect(nameInput().element().getAttribute("aria-invalid")).not.toBe("true");

    await jobInput().click();
    await page.getByRole("button", { name: "White", exact: true }).click();
    await expect.element(avatarPreview()).toHaveAttribute("data-bot-avatar-color", "white");
    await expect.element(page.getByText("Say what the bot does")).not.toBeInTheDocument();

    await createButton().click();
    await expect.element(page.getByText("Give the bot a name")).toBeVisible();
    await expect.element(nameInput()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    { face: "White", theme: "light" },
    { face: "White", theme: "dark" },
    { face: "Black", theme: "dark" },
    { face: "Black", theme: "light" },
    { face: "Yellow", theme: "light" },
    { face: "Mint", theme: "light" },
    { face: "Yellow", theme: "dark" },
    { face: "Mint", theme: "dark" },
  ] as const)(
    "fills Create bot so it stands apart from Cancel on a $face face ($theme)",
    async ({ face, theme }) => {
      setEnvironments(1);
      document.documentElement.classList.toggle("dark", theme === "dark");
      try {
        await using _screen = await render(dialog());
        await page.getByRole("button", { name: face, exact: true }).click();
        await expect
          .element(avatarPreview())
          .toHaveAttribute("data-bot-avatar-color", face.toLowerCase());

        const create = createButton().element();
        const fill = getComputedStyle(create).backgroundColor;
        const surface = surfaceBehind(create);
        expect(contrastRatio(fill, surface)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(fill, getComputedStyle(create).color)).toBeGreaterThanOrEqual(4.5);
        expect(rgbOf(fill)).not.toEqual(
          rgbOf(getComputedStyle(cancelButton().element()).backgroundColor),
        );
      } finally {
        document.documentElement.classList.remove("dark");
      }
    },
  );
});

describe.runIf(import.meta.env.VITE_BOTDECK_SCREENSHOTS === "1")("BotForm screenshots", () => {
  const filled: BotFormValues = {
    ...EMPTY_BOT_FORM_VALUES,
    name: "Scout Bot",
    description: "Reads the news every morning and keeps a short list.",
    modelSelection: MODEL,
    environmentId: ENV_A,
  };
  const cases = (["light", "dark"] as const).flatMap((theme) =>
    ([1280, 390] as const).map((width) => ({ theme, width })),
  );
  it.each(cases)("captures the $theme form at $width px", async ({ theme, width }) => {
    setEnvironments(2);
    await page.viewport(width, 860);
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      await using _screen = await render(dialog({ initialValues: filled }));
      await expect.element(jobInput()).toHaveValue(filled.description);
      await page.screenshot({
        path: `../../../../../.t3/screenshots/bot-form-${theme}-${width}.png`,
      });
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });

  it("captures the Black face in dark", async () => {
    setEnvironments(1);
    await page.viewport(1277, 736);
    document.documentElement.classList.add("dark");
    try {
      await using _screen = await render(dialog({ initialValues: filled }));
      await page.getByRole("button", { name: "Black", exact: true }).click();
      await expect.element(avatarPreview()).toHaveAttribute("data-bot-avatar-color", "black");
      await page.screenshot({
        path: "../../../../../.t3/screenshots/new-bot-black-create-dark.png",
      });
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });

  it.each(["light", "dark"] as const)("captures the Yellow and Mint faces (%s)", async (theme) => {
    setEnvironments(1);
    await page.viewport(1277, 736);
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      await using _screen = await render(dialog({ initialValues: filled }));
      for (const face of ["Yellow", "Mint"] as const) {
        await page.getByRole("button", { name: face, exact: true }).click();
        await expect
          .element(avatarPreview())
          .toHaveAttribute("data-bot-avatar-color", face.toLowerCase());
        await page.screenshot({
          path: `../../../../../.t3/screenshots/new-bot-${face.toLowerCase()}-create-${theme}.png`,
        });
      }
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });

  it.each(["light", "dark"] as const)(
    "captures the White face and a first pick (%s)",
    async (theme) => {
      setEnvironments(1);
      await page.viewport(1277, 736);
      document.documentElement.classList.toggle("dark", theme === "dark");
      try {
        {
          await using _screen = await render(dialog({ initialValues: filled }));
          await page.getByRole("button", { name: "White", exact: true }).click();
          await expect.element(avatarPreview()).toHaveAttribute("data-bot-avatar-color", "white");
          await page.screenshot({
            path: `../../../../../.t3/screenshots/new-bot-white-create-${theme}.png`,
          });
        }
        {
          await using _screen = await render(dialog());
          await nameInput().click();
          const shape = otherShapeThan(
            avatarPreview().element().getAttribute("data-bot-avatar-shape"),
          );
          await page.getByRole("button", { name: shape, exact: true }).click();
          await expect
            .element(avatarPreview())
            .toHaveAttribute("data-bot-avatar-shape", shape.toLowerCase());
          await page.screenshot({
            path: `../../../../../.t3/screenshots/new-bot-first-click-${theme}.png`,
          });
        }
      } finally {
        document.documentElement.classList.remove("dark");
      }
    },
  );
});
