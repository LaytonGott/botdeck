import { useSyncExternalStore } from "react";
import { getRunState, getRunningKeys, sendRoom, stopRoom, subscribeRuns } from "./RoomRunnerHost";
import type { RoomRunNotice } from "./roomTypes";

export interface RoomRunnerState {
  readonly running: boolean;
  readonly speaking: string | null;
  readonly lastError: string | null;
  readonly notices: ReadonlyArray<RoomRunNotice>;
  send(text: string): void;
  stop(): void;
}

export function useRoomRunner(roomKey: string | null): RoomRunnerState {
  const snapshot = () => getRunState(roomKey);
  const state = useSyncExternalStore(subscribeRuns, snapshot, snapshot);
  return {
    ...state,
    send(text) {
      void sendRoom(roomKey, text);
    },
    stop() {
      stopRoom(roomKey);
    },
  };
}

export function useRunningRoomKeys(): ReadonlySet<string> {
  return useSyncExternalStore(subscribeRuns, getRunningKeys, getRunningKeys);
}
