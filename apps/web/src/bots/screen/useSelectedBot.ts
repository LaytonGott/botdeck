import { ScopedProjectRef } from "@t3tools/contracts";
import { useMatch, useNavigate, useSearch } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";

const botRoute = "/_chat/bots/$environmentId/$projectId";
const isProjectRef = Schema.is(ScopedProjectRef);
export const LAST_BOT_STORAGE_KEY = "t3code:bots:last-bot:v1";
const LastBot = Schema.NullOr(ScopedProjectRef);

export function useSelectedBotRef(): ScopedProjectRef | null {
  return (
    useMatch({
      from: botRoute,
      shouldThrow: false,
      select: ({ params }) => (isProjectRef(params) ? params : null),
    }) ?? null
  );
}

export function useOpenBot(): (ref: ScopedProjectRef) => void {
  const navigate = useNavigate();
  return (ref) => {
    void navigate({ to: "/bots/$environmentId/$projectId", params: ref, search: {} });
  };
}

export function useSelectedRoomId(): string | null {
  return useSearch({ from: "/_chat/bots", select: (search) => search.room ?? null });
}

export function useOpenRoom(): (roomId: string | null) => void {
  const navigate = useNavigate();
  return (roomId) => {
    void navigate({ to: ".", search: (prev) => ({ ...prev, room: roomId ?? undefined }) });
  };
}

/** The bot open last in this browser, as ids only; null until one has been opened. */
export function useLastOpenedBotRef(): ScopedProjectRef | null {
  return useLocalStorage(LAST_BOT_STORAGE_KEY, null, LastBot)[0];
}

/** Remembers the open bot so Bots mode reopens it after a reload or restart. */
export function useRememberOpenBot(ref: ScopedProjectRef | undefined): void {
  const environmentId = ref?.environmentId;
  const projectId = ref?.projectId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes the open bot to localStorage, which outlives the page
  useEffect(() => {
    if (environmentId === undefined || projectId === undefined) return;
    writeLocalStorageValue(LAST_BOT_STORAGE_KEY, { environmentId, projectId }, null, LastBot);
  }, [environmentId, projectId]);
}
