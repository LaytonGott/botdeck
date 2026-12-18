import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import type { toastManager } from "./ui/toast";

const { add, update, openExternal, runAtomCommand } = vi.hoisted(() => ({
  add: vi.fn<typeof toastManager.add>(),
  update: vi.fn<typeof toastManager.update>(),
  openExternal: vi.fn(async (_url: string) => {}),
  runAtomCommand: vi.fn(),
}));
vi.mock("./ui/toast", () => ({ toastManager: { add, update, close: vi.fn() } }));
vi.mock("../localApi", () => ({ readLocalApi: () => ({ shell: { openExternal } }) }));
vi.mock("../rpc/atomRegistry", () => ({ appAtomRegistry: {} }));
vi.mock("../state/sourceControl", () => ({
  sourceControlEnvironment: { checkStarred: {}, star: {} },
}));
vi.mock("@t3tools/client-runtime/state/runtime", () => ({ runAtomCommand }));

const environmentId = EnvironmentId.make("environment-1");

describe("recordPromptSent", () => {
  it("never shows the upstream GitHub star prompt in BotDeck", async () => {
    vi.useFakeTimers();
    const store = new Map<string, string>([["t3code:github-star-prompt:sent", "10"]]);
    vi.stubGlobal("document", { hasFocus: () => true, activeElement: null });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
    });

    try {
      const { recordPromptSent } = await import("./GitHubStarPrompt");
      for (let i = 0; i < 10; i++) {
        await recordPromptSent(environmentId);
      }
      await vi.advanceTimersByTimeAsync(60_000);

      expect(add).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(runAtomCommand).not.toHaveBeenCalled();
      expect(openExternal).not.toHaveBeenCalled();
      expect(store.get("t3code:github-star-prompt:sent")).toBe("10");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
