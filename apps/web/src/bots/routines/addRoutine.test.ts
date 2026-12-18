import { EnvironmentId, MessageId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  buildRoutineRequestInput,
  requestRoutine,
  routineRequestText,
  type RoutineRequestDeps,
} from "./addRoutine";

const chatRef = { environmentId: EnvironmentId.make("env-1"), threadId: ThreadId.make("chat-1") };
const ids = { messageId: MessageId.make("message-1"), createdAt: "2026-12-03T00:00:00.000Z" };
const BOT_MODEL = createModelSelection(ProviderInstanceId.make("claudeAgent"), "claude-opus-5-5", [
  { id: "effort", value: "high" },
]);

function deps(send: RoutineRequestDeps["send"] = async () => {}): RoutineRequestDeps {
  return { send, newIds: () => ids, modelSelection: BOT_MODEL };
}

describe("routineRequestText", () => {
  it("prefixes and trims", () => {
    expect(routineRequestText("  every day at 9pm  ")).toBe(
      "Set up this routine: every day at 9pm",
    );
  });
  it("collapses inner newlines and runs of whitespace", () => {
    expect(routineRequestText("a\n\nb \t c")).toBe("Set up this routine: a b c");
  });
  it("returns null for empty or whitespace text", () => {
    expect(routineRequestText("")).toBeNull();
    expect(routineRequestText(" \n\t ")).toBeNull();
  });
  it("cuts user text at 1,000 characters", () => {
    expect(routineRequestText("x".repeat(1_500))).toBe("Set up this routine: " + "x".repeat(1_000));
  });
});

describe("buildRoutineRequestInput", () => {
  it("builds a queued full-access turn on the existing thread without bootstrap", () => {
    const request = buildRoutineRequestInput(chatRef, "Set up this routine: x", ids, BOT_MODEL);
    expect(request).toEqual({
      environmentId: chatRef.environmentId,
      input: {
        threadId: chatRef.threadId,
        message: {
          messageId: ids.messageId,
          role: "user",
          text: "Set up this routine: x",
          attachments: [],
        },
        modelSelection: BOT_MODEL,
        runtimeMode: "full-access",
        interactionMode: "default",
        dispatchMode: "queue",
        createdAt: ids.createdAt,
      },
    });
    expect("bootstrap" in request.input).toBe(false);
  });
  it("carries the bot's model and effort, so the chat runs on them", () => {
    const request = buildRoutineRequestInput(chatRef, "Set up this routine: x", ids, BOT_MODEL);
    expect(request.input.modelSelection).toEqual(BOT_MODEL);
  });
});

describe("requestRoutine", () => {
  it("sends the request text to the bot chat", async () => {
    const send = vi.fn(async () => {});
    await expect(requestRoutine({ chatRef }, " nightly recap ", deps(send))).resolves.toEqual({
      status: "sent",
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      buildRoutineRequestInput(chatRef, "Set up this routine: nightly recap", ids, BOT_MODEL),
    );
  });
  it("refuses empty text without sending", async () => {
    const send = vi.fn(async () => {});
    await expect(requestRoutine({ chatRef }, "  \n ", deps(send))).resolves.toEqual({
      status: "empty",
    });
    expect(send).not.toHaveBeenCalled();
  });
  it("refuses a bot without a chat without sending", async () => {
    const send = vi.fn(async () => {});
    await expect(requestRoutine({ chatRef: null }, "nightly recap", deps(send))).resolves.toEqual({
      status: "no-chat",
    });
    expect(send).not.toHaveBeenCalled();
  });
  it("sends nothing while the bot has no model", async () => {
    const send = vi.fn(async () => {});
    await expect(
      requestRoutine({ chatRef }, "nightly recap", { ...deps(send), modelSelection: null }),
    ).resolves.toEqual({ status: "no-model" });
    expect(send).not.toHaveBeenCalled();
  });
  it("reports a failed send", async () => {
    const error = new Error("offline");
    await expect(
      requestRoutine(
        { chatRef },
        "nightly recap",
        deps(() => Promise.reject(error)),
      ),
    ).resolves.toEqual({ status: "failed", error });
  });
});
