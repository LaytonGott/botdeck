import { botNeedsYou, type NeedsYouReason } from "@t3tools/client-runtime/bots/needs-you";
import type { Bot } from "@t3tools/client-runtime/bots/roster";
import type { BotPreview } from "./useBotPreviews";

export interface BotRowModel {
  readonly key: string;
  readonly name: string;
  readonly secondary: string;
  readonly working: boolean;
  readonly needsYou: NeedsYouReason | null;
  readonly hasChat: boolean;
  readonly lastActivityAt: string | null;
}

export function botRowModel(bot: Bot, preview?: BotPreview): BotRowModel {
  const reason = botNeedsYou({ chat: bot.chat, latest: null });
  return {
    key: `${bot.ref.environmentId}:${bot.ref.projectId}`,
    name: bot.manifest.name,
    secondary: bot.manifest.title,
    working: bot.working,
    needsYou: reason ?? (bot.chat && preview?.mentionsUser ? "mention" : null),
    hasChat: bot.chat !== null,
    lastActivityAt: bot.lastActivityAt,
  };
}
