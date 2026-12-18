import {
  hasUserMention,
  previewLine,
  type BotChatPreview,
  type PreviewTarget,
} from "@t3tools/client-runtime/bots/chat-preview";

import type { EnvironmentConnectionSummary } from "@t3tools/client-runtime/state/presentation";

export function mobilePreviewTargets(
  targets: ReadonlyArray<PreviewTarget>,
  environments: ReadonlyArray<
    Pick<EnvironmentConnectionSummary, "environmentId" | "connectionState">
  >,
) {
  const connected = new Set(
    environments
      .filter((env) => env.connectionState === "connected")
      .map((env) => env.environmentId),
  );
  // Park disconnected chats without evicting their cached preview. Reconnecting restores the
  // content revision, giving even a previously failed read a fresh attempt.
  return targets.map((target) =>
    connected.has(target.environmentId)
      ? target
      : { ...target, revision: "offline", working: true },
  );
}

export function botPreview(latest: BotChatPreview, latestUserMessageAt: string | null) {
  const fromUser = latest.role === "user";
  return {
    text: previewLine(latest.text),
    fromUser,
    mentionsUser:
      !fromUser &&
      hasUserMention(latest.text) &&
      (latestUserMessageAt === null ||
        latest.at === null ||
        Date.parse(latestUserMessageAt) < Date.parse(latest.at)),
  } as const;
}
