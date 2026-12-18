import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, expectTypeOf, it, vi } from "vite-plus/test";

import type { Bot } from "../botRoster";
import {
  START_CHAT_MESSAGE,
  startChatMessage,
  buildStartBotChatInput,
  createSingleFlight,
  startBotChatOnce,
} from "./startBotChat";
import { useStartBotChat } from "./useStartBotChat";

const ref = {
  environmentId: EnvironmentId.make("remote"),
  projectId: ProjectId.make("scout-project"),
};
const ids = {
  threadId: ThreadId.make("scout-chat"),
  messageId: MessageId.make("first-message"),
  createdAt: "2026-12-03T00:00:00.000Z",
};
const manifest = {
  version: 1,
  name: "Scout",
  handle: "scout",
  title: "Researcher",
  description: "",
  provider: "codex",
  model: "manifest-model",
  homeThreadTitle: "Previous title",
  createdAt: ids.createdAt,
} satisfies Bot["manifest"];
const projectModel = { instanceId: ProviderInstanceId.make("custom"), model: "project-model" };

describe("buildStartBotChatInput", () => {
  it("greets the owner or uses a neutral greeting", () => {
    expect(startChatMessage("Sam")).toContain("say hello to Sam in one sentence.");
    expect(START_CHAT_MESSAGE).toContain("say hello to your person in one sentence.");
  });
  it("starts the first turn in the bot project with its canonical title", () => {
    expect(buildStartBotChatInput({ ref, manifest }, projectModel, ids)).toStrictEqual({
      environmentId: ref.environmentId,
      input: {
        threadId: ids.threadId,
        createdAt: ids.createdAt,
        message: {
          messageId: ids.messageId,
          role: "user",
          text: START_CHAT_MESSAGE,
          attachments: [],
        },
        modelSelection: projectModel,
        runtimeMode: "full-access",
        interactionMode: "default",
        bootstrap: {
          createThread: {
            projectId: ref.projectId,
            title: "Bot Chat @scout",
            modelSelection: projectModel,
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdAt: ids.createdAt,
          },
        },
      },
    });
  });

  it("uses the supplied first message", () => {
    const { input } = buildStartBotChatInput({ ref, manifest }, projectModel, ids, "Welcome back");
    expect(input.message.text).toBe("Welcome back");
  });
});

describe("startBotChatOnce", () => {
  it("shares a pending start for one key while another key can finish independently", async () => {
    const result = {
      ok: true,
      chatRef: { environmentId: ref.environmentId, threadId: ids.threadId },
    } as const;
    const pending = Promise.withResolvers<typeof result>();
    const run = vi.fn(() => pending.promise);
    const otherRun = vi.fn(async () => result);

    const first = startBotChatOnce("remote:scout", run);
    const second = startBotChatOnce("remote:scout", run);
    expect(second).toBe(first);
    await expect(startBotChatOnce("local:scout", otherRun)).resolves.toBe(result);
    expect(otherRun).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);

    pending.resolve(result);
    await expect(first).resolves.toBe(result);
    await expect(second).resolves.toBe(result);
    await expect(startBotChatOnce("remote:scout", run)).resolves.toBe(result);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

it("releases a single-flight key after rejection", async () => {
  const once = createSingleFlight<string>();
  const pending = Promise.withResolvers<string>();
  const first = once("retry", () => pending.promise);
  const error = new Error("Disconnected");
  pending.reject(error);
  await expect(first).rejects.toBe(error);
  await expect(once("retry", async () => "started")).resolves.toBe("started");
});

it("exposes the Start chat hook signature", () => {
  expectTypeOf(useStartBotChat).toEqualTypeOf<
    (bot: Bot) => {
      readonly missingModel: boolean;
      readonly starting: boolean;
      readonly error: string | null;
      start(): Promise<void>;
    }
  >();
});
