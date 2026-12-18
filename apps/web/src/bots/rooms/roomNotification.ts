import type { AnyRouter } from "@tanstack/react-router";
import type { ClientSettings } from "@t3tools/contracts/settings";
import { msg } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { getClientSettings } from "~/hooks/useSettings";
import { m, type MessageResolver } from "~/i18n/messages";
import {
  hasDesktopNotifications,
  hasNotificationSound,
  playNotificationSound,
} from "~/threadNotifications";
import { BOTS_PATH } from "../entry/botsCommand";
import { previewLine, userMentionBody } from "../preview/botChatPreview";
import { subscribeRoomRunEvents } from "./RoomRunnerHost";
import { mentionsUser } from "./roomRounds";

export function roomNotificationCopy(
  { roomName, handle, text }: { roomName: string; handle: string; text: string },
  resolve: MessageResolver = m,
) {
  const line = userMentionBody(text);
  return {
    title: resolve(msg`Your turn in ${{ roomName }}`),
    body: previewLine(
      line
        ? resolve(msg`@${{ handle }}: ${{ line }}`)
        : resolve(msg`@${{ handle }} is waiting for you`),
      140,
    ),
  };
}

export function roomNotificationTarget(input: {
  focused: boolean;
  visible: boolean;
  activeRoomKey: string | null;
  roomKey: string;
  inAppNotificationsEnabled: boolean;
  mode: ClientSettings["notificationMode"];
  permission: NotificationPermission | "unsupported";
}) {
  if (input.focused && input.visible) {
    return input.activeRoomKey !== input.roomKey && input.inAppNotificationsEnabled
      ? "toast"
      : "none";
  }
  return hasDesktopNotifications(input.mode) && input.permission === "granted" ? "desktop" : "none";
}

export function startRoomNotifications(router: AnyRouter): () => void {
  const mentionedRuns = new Set<string>();
  return subscribeRoomRunEvents(({ roomKey, roomName, runId, event }) => {
    if (event.type === "done") {
      mentionedRuns.delete(runId);
      return;
    }
    if (
      event.type !== "posted" ||
      event.message.author === "user" ||
      mentionedRuns.has(runId) ||
      !mentionsUser(event.message.text)
    )
      return;
    mentionedRuns.add(runId);
    const { notificationMode: mode, inAppNotificationsEnabled } = getClientSettings();
    const { pathname, search } = router.state.location;
    const target = roomNotificationTarget({
      focused: document.hasFocus(),
      visible: document.visibilityState === "visible",
      activeRoomKey:
        (pathname === BOTS_PATH || pathname === `${BOTS_PATH}/`) && typeof search.room === "string"
          ? search.room
          : null,
      roomKey,
      inAppNotificationsEnabled,
      mode,
      permission: typeof Notification === "undefined" ? "unsupported" : Notification.permission,
    });
    if (target === "none") return;
    const { title, body } = roomNotificationCopy({
      roomName,
      handle: event.message.author,
      text: event.message.text,
    });
    const openRoom = () => router.navigate({ to: BOTS_PATH, search: { room: roomKey } });
    if (target === "toast") {
      const id = toastManager.add({
        type: "warning",
        title,
        description: body,
        actionProps: {
          children: m(msg("Open room")),
          onClick: () => {
            toastManager.close(id);
            void openRoom();
          },
        },
      });
    } else {
      try {
        const notification = new Notification(title, {
          body,
          tag: `botdeck-room:${roomKey}`,
          silent: true,
        });
        notification.addEventListener("click", () => {
          notification.close();
          window.focus();
          void window.desktopBridge?.revealWindow().catch(() => undefined);
          void openRoom();
        });
      } catch {
        // Browsers can grant permission but reject the Notification constructor.
        return;
      }
    }
    if (hasNotificationSound(mode)) {
      void playNotificationSound("input", () =>
        hasNotificationSound(getClientSettings().notificationMode),
      );
    }
  });
}
