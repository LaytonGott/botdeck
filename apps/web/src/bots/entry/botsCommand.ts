import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon } from "lucide-react";
import { createElement, type ReactNode } from "react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "~/components/CommandPalette.logic";

export const BOTS_PATH = "/bots";

export function isBotsPathname(pathname: string): boolean {
  return pathname === BOTS_PATH || pathname.startsWith(`${BOTS_PATH}/`);
}

export function openBotsCommandItem(input: {
  readonly title: string;
  readonly icon: ReactNode;
  readonly openBots: () => Promise<void>;
}): CommandPaletteActionItem {
  return {
    kind: "action",
    value: "action:bots",
    searchTerms: ["bots", "bot", "agents", "team", "roster"],
    title: input.title,
    icon: input.icon,
    run: input.openBots,
  };
}

export function useOpenBotsCommandItem(): CommandPaletteActionItem {
  const navigate = useNavigate();
  const gt = useGT();
  return openBotsCommandItem({
    title: gt`Open Bots`,
    icon: createElement(BotIcon, { className: ITEM_ICON_CLASS }),
    openBots: async () => {
      await navigate({ to: BOTS_PATH });
    },
  });
}
