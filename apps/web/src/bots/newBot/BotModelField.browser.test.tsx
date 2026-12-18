import {
  DEFAULT_UNIFIED_SETTINGS,
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type UnifiedSettings,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { BotModelField } from "./BotModelField";

const ENVIRONMENT_ID = EnvironmentId.make("env-a");

const state = vi.hoisted(() => ({
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  settings: null as unknown as UnifiedSettings,
  realPicker: false,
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
// Most cases use this stand-in, which shows what the picker was given; a layout case that sets
// `state.realPicker` measures the real trigger.
vi.mock(import("~/components/chat/ProviderModelPicker"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    ProviderModelPicker: ((props: Parameters<typeof actual.ProviderModelPicker>[0]) =>
      state.realPicker ? (
        <actual.ProviderModelPicker {...props} />
      ) : (
        // Named by what it previews; its text is what the real trigger shows.
        <button
          type="button"
          aria-label={`${props.activeInstanceId}/${props.model}`}
          className={`inline-flex ${props.triggerClassName ?? ""}`}
          onClick={() => props.onInstanceModelChange(props.activeInstanceId, props.model)}
        >
          {props.triggerLabel ?? "(provider icon and model)"}
        </button>
      )) as typeof actual.ProviderModelPicker,
  };
});

type ModelFixture = { readonly slug: string; readonly isDefault?: true; readonly isLegacy?: true };

/** "model-b" reads "Model B", so a name never doubles as the ID. */
function displayName(slug: string): string {
  return slug.replace(
    /(^|-)(\w)/g,
    (_, dash: string, letter: string) => `${dash ? " " : ""}${letter.toUpperCase()}`,
  );
}

function provider(
  instanceId: string,
  models: ReadonlyArray<ModelFixture>,
  status: ServerProvider["status"] = "ready",
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make(instanceId),
    enabled: true,
    installed: true,
    version: null,
    status,
    auth: { status: "authenticated" },
    checkedAt: "2026-11-03T00:00:00.000Z",
    models: models.map((model) => ({
      ...model,
      name: displayName(model.slug),
      isCustom: false,
      capabilities: null,
    })),
    skills: [],
    slashCommands: [],
  };
}

function setup(
  providers: ReadonlyArray<ServerProvider>,
  settings: Partial<UnifiedSettings> = {},
): void {
  state.providers = Atom.make(providers);
  state.settings = { ...DEFAULT_UNIFIED_SETTINGS, ...settings };
}

describe("BotModelField", () => {
  it("shows a saved selection even when its provider instance is gone", async () => {
    setup([provider("codex", [{ slug: "model-a" }])]);
    const saved = createModelSelection(ProviderInstanceId.make("removed"), "old-model");
    await using screen = await render(
      <BotModelField environmentId={ENVIRONMENT_ID} value={saved} onChange={vi.fn()} />,
    );

    await expect.element(screen.getByRole("button", { name: "removed/old-model" })).toBeVisible();
  });

  it("previews the first listed model, not the configured default, until the user picks", async () => {
    const defaultB = createModelSelection(ProviderInstanceId.make("codex"), "model-b");
    setup([provider("codex", [{ slug: "model-a" }, { slug: "model-b", isDefault: true }])], {
      defaultModelSelection: defaultB,
    });
    const onChange = vi.fn();
    await using screen = await render(
      <BotModelField environmentId={ENVIRONMENT_ID} value={null} onChange={onChange} />,
    );

    const trigger = screen.getByRole("button", { name: "codex/model-a" });
    await expect.element(trigger).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    await trigger.click();
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith(
      createModelSelection(ProviderInstanceId.make("codex"), "model-a"),
    );
  });

  it("skips providers the picker cannot use and legacy models", async () => {
    setup([
      provider("codex", [{ slug: "model-x" }], "error"),
      provider("claudeAgent", [{ slug: "old-model", isLegacy: true }, { slug: "model-y" }]),
    ]);
    await using screen = await render(
      <BotModelField environmentId={ENVIRONMENT_ID} value={null} onChange={vi.fn()} />,
    );

    await expect.element(screen.getByRole("button", { name: "claudeAgent/model-y" })).toBeVisible();
  });

  it("names only the model, in a trigger as wide as the field", async () => {
    setup([provider("codex", [{ slug: "model-a" }, { slug: "model-b" }])]);
    const picked = createModelSelection(ProviderInstanceId.make("codex"), "model-b");
    await using screen = await render(
      <div data-testid="field" className="w-72">
        <BotModelField environmentId={ENVIRONMENT_ID} value={picked} onChange={vi.fn()} />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "codex/model-b" });
    await expect.element(trigger).toBeVisible();
    expect(trigger.element().textContent).toBe("Model B");
    expect(trigger.element().getBoundingClientRect().width).toBe(
      screen.getByTestId("field").element().getBoundingClientRect().width,
    );

    // The preview before a pick reads the same way.
    await screen.rerender(
      <div data-testid="field" className="w-72">
        <BotModelField environmentId={ENVIRONMENT_ID} value={null} onChange={vi.fn()} />
      </div>,
    );
    await expect.element(screen.getByRole("button", { name: "codex/model-a" })).toBeVisible();
    expect(screen.getByRole("button", { name: "codex/model-a" }).element().textContent).toBe(
      "Model A",
    );
  });

  it("adds a chevron and start-aligns the name only when asked to look like a dropdown", async () => {
    setup([provider("codex", [{ slug: "model-a" }])]);
    state.realPicker = true;
    try {
      const picked = createModelSelection(ProviderInstanceId.make("codex"), "model-a");
      const field = (dropdown: boolean) => (
        <div className="w-72">
          <BotModelField
            dropdown={dropdown}
            environmentId={ENVIRONMENT_ID}
            value={picked}
            onChange={vi.fn()}
          />
        </div>
      );
      await using screen = await render(field(false));
      const trigger = screen.getByRole("button", { name: "Model A" });
      const chevron = () => trigger.element().querySelector("svg[data-composer-control-chevron]");
      await expect.element(trigger).toBeVisible();
      expect(chevron()).toBeNull();
      expect(getComputedStyle(trigger.element()).textAlign).toBe("center");

      await screen.rerender(field(true));
      await vi.waitFor(() => expect(chevron()).not.toBeNull());
      expect(getComputedStyle(trigger.element()).textAlign).toBe("start");
    } finally {
      state.realPicker = false;
    }
  });

  it("spans a wide desktop field with the real picker trigger", async () => {
    setup([provider("codex", [{ slug: "model-a" }, { slug: "model-b" }])]);
    state.realPicker = true;
    try {
      await page.viewport(1280, 800);
      const picked = createModelSelection(ProviderInstanceId.make("codex"), "model-b");
      await using screen = await render(
        <div data-testid="field" className="w-[32rem]">
          <BotModelField environmentId={ENVIRONMENT_ID} value={picked} onChange={vi.fn()} />
        </div>,
      );

      const trigger = screen.getByRole("button", { name: "Model B" });
      await expect.element(trigger).toBeVisible();
      const field = screen.getByTestId("field").element().getBoundingClientRect().width;
      // Wider than the picker's own 14 rem cap from the sm breakpoint up.
      expect(field).toBeGreaterThan(224);
      expect(trigger.element().getBoundingClientRect().width).toBe(field);
    } finally {
      state.realPicker = false;
    }
  });

  it("names a retired model neutrally in the trigger and the open menu, keeping its ID", async () => {
    setup([provider("codex", [{ slug: "model-a" }])]);
    state.realPicker = true;
    try {
      await page.viewport(1280, 800);
      const retired = createModelSelection(ProviderInstanceId.make("codex"), "gpt-retired");
      const onChange = vi.fn();
      await using _screen = await render(
        <div className="w-[32rem]">
          <BotModelField environmentId={ENVIRONMENT_ID} value={retired} onChange={onChange} />
        </div>,
      );

      await page.getByRole("button", { name: "Unlisted model" }).click();
      const menu = page.getByRole("listbox");
      await expect.element(menu.getByRole("option", { name: /Model A/ })).toBeVisible();
      await expect.element(menu.getByRole("option", { name: /Unlisted model/ })).toBeVisible();
      expect(document.body.innerText.toLowerCase()).not.toContain("gpt-retired");

      await menu.getByRole("option", { name: /Model A/ }).click();
      expect(onChange).toHaveBeenCalledWith(
        createModelSelection(ProviderInstanceId.make("codex"), "model-a"),
      );
    } finally {
      state.realPicker = false;
    }
  });

  it("reads Codex's recased model IDs as words in the trigger and the open menu", async () => {
    const codex = provider("codex", []);
    setup([
      {
        ...codex,
        models: [
          { slug: "gpt-6-astra", name: "GPT-6-Astra", isCustom: false, capabilities: null },
          { slug: "gpt-6.2-sol", name: "GPT-6.2 Sol", isCustom: false, capabilities: null },
        ],
      },
    ]);
    state.realPicker = true;
    try {
      await page.viewport(1280, 800);
      const astra = createModelSelection(ProviderInstanceId.make("codex"), "gpt-6-astra");
      await using _screen = await render(
        <div className="w-[32rem]">
          <BotModelField environmentId={ENVIRONMENT_ID} value={astra} onChange={vi.fn()} />
        </div>,
      );

      await page.getByRole("button", { name: "GPT-6 Astra", exact: true }).click();
      const menu = page.getByRole("listbox");
      await expect.element(menu.getByRole("option", { name: /GPT-6 Astra/ })).toBeVisible();
      await expect.element(menu.getByRole("option", { name: /GPT-6\.2 Sol/ })).toBeVisible();
      expect(document.body.innerText.toLowerCase()).not.toContain("gpt-6-astra");
    } finally {
      state.realPicker = false;
    }
  });

  it("checks GPT-5.4 and keeps its options when reselected by its slug or retired slug", async () => {
    const codex = provider("codex", []);
    setup([
      {
        ...codex,
        models: [
          { slug: "gpt-6.2-sol", name: "GPT-6.2 Sol", isCustom: false, capabilities: null },
          { slug: "gpt-5.4", name: "GPT-5.4", isCustom: false, capabilities: null },
        ],
      },
    ]);
    state.realPicker = true;
    try {
      await page.viewport(1280, 800);
      for (const model of ["gpt-5.4", "gpt-5-codex"]) {
        const saved = createModelSelection(ProviderInstanceId.make("codex"), model, [
          { id: "reasoningEffort", value: "high" },
        ]);
        const onChange = vi.fn();
        await using _screen = await render(
          <div className="w-[32rem]">
            <BotModelField environmentId={ENVIRONMENT_ID} value={saved} onChange={onChange} />
          </div>,
        );

        await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
        const menu = page.getByRole("listbox");
        const current = menu.getByRole("option", { name: /GPT-5\.4/ });
        await expect.element(current).toHaveAttribute("aria-selected", "true");
        expect(document.body.innerText).not.toContain("Default model");
        await current.click();
        expect(onChange).not.toHaveBeenCalled();
      }
    } finally {
      state.realPicker = false;
    }
  });

  it("names Kiro's default entry by words made from its model ID in the trigger and the menu", async () => {
    const kiro = provider("kiro", []);
    setup(
      [
        {
          ...kiro,
          models: [
            {
              slug: "default",
              name: "claude-sonnet-4.5",
              aliases: ["claude-sonnet-4.5"],
              isCustom: false,
              capabilities: null,
            },
            {
              slug: "claude-haiku-4.5",
              name: "Claude Haiku 4.5",
              isCustom: false,
              capabilities: null,
            },
          ],
        },
      ],
      {
        // Kiro is off until its instance is turned on.
        providerInstances: {
          [ProviderInstanceId.make("kiro")]: {
            driver: ProviderDriverKind.make("kiro"),
            enabled: true,
          },
        },
      },
    );
    state.realPicker = true;
    try {
      await page.viewport(1280, 800);
      const saved = createModelSelection(ProviderInstanceId.make("kiro"), "default");
      await using _screen = await render(
        <div className="w-[32rem]">
          <BotModelField environmentId={ENVIRONMENT_ID} value={saved} onChange={vi.fn()} />
        </div>,
      );

      await page.getByRole("button", { name: "Claude Sonnet 4.5", exact: true }).click();
      const menu = page.getByRole("listbox");
      await expect.element(menu.getByRole("option", { name: /Claude Sonnet 4\.5/ })).toBeVisible();
      await expect.element(menu.getByRole("option", { name: /Claude Haiku 4\.5/ })).toBeVisible();
      expect(document.body.innerText).not.toContain("claude-sonnet-4.5");
    } finally {
      state.realPicker = false;
    }
  });

  it("says Not set in the real trigger when no model is saved and the catalog is empty", async () => {
    setup([]);
    state.realPicker = true;
    try {
      await using screen = await render(
        <BotModelField environmentId={ENVIRONMENT_ID} value={null} onChange={vi.fn()} />,
      );

      await expect.element(screen.getByRole("button", { name: "Not set" })).toBeVisible();
      expect(document.body.innerText).not.toContain("Choose model");
    } finally {
      state.realPicker = false;
    }
  });

  it("reads the catalog the same number of times for 5 models as for 500", async () => {
    const counts: number[] = [];
    for (const size of [5, 500]) {
      const models = Array.from({ length: size }, (_, index) => ({ slug: `model-${index}` }));
      const codex = provider("codex", models);
      let reads = 0;
      // Every catalog build reads the provider's models; labeling options must not add builds.
      const counted = Object.defineProperty({ ...codex }, "models", {
        enumerable: true,
        get: () => {
          reads += 1;
          return codex.models;
        },
      });
      setup([counted]);
      const saved = createModelSelection(ProviderInstanceId.make("codex"), "model-1");
      await using screen = await render(
        <BotModelField environmentId={ENVIRONMENT_ID} value={saved} onChange={vi.fn()} />,
      );
      await expect.element(screen.getByRole("button", { name: "codex/model-1" })).toBeVisible();
      counts.push(reads);
    }
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBe(counts[0]);
  });

  it("asks for an environment first when there is none", async () => {
    setup([]);
    await using _screen = await render(
      <BotModelField environmentId={null} value={null} onChange={() => {}} />,
    );

    await expect
      .element(page.getByRole("button", { name: "Pick an environment first" }))
      .toBeDisabled();
  });
});
