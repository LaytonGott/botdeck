import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  type ModelSelection,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { Atom } from "effect/reactivity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { CODEX, EFFORT_PROVIDERS, OPUS_HIGH } from "../details/effortProviders.fixture";
import { useDefaultBotModel } from "./useDefaultBotModel";

const mocks = vi.hoisted(() => ({
  settings: null as unknown,
  providers: null as unknown,
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      settingsValueAtom: (() => mocks.settings) as never,
      providersValueAtom: (() => mocks.providers) as never,
    },
  };
});

function read(settings: ServerSettings): ModelSelection | null {
  mocks.settings = Atom.make<ServerSettings | null>(settings);
  mocks.providers = Atom.make<ReadonlyArray<ServerProvider> | null>(EFFORT_PROVIDERS);
  let result: ModelSelection | null = null;
  function Probe() {
    result = useDefaultBotModel(EnvironmentId.make("env-a"));
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return result;
}

it("starts new bots on the first ready provider's default model, its default effort written out", () => {
  expect(read(DEFAULT_SERVER_SETTINGS)).toEqual(OPUS_HIGH);
});

it("never reads the environment's default model setting, which bots no longer have", () => {
  const configured = createModelSelection(CODEX, "gpt-6.3-astra", [
    { id: "reasoningEffort", value: "xhigh" },
  ]);
  expect(read({ ...DEFAULT_SERVER_SETTINGS, defaultModelSelection: configured })).toEqual(
    OPUS_HIGH,
  );
});
