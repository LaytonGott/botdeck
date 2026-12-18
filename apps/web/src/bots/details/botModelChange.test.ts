import { ProviderInstanceId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it } from "vite-plus/test";

import { botModelChange } from "./botModelChange";

const CODEX = ProviderInstanceId.make("codex");
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const CURRENT = createModelSelection(CODEX, "gpt-test", [{ id: "reasoningEffort", value: "high" }]);

describe("botModelChange", () => {
  it("is none for the same model, instance and options", () => {
    const same = createModelSelection(CODEX, "gpt-test", [
      { id: "reasoningEffort", value: "high" },
    ]);
    expect(botModelChange(CURRENT, same)).toBe("none");
  });

  it("applies now for another model on the same instance", () => {
    expect(botModelChange(CURRENT, createModelSelection(CODEX, "gpt-other"))).toBe("now");
  });

  it("applies now for the same model with other options", () => {
    const lower = createModelSelection(CODEX, "gpt-test", [
      { id: "reasoningEffort", value: "low" },
    ]);
    expect(botModelChange(CURRENT, lower)).toBe("now");
  });

  it("waits for the next message on another instance", () => {
    expect(botModelChange(CURRENT, createModelSelection(CLAUDE, "gpt-test"))).toBe("next-message");
  });
});
