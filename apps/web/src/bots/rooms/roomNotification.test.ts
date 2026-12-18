import type { AnyRouter } from "@tanstack/react-router";
import { afterEach, expect, it, vi } from "vite-plus/test";
import type { RoomRunEvent } from "./roomRunner";
import { subscribeRoomRunEvents } from "./RoomRunnerHost";
import {
  roomNotificationCopy,
  roomNotificationTarget,
  startRoomNotifications,
} from "./roomNotification";

const { toast, sound } = vi.hoisted(() => ({
  toast: vi.fn<(options: { actionProps: { onClick: () => void } }) => string>(),
  sound: vi.fn(),
}));
vi.mock("./RoomRunnerHost", () => ({ subscribeRoomRunEvents: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ toastManager: { add: toast, close: vi.fn() } }));
vi.mock("~/hooks/useSettings", () => ({
  getClientSettings: () => ({
    notificationMode: "notifications-and-sound",
    inAppNotificationsEnabled: true,
  }),
}));
vi.mock("~/threadNotifications", async (original) => ({
  ...(await original<typeof import("~/threadNotifications")>()),
  playNotificationSound: sound,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  ["Intro\n@user, pick a date?\nFooter", "@scout: pick a date?"],
  ["@user", "@scout is waiting for you"],
  ["@user " + "x".repeat(150), "@scout: " + "x".repeat(131) + "…"],
])("formats the first mention line %#", (text, body) => {
  expect(roomNotificationCopy({ roomName: "Launch", handle: "scout", text })).toEqual({
    title: "Your turn in Launch",
    body,
  });
});

const target = {
  focused: true,
  visible: true,
  activeRoomKey: "room",
  roomKey: "room",
  inAppNotificationsEnabled: true,
  mode: "notifications",
  permission: "granted",
} as const;
it.each([
  [{}, "none"],
  [{ activeRoomKey: "other" }, "toast"],
  [{ activeRoomKey: null, inAppNotificationsEnabled: false }, "none"],
  [{ focused: false }, "desktop"],
  [{ visible: false }, "desktop"],
  [{ focused: false, permission: "denied" }, "none"],
  [{ focused: false, mode: "sound" }, "none"],
] as const)("chooses a delivery target %#", (overrides, expected) => {
  expect(roomNotificationTarget({ ...target, ...overrides })).toBe(expected);
});

it.each([true, false])(
  "delivers the first bot mention per run and opens its room (focused %s)",
  (focused) => {
    const navigate = vi.fn();
    const focus = vi.fn();
    const revealWindow = vi.fn(async () => {});
    vi.stubGlobal("window", { focus, desktopBridge: { revealWindow } });
    vi.stubGlobal("document", { hasFocus: () => focused, visibilityState: "visible" });
    const notifications: EventTarget[] = [];
    vi.stubGlobal(
      "Notification",
      class extends EventTarget {
        static permission = "granted";
        close = vi.fn();
        constructor(
          readonly title: string,
          readonly options: NotificationOptions,
        ) {
          super();
          notifications.push(this);
        }
      },
    );
    const unsubscribe = vi.fn();
    vi.mocked(subscribeRoomRunEvents).mockReturnValue(unsubscribe);
    const location = { pathname: "/bots", search: { room: "other" } };
    const stop = startRoomNotifications({ state: { location }, navigate } as unknown as AnyRouter);
    const listener = vi.mocked(subscribeRoomRunEvents).mock.calls[0]![0];
    const emit = (runId: string, event: RoomRunEvent) =>
      listener({ roomKey: "room", roomName: "Launch", runId, event });
    const posted = (author: string, text: string): RoomRunEvent => ({
      type: "posted",
      message: { author, text, id: "id", at: "now" },
    });
    emit("a", posted("scout", "hi @user"));
    emit("a", { type: "passed", handle: "scout" });
    emit("a", posted("user", "@user"));
    expect(sound).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(notifications).toHaveLength(0);
    emit("a", posted("scout", "@user, pick a date?"));
    emit("a", posted("other", "@user again"));
    emit("b", posted("scout", "@user again"));
    expect(sound).toHaveBeenCalledTimes(2);
    expect(sound).toHaveBeenCalledWith("input", expect.any(Function));
    if (focused) {
      expect(toast).toHaveBeenCalledTimes(2);
      expect(toast.mock.calls[0]![0]).toMatchObject({
        title: "Your turn in Launch",
        description: "@scout: pick a date?",
        actionProps: { children: "Open room" },
      });
      toast.mock.calls[0]![0].actionProps.onClick();
    } else {
      expect(notifications).toHaveLength(2);
      expect(notifications[0]).toMatchObject({
        title: "Your turn in Launch",
        options: { tag: "botdeck-room:room", body: "@scout: pick a date?" },
      });
      notifications[0]!.dispatchEvent(new Event("click"));
      expect(focus).toHaveBeenCalledOnce();
      expect(revealWindow).toHaveBeenCalledOnce();
    }
    expect(navigate).toHaveBeenCalledWith({ to: "/bots", search: { room: "room" } });
    if (focused) {
      location.search.room = "room";
      emit("c", posted("scout", "@user"));
      location.search.room = "other";
      emit("c", posted("scout", "@user again"));
      expect(toast).toHaveBeenCalledTimes(2);
      expect(sound).toHaveBeenCalledTimes(2);
    }
    stop();
    expect(unsubscribe).toHaveBeenCalledOnce();
  },
);
