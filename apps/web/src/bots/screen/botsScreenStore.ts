import type { ScopedProjectRef } from "@t3tools/contracts";
import { create } from "zustand";

export interface NewBotPreset {
  readonly name: string;
  readonly title: string;
  readonly description: string;
}

export type BotDetailsTab = "settings" | "knowledge";

export interface BotsScreenState {
  readonly newBot: { readonly open: boolean; readonly preset: NewBotPreset | null };
  readonly editingBot: ScopedProjectRef | null;
  readonly memoryBot: ScopedProjectRef | null;
  /** null until the user toggles it; then the width default applies (see useBotDetailsPanel). */
  readonly detailsOpen: boolean | null;
  /** Kept across bot switches. */
  readonly detailsTab: BotDetailsTab;
  openNewBot(preset?: NewBotPreset): void;
  closeNewBot(): void;
  openEditBot(ref: ScopedProjectRef): void;
  closeEditBot(): void;
  openMemory(ref: ScopedProjectRef): void;
  closeMemory(): void;
  setDetailsOpen(open: boolean): void;
  setDetailsTab(tab: BotDetailsTab): void;
}

export const useBotsScreenStore = create<BotsScreenState>((set) => ({
  newBot: { open: false, preset: null },
  editingBot: null,
  memoryBot: null,
  detailsOpen: null,
  detailsTab: "settings",
  openNewBot: (preset) => set({ newBot: { open: true, preset: preset ?? null } }),
  closeNewBot: () => set({ newBot: { open: false, preset: null } }),
  openEditBot: (editingBot) => set({ editingBot, detailsOpen: true }),
  closeEditBot: () => set({ editingBot: null }),
  openMemory: (memoryBot) => set({ memoryBot }),
  closeMemory: () => set({ memoryBot: null }),
  setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
  setDetailsTab: (detailsTab) => set({ detailsTab }),
}));
