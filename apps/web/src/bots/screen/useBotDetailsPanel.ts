import { useBotsScreenStore } from "./botsScreenStore";

export interface BotDetailsPanelState {
  readonly open: boolean;
  setOpen(open: boolean): void;
  toggle(): void;
}

/** The bot page window: closed until the chat header's name or the details button opens it. */
export function useBotDetailsPanel(): BotDetailsPanelState {
  const open = useBotsScreenStore((state) => state.detailsOpen) ?? false;
  const setOpen = useBotsScreenStore((state) => state.setDetailsOpen);
  return { open, setOpen, toggle: () => setOpen(!open) };
}
