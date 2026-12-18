import type { EnvironmentThreadShell } from "../state/shell.ts";

export type NeedsYouReason = "approval" | "question" | "mention";

export interface NeedsYouInput {
  readonly chat: Pick<
    EnvironmentThreadShell,
    "hasPendingApprovals" | "hasPendingUserInput" | "pendingSubagentRequest" | "latestUserMessageAt"
  > | null;
  readonly latest: {
    readonly text: string;
    readonly role: "assistant" | "user";
    readonly at: string | null;
  } | null;
}

function hasUserMention(text: string): boolean {
  return /^[^\S\r\n]*@user(?=$|[\s\p{P}])/imu.test(text);
}

export function botNeedsYou({ chat, latest }: NeedsYouInput): NeedsYouReason | null {
  if (chat === null) return null;
  if (chat.hasPendingApprovals || chat.pendingSubagentRequest === "approval") return "approval";
  if (chat.hasPendingUserInput || chat.pendingSubagentRequest === "user_input") return "question";
  if (
    latest?.role === "assistant" &&
    (latest.at === null ||
      chat.latestUserMessageAt === null ||
      Date.parse(chat.latestUserMessageAt) < Date.parse(latest.at)) &&
    hasUserMention(latest.text)
  ) {
    return "mention";
  }
  return null;
}
