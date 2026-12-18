import { useLayoutEffect } from "react";
import { randomUUID } from "~/lib/utils";
import type { Bot } from "../botRoster";
import { useBots } from "../useBots";
import { runRoomTurn, type RoomRunEvent } from "./roomRunner";
import { advanceLastSeen, appendRoomMessages } from "./roomStore";
import { askRoomMember, createRoomTurnDeps } from "./roomTurn";
import type { RoomRunEndReason, RoomRunNotice, RoomsFile, StoredRoom } from "./roomTypes";
import { roomFiles, useRooms } from "./useRooms";

interface RunState {
  running: boolean;
  speaking: string | null;
  lastError: string | null;
  notices: ReadonlyArray<RoomRunNotice>;
}
interface Envelope {
  roomKey: string;
  roomName: string;
  runId: string;
  event: RoomRunEvent;
}
let catalog: { rooms: ReadonlyArray<StoredRoom>; bots: ReadonlyArray<Bot> } | undefined;
const idle: RunState = { running: false, speaking: null, lastError: null, notices: [] };
const states = new Map<string, RunState>();
const controllers = new Map<string, AbortController>();
let runningKeys: ReadonlySet<string> = new Set();
const subscribers = new Set<() => void>();
const listeners = new Set<(envelope: Envelope) => void>();

export function subscribeRoomRunEvents(listener: (envelope: Envelope) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeRuns(listener: () => void) {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}
export const getRunningKeys = () => runningKeys;
export const getRunState = (key: string | null) => (key && states.get(key)) || idle;

function update(key: string, state: RunState) {
  if (state === idle) states.delete(key);
  else states.set(key, state);
  if (runningKeys.has(key) !== state.running) runningKeys = new Set(controllers.keys());
  for (const listener of subscribers) listener();
}

export function stopRoom(key: string | null) {
  if (key !== null) controllers.get(key)?.abort();
}

export async function sendRoom(key: string | null, text: string) {
  if (key === null || controllers.has(key)) return;
  const stored = catalog?.rooms.find((room) => room.key === key);
  if (!stored) return;
  const { host, hostCwd, room, key: roomKey } = stored;
  const runId = randomUUID();
  const controller = new AbortController();
  const abort = () => controller.abort();
  globalThis.window?.addEventListener("pagehide", abort);
  controllers.set(key, controller);
  update(key, { ...idle, running: true });

  let current = stored;
  const write = async (change: (file: RoomsFile) => RoomsFile) => {
    const file = await roomFiles.update(host, hostCwd, change);
    const latest = file.rooms.find((item) => item.id === room.id);
    if (latest) current = { ...stored, room: latest };
  };
  const botFor = (handle: string) =>
    catalog?.bots.find(
      (bot) => bot.ref.environmentId === host.environmentId && bot.manifest.handle === handle,
    );
  function publish(event: RoomRunEvent) {
    for (const listener of listeners) listener({ roomKey, roomName: room.name, runId, event });
  }

  let reason: RoomRunEndReason = "aborted";
  let lastError: string | null = null;
  try {
    reason = await runRoomTurn(
      {
        askMember: ({ member, prompt, signal }) =>
          askRoomMember(createRoomTurnDeps(), {
            stored: current,
            bot: botFor(member.handle)!,
            prompt,
            signal,
          }),
        append: (messages, needsYou) =>
          write((file) => appendRoomMessages(file, room.id, messages, needsYou)),
        advanceLastSeen: (handle, id) =>
          write((file) => advanceLastSeen(file, room.id, handle, id)),
        isAvailable: (handle) => Boolean(botFor(handle)),
        newId: randomUUID,
        now: () => new Date().toISOString(),
      },
      room,
      text,
      controller.signal,
      (event) => {
        if (event.type === "done") return;
        const state = getRunState(key);
        update(key, {
          ...state,
          speaking: event.type === "speaking" ? event.handle : null,
          notices: event.type === "notice" ? [...state.notices, event.notice] : state.notices,
        });
        publish(event);
      },
    );
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
  } finally {
    globalThis.window?.removeEventListener("pagehide", abort);
    controllers.delete(key);
    const { notices } = getRunState(key);
    update(key, notices.length || lastError !== null ? { ...idle, lastError, notices } : idle);
    publish({ type: "done", reason });
  }
}

export function RoomRunnerHost(): null {
  const { bots } = useBots();
  const { rooms } = useRooms();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bind committed room and roster snapshots to this window's runner.
  useLayoutEffect(() => {
    catalog = { rooms, bots };
    return () => {
      catalog = undefined;
    };
  }, [rooms, bots]);
  return null;
}
