import type { UploadChatImageAttachment } from "@t3tools/contracts";
import { create } from "zustand";

import { BOT_COMPOSER_MAX_IMAGES, type BotMessageDraft } from "./botComposerSend";

export const EMPTY_BOT_COMPOSER_DRAFT: BotMessageDraft = { text: "", images: [] };

/** Unsent composer drafts, kept in memory per chat (keyed by `scopedThreadKey(chatRef)`). */
export interface BotComposerDraftsState {
  readonly drafts: Readonly<Record<string, BotMessageDraft>>;
  setText(chatKey: string, text: string): void;
  /** Skips images already in the draft and keeps the first up to the composer's cap. */
  addImages(chatKey: string, images: ReadonlyArray<UploadChatImageAttachment>): void;
  removeImage(chatKey: string, index: number): void;
  clear(chatKey: string): void;
  /** Puts a draft that failed to send back ahead of anything typed since. */
  restore(chatKey: string, unsent: BotMessageDraft): void;
}

/** Drops repeated images and keeps the first up to the composer's cap. */
export function capDraftImages(
  images: ReadonlyArray<UploadChatImageAttachment>,
): ReadonlyArray<UploadChatImageAttachment> {
  return images
    .filter((image, at, all) => all.findIndex(({ dataUrl }) => dataUrl === image.dataUrl) === at)
    .slice(0, BOT_COMPOSER_MAX_IMAGES);
}

export const useBotComposerDrafts = create<BotComposerDraftsState>((set) => {
  const update = (chatKey: string, change: (draft: BotMessageDraft) => BotMessageDraft) =>
    set(({ drafts }) => ({
      drafts: { ...drafts, [chatKey]: change(drafts[chatKey] ?? EMPTY_BOT_COMPOSER_DRAFT) },
    }));
  return {
    drafts: {},
    setText: (chatKey, text) => update(chatKey, (draft) => ({ ...draft, text })),
    addImages: (chatKey, images) =>
      update(chatKey, (draft) => ({
        ...draft,
        images: capDraftImages([...draft.images, ...images]),
      })),
    removeImage: (chatKey, index) =>
      update(chatKey, (draft) => ({
        ...draft,
        images: draft.images.filter((_, at) => at !== index),
      })),
    clear: (chatKey) =>
      set(({ drafts }) => {
        if (!(chatKey in drafts)) return {};
        const { [chatKey]: _removed, ...rest } = drafts;
        return { drafts: rest };
      }),
    restore: (chatKey, unsent) =>
      update(chatKey, (draft) => ({
        text: [unsent.text, draft.text].filter((text) => text.length > 0).join("\n"),
        images: capDraftImages([...unsent.images, ...draft.images]),
      })),
  };
});
