import { createFileRoute } from "@tanstack/react-router";

import { validateRoomKeyParam } from "../bots/rooms/roomKey";
import { BotsShell } from "../bots/screen/BotsShell";

export const Route = createFileRoute("/_chat/bots")({
  validateSearch: (raw: Record<string, unknown>): { room?: string | undefined } => ({
    room: validateRoomKeyParam(raw.room),
  }),
  component: BotsShell,
});
