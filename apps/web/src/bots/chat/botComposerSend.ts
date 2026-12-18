import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import type {
  EnvironmentId,
  MessageId,
  ModelSelection,
  ScopedThreadRef,
  UploadChatImageAttachment,
} from "@t3tools/contracts";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts";

export interface BotMessageDraft {
  readonly text: string;
  readonly images: ReadonlyArray<UploadChatImageAttachment>;
}

export type ImageAttachmentResult =
  | { readonly ok: true; readonly attachment: UploadChatImageAttachment }
  | { readonly ok: false; readonly reason: "not-image" | "too-large" | "unreadable" };

export const BOT_COMPOSER_MAX_IMAGES = 8;

/** The turn a draft sends to the bot's chat, always on the bot's model and effort. */
export function buildBotMessageInput(
  chatRef: ScopedThreadRef,
  draft: BotMessageDraft,
  ids: { readonly messageId: MessageId; readonly createdAt: string },
  modelSelection: ModelSelection,
): { readonly environmentId: EnvironmentId; readonly input: StartThreadTurnInput } | null {
  if (!draft.text.trim() && !draft.images.length) return null;
  return {
    environmentId: chatRef.environmentId,
    input: {
      threadId: chatRef.threadId,
      createdAt: ids.createdAt,
      message: {
        messageId: ids.messageId,
        role: "user",
        text: draft.text.trim(),
        attachments: draft.images.slice(0, BOT_COMPOSER_MAX_IMAGES),
      },
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
    },
  };
}

export async function readImageAttachment(file: File): Promise<ImageAttachmentResult> {
  if (!file.type.startsWith("image/")) return { ok: false, reason: "not-image" };
  if (file.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) return { ok: false, reason: "too-large" };
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, reason: "unreadable" });
    reader.onload = () => {
      if (typeof reader.result !== "string") return resolve({ ok: false, reason: "unreadable" });
      resolve({
        ok: true,
        attachment: {
          type: "image",
          name: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          dataUrl: reader.result,
        },
      });
    };
    reader.readAsDataURL(file);
  });
}
