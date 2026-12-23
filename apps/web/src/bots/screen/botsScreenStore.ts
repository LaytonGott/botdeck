import type { EnvironmentId, ScopedProjectRef } from "@t3tools/contracts";
import { create } from "zustand";

import type { BotAvatarSpec } from "../botManifest";
import type { BotFormValues } from "../newBot/botFormValues";

export interface NewBotPreset {
  readonly name: string;
  readonly title: string;
  readonly description: string;
}

/** A half-filled New Bot form, kept while its user is away connecting a provider. */
export interface NewBotDraft {
  readonly values: BotFormValues;
  readonly face: BotAvatarSpec;
}

export type BotDetailsTab = "settings" | "knowledge";

/** A template under review, and where it was opened from so Cancel can go back there. */
export interface TemplateReview {
  readonly gistId: string;
  readonly from: "gallery" | "link";
  /** The computer picked before leaving to connect a provider on it. */
  readonly environmentId?: EnvironmentId;
}

export interface BotsScreenState {
  readonly newBot: {
    readonly open: boolean;
    readonly preset: NewBotPreset | null;
    readonly draft?: NewBotDraft;
  };
  readonly editingBot: ScopedProjectRef | null;
  readonly memoryBot: ScopedProjectRef | null;
  /** null until the user toggles it; then the width default applies (see useBotDetailsPanel). */
  readonly detailsOpen: boolean | null;
  /** Kept across bot switches. */
  readonly detailsTab: BotDetailsTab;
  readonly templateGalleryOpen: boolean;
  readonly templateReview: TemplateReview | null;
  openNewBot(preset?: NewBotPreset): void;
  closeNewBot(): void;
  keepNewBotDraft(draft: NewBotDraft): void;
  openEditBot(ref: ScopedProjectRef): void;
  closeEditBot(): void;
  openMemory(ref: ScopedProjectRef): void;
  closeMemory(): void;
  setDetailsOpen(open: boolean): void;
  setDetailsTab(tab: BotDetailsTab): void;
  openTemplateGallery(): void;
  closeTemplateGallery(): void;
  reviewTemplate(review: TemplateReview): void;
  keepTemplateReviewEnvironment(environmentId: EnvironmentId): void;
  /** Closes the review; one opened from the gallery goes back to it unless the bot was added. */
  closeTemplateReview(added?: boolean): void;
  /** Closes `review` once its bot was added; false, changing nothing, when another one is open. */
  finishTemplateReview(review: TemplateReview): boolean;
}

export const useBotsScreenStore = create<BotsScreenState>((set, get) => ({
  newBot: { open: false, preset: null },
  editingBot: null,
  memoryBot: null,
  detailsOpen: null,
  detailsTab: "settings",
  templateGalleryOpen: false,
  templateReview: null,
  openNewBot: (preset) => set({ newBot: { open: true, preset: preset ?? null } }),
  closeNewBot: () => set({ newBot: { open: false, preset: null } }),
  keepNewBotDraft: (draft) => set(({ newBot }) => ({ newBot: { ...newBot, draft } })),
  openEditBot: (editingBot) => set({ editingBot, detailsOpen: true }),
  closeEditBot: () => set({ editingBot: null }),
  openMemory: (memoryBot) => set({ memoryBot }),
  closeMemory: () => set({ memoryBot: null }),
  setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
  setDetailsTab: (detailsTab) => set({ detailsTab }),
  openTemplateGallery: () =>
    set({ templateGalleryOpen: true, newBot: { open: false, preset: null } }),
  closeTemplateGallery: () => set({ templateGalleryOpen: false }),
  // The same template again keeps the open review, which may already be adding its bot.
  reviewTemplate: (review) =>
    set(({ templateReview }) => ({
      templateReview: templateReview?.gistId === review.gistId ? templateReview : review,
      templateGalleryOpen: false,
    })),
  keepTemplateReviewEnvironment: (environmentId) =>
    set(({ templateReview }) => ({
      templateReview: templateReview && { ...templateReview, environmentId },
    })),
  closeTemplateReview: (added = false) =>
    set((state) => ({
      templateReview: null,
      templateGalleryOpen: !added && state.templateReview?.from === "gallery",
    })),
  finishTemplateReview: (review) => {
    if (get().templateReview !== review) return false;
    get().closeTemplateReview(true);
    return true;
  },
}));
