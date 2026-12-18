import { createBotPreviewStore } from "@t3tools/client-runtime/bots/chat-preview";
import { EnvironmentId, ThreadId, type OrchestrationV2ThreadTranscript } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { botPreview, mobilePreviewTargets } from "./botPreview.logic";

const at = "2026-12-01T12:00:00.000Z";
const text = "## Update\n@user, check **the** [plan](https://example.org).";

describe("botPreview", () => {
  it("keeps an inline @user reference out of the mention flag", () => {
    expect(
      botPreview({ role: "assistant", text: "Assigned to @user", at }, null).mentionsUser,
    ).toBe(false);
  });

  it.each([
    ["assistant", null, false, true],
    ["assistant", at, false, false],
    ["user", null, true, false],
  ] as const)(
    "formats the latest %s message with last reply %s",
    (role, reply, fromUser, mentionsUser) => {
      expect(botPreview({ role, text, at }, reply)).toEqual({
        text: "Update @user, check the plan.",
        fromUser,
        mentionsUser,
      });
    },
  );
});

it.each(["null", "error"])(
  "retries a %s transcript on reconnect without new chat activity",
  async (failure) => {
    const environmentId = EnvironmentId.make("local");
    const target = {
      environmentId,
      threadId: ThreadId.make("chat"),
      key: "chat",
      working: false,
      revision: "settled",
    };
    const first = Promise.withResolvers<OrchestrationV2ThreadTranscript | null>();
    const fetch = vi.fn(() => first.promise);
    const store = createBotPreviewStore(fetch);
    const want = (connectionState: "connected" | "reconnecting") =>
      store.want(mobilePreviewTargets([target], [{ environmentId, connectionState }]));

    want("connected");
    if (failure === "null") first.resolve(null);
    else first.reject(new Error("disconnected"));
    await first.promise.catch(() => null);
    want("reconnecting");
    expect(fetch).toHaveBeenCalledTimes(1);
    want("connected");
    want("connected");
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);
