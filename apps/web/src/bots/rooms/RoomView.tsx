import { T, useGT } from "gt-react";
import { ChevronLeftIcon, GripHorizontalIcon } from "lucide-react";
import { useEffect, useEffectEvent } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";

import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { useOpenBot, useOpenRoom } from "../screen/useSelectedBot";
import { useBots } from "../useBots";
import { LeftMemberAvatar, RoomMessageList, roomMemberBot } from "./RoomMessageList";
import { RoomComposer } from "./RoomComposer";
import type { StoredRoom } from "./roomTypes";
import { ROOM_EXTRA_CHIP } from "./RoomsSection";
import { useRoomRunner } from "./useRoomRunner";
import { useRooms } from "./useRooms";

/** A room: its members in the header, the shared transcript, and the composer. */
export function RoomView({ roomId }: { roomId: string }): React.ReactElement {
  const { rooms, isPending, refresh } = useRooms();
  const { bots } = useBots();
  const runner = useRoomRunner(roomId);
  const stored = rooms.find((room) => room.key === roomId);

  const refreshRoom = useEffectEvent((key: string) => refresh(key));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Re-reads the host's rooms.json when a room opens, so messages other windows wrote show.
  useEffect(() => refreshRoom(roomId), [roomId]);

  if (!stored) {
    return (
      <div className={BOTS_THEME.chatSurface}>
        <RoomHeader stored={null} bots={bots} />
        <div className="flex min-h-0 flex-1 flex-col pt-(--workspace-topbar-height)">
          {isPending ? (
            <p className="p-6 text-sm text-muted-foreground" role="status">
              <T>Loading the room…</T>
            </p>
          ) : (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyTitle>
                  <T>This room no longer exists</T>
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>
    );
  }

  const availableMembers = stored.room.members.flatMap((member) => {
    const bot = roomMemberBot(stored, bots, member.handle);
    return bot ? [{ ...member, bot }] : [];
  });

  return (
    <div className={BOTS_THEME.chatSurface}>
      <RoomHeader stored={stored} bots={bots} />
      <RoomMessageList
        stored={stored}
        bots={bots}
        speaking={runner.speaking}
        notices={runner.notices}
      />
      <RoomComposer
        // A draft belongs to its room; BotsShell keeps this view mounted across rooms.
        key={stored.key}
        members={availableMembers}
        running={runner.running}
        error={runner.lastError}
        onSend={runner.send}
        onStop={runner.stop}
      />
    </div>
  );
}

/** Floats over the transcript: the back button below md and the room's pill in the middle. */
function RoomHeader({ stored, bots }: { stored: StoredRoom | null; bots: ReadonlyArray<Bot> }) {
  const gt = useGT();
  const openRoom = useOpenRoom();
  return (
    <WorkspacePageHeader
      reserveNativeControls
      className="pointer-events-none absolute inset-x-0 top-0 z-10 border-b border-border bg-inherit"
    >
      <div className="flex flex-1 items-center justify-start gap-1">
        <Button
          variant="ghost"
          size="icon-sm-pill"
          aria-label={gt`Back to bots`}
          className="pointer-events-auto shrink-0 md:hidden"
          onClick={() => openRoom(null)}
        >
          <ChevronLeftIcon />
        </Button>
        {isElectron ? (
          <div
            aria-hidden
            data-slot="window-drag-handle"
            className="drag-region pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground/60 sm:size-7"
          >
            <GripHorizontalIcon className="pointer-events-none size-4" />
          </div>
        ) : null}
      </div>
      {stored ? (
        <div
          data-room-header-pill=""
          className={cn(
            BOTS_THEME.pill,
            "pointer-events-auto flex h-11 min-w-0 items-center gap-2.5 py-1 pr-4 pl-2",
          )}
        >
          <RoomMembers stored={stored} bots={bots} />
          <h1 className="max-w-55 min-w-12 truncate text-sm font-medium">{stored.room.name}</h1>
          {stored.room.needsYou ? (
            <Badge variant="warning" className="shrink-0">
              <T>Your turn</T>
            </Badge>
          ) : null}
        </div>
      ) : null}
      <div className="flex-1" />
    </WorkspacePageHeader>
  );
}

const MAX_HEADER_FACES = 4;

function RoomMembers({ stored, bots }: { stored: StoredRoom; bots: ReadonlyArray<Bot> }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const openBot = useOpenBot();
  const { members } = stored.room;
  // Four whole faces at most, then a +N chip for the rest, as the roster row does.
  const shown = members.slice(0, MAX_HEADER_FACES);
  const hidden = members.slice(shown.length).map((member) => ({
    handle: member.handle,
    bot: roomMemberBot(stored, bots, member.handle),
  }));
  const hiddenNames = new Intl.ListFormat(locale, { type: "conjunction" }).format(
    hidden.map(({ handle, bot }) => bot?.manifest.name ?? gt`@${{ handle }} left`),
  );
  return (
    <ul aria-label={gt`Members`} className="flex shrink-0 items-center gap-0.5">
      {shown.map((member) => {
        const bot = roomMemberBot(stored, bots, member.handle);
        return (
          <li key={member.handle} className="flex shrink-0">
            {bot ? (
              <SharedTooltipTrigger
                label={bot.manifest.name}
                render={
                  <button
                    type="button"
                    aria-label={bot.manifest.name}
                    onClick={() => openBot(bot.ref)}
                    className="flex rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
              >
                <BotAvatar bot={bot} size="xs" />
              </SharedTooltipTrigger>
            ) : (
              <SharedTooltipTrigger
                label={gt`@${{ handle: member.handle }} left`}
                render={
                  <span
                    // A focus stop, so keyboard users can read who left.
                    tabIndex={0}
                    aria-label={gt`@${{ handle: member.handle }} left`}
                    data-room-left-member={member.handle}
                    className="flex rounded-full opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
              >
                <LeftMemberAvatar size="xs" />
              </SharedTooltipTrigger>
            )}
          </li>
        );
      })}
      {hidden.length > 0 ? (
        <li className="ms-0.5 flex shrink-0">
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`${{ count: hidden.length }} more: ${{ names: hiddenNames }}`}
                  data-room-extra=""
                  className={cn(
                    ROOM_EXTRA_CHIP,
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  )}
                />
              }
            >
              +{hidden.length}
            </MenuTrigger>
            <MenuPopup align="start">
              {hidden.map(({ handle, bot }) =>
                bot ? (
                  <MenuItem key={handle} onClick={() => openBot(bot.ref)}>
                    <span aria-hidden className="flex">
                      <BotAvatar bot={bot} size="xs" />
                    </span>
                    {bot.manifest.name}
                  </MenuItem>
                ) : (
                  <MenuItem key={handle} disabled>
                    <LeftMemberAvatar size="xs" />
                    {gt`@${{ handle }} left`}
                  </MenuItem>
                ),
              )}
            </MenuPopup>
          </Menu>
        </li>
      ) : null}
    </ul>
  );
}
