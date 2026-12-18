import { describe, expect, it, vi } from "vite-plus/test";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { buildBotMessageInput, readImageAttachment } from "./botComposerSend";

const chatRef = {
  environmentId: EnvironmentId.make("env-test"),
  projectId: ProjectId.make("project-test"),
  threadId: ThreadId.make("thread-test"),
};
const model = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
const ids = { messageId: MessageId.make("message-test"), createdAt: "2026-12-01T00:00:00.000Z" };
const image = (name = "image.png") => ({
  type: "image" as const,
  name,
  mimeType: "image/png",
  sizeBytes: 1,
  dataUrl: "data:image/png;base64,AA==",
});

describe("buildBotMessageInput", () => {
  it("returns null for empty or whitespace drafts", () => {
    expect(buildBotMessageInput(chatRef, { text: "", images: [] }, ids, model)).toBeNull();
    expect(buildBotMessageInput(chatRef, { text: "  \n ", images: [] }, ids, model)).toBeNull();
  });

  it("builds trimmed text and image turns with ChatView defaults", () => {
    const text = buildBotMessageInput(chatRef, { text: " hi ", images: [] }, ids, model);
    expect(text).toMatchObject({
      environmentId: chatRef.environmentId,
      input: {
        threadId: chatRef.threadId,
        createdAt: ids.createdAt,
        message: { messageId: ids.messageId, text: "hi", attachments: [] },
        modelSelection: model,
        runtimeMode: "full-access",
        interactionMode: "default",
      },
    });
    expect(
      buildBotMessageInput(chatRef, { text: "", images: [image()] }, ids, model)?.input.message,
    ).toMatchObject({ text: "", attachments: [image()] });
  });

  it("always sends the given model selection and caps images at eight", () => {
    const modelSelection = createModelSelection(ProviderInstanceId.make("claudeAgent"), "opus");
    const result = buildBotMessageInput(
      chatRef,
      { text: "x", images: Array.from({ length: 9 }, (_, i) => image(`${i}.png`)) },
      ids,
      modelSelection,
    );
    expect(result?.input.modelSelection).toBe(modelSelection);
    expect(result?.input.message.attachments).toHaveLength(8);
  });
});

describe("readImageAttachment", () => {
  it("rejects non-images and oversized files", async () => {
    expect(await readImageAttachment(new File(["x"], "note.txt", { type: "text/plain" }))).toEqual({
      ok: false,
      reason: "not-image",
    });
    expect(
      await readImageAttachment(
        new File([new Uint8Array(PROVIDER_SEND_TURN_MAX_IMAGE_BYTES + 1)], "large.png", {
          type: "image/png",
        }),
      ),
    ).toEqual({ ok: false, reason: "too-large" });
  });

  it("reads a PNG data URL and reports FileReader errors", async () => {
    const original = globalThis.FileReader;
    class SuccessReader {
      result: string | ArrayBuffer | null = "data:image/png;base64,AA==";
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      readAsDataURL() {
        this.onload?.();
      }
    }
    vi.stubGlobal("FileReader", SuccessReader);
    const result = await readImageAttachment(
      new File([new Uint8Array([0])], "tiny.png", { type: "image/png" }),
    );
    expect(result).toMatchObject({
      ok: true,
      attachment: {
        type: "image",
        name: "tiny.png",
        mimeType: "image/png",
        sizeBytes: 1,
        dataUrl: expect.stringMatching(/^data:image\/png;base64,/),
      },
    });
    class ErrorReader {
      result: string | ArrayBuffer | null = null;
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      readAsDataURL() {
        this.onerror?.();
      }
    }
    vi.stubGlobal("FileReader", ErrorReader);
    try {
      expect(
        await readImageAttachment(new File(["x"], "error.png", { type: "image/png" })),
      ).toEqual({ ok: false, reason: "unreadable" });
    } finally {
      vi.stubGlobal("FileReader", original);
    }
  });
});
