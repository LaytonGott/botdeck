import type { NeedsYouReason } from "../attention/needsYou";
import type { Bot } from "../botRoster";
import { previewLine, userMentionBody, type BotChatPreview } from "../preview/botChatPreview";

export type RosterRowKind = "waiting" | "working" | "preview" | "role" | "no-chat" | "looking";

export interface RosterRowModel {
  readonly kind: RosterRowKind;
  /** One stripped line, or null when the row shows a localized fallback for its kind/reason. */
  readonly text: string | null;
  /** The preview is the user's own message ("You: " prefix). */
  readonly fromUser: boolean;
  readonly reason: NeedsYouReason | null;
  /** Show the accent dot. */
  readonly needsYou: boolean;
}

export interface RosterRowInput {
  readonly bot: Pick<Bot, "chat" | "chatLookup" | "working" | "manifest">;
  readonly preview: BotChatPreview | null | undefined;
  readonly reason: NeedsYouReason | null;
}

export function rosterRowModel(input: RosterRowInput): RosterRowModel {
  const { bot, preview, reason } = input;
  let kind: RosterRowKind;
  let text: string | null;
  let fromUser = false;
  let needsYou = false;

  if (bot.chat === null) {
    kind = bot.chatLookup === "resolved" ? "no-chat" : "looking";
    text = kind === "looking" ? bot.manifest.title : null;
  } else if (reason !== null) {
    kind = "waiting";
    needsYou = true;
    text =
      preview?.role === "assistant"
        ? previewLine(userMentionBody(preview.text) ?? preview.text)
        : null;
    if (text === "") text = null;
  } else if (bot.working) {
    kind = "working";
    text = null;
  } else if (preview != null) {
    kind = "preview";
    text = previewLine(preview.text);
    fromUser = preview.role === "user";
  } else {
    kind = "role";
    text = bot.manifest.title;
  }

  return {
    kind,
    text,
    fromUser,
    reason,
    needsYou,
  };
}
