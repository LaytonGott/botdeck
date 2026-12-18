import { T, useGT } from "gt-react";
import { MoreHorizontalIcon, PlusIcon } from "lucide-react";
import { Schema } from "effect";
import { useLayoutEffect, useRef, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel } from "~/components/ui/collapsible";
import { CollapsibleSectionHeader } from "~/components/ui/collapsible-section-header";
import { Menu, MenuItem, MenuPopup } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import { requestConfirmDialog } from "~/confirmDialog";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { readLocalApi } from "~/localApi";
import { cn } from "~/lib/utils";

import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { previewLine } from "../preview/botChatPreview";
import { BOTS_THEME } from "../screen/botsTheme";
import { useBots } from "../useBots";
import { CreateRoomDialog } from "./CreateRoomDialog";
import { LeftMemberAvatar } from "./RoomMessageList";
import type { StoredRoom } from "./roomTypes";
import { useRunningRoomKeys } from "./useRoomRunner";
import { useRooms } from "./useRooms";

const COLLAPSED_KEY = "botdeck:rooms-section-collapsed";
const MAX_STACKED_AVATARS = 2;
/**
 * Two 28 px faces on a diagonal in the 44 px box of a roster avatar, so room names start where bot
 * names do; the +N chip takes the free top-right corner. The back face cuts a 2 px gap around the
 * front one instead of a ring, so the gap shows the row's own surface (roster, hover or selected).
 */
const AVATAR_STACK = "relative row-span-2 me-3 size-11 shrink-0";
const STACK_BACK =
  "absolute top-0 left-0 flex [mask-image:radial-gradient(circle_at_30px_30px,transparent_15.5px,black_16px)]";
const STACK_FRONT = "absolute right-0 bottom-0 flex";
/** The +N count of members past the faces shown, here and in the room header. */
export const ROOM_EXTRA_CHIP =
  "inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground/10 px-0.5 text-2xs leading-none font-medium text-muted-foreground dark:bg-foreground/12";

export function RoomsSection(props: {
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
}): React.ReactElement | null {
  const gt = useGT();
  const { bots } = useBots();
  const { rooms, deleteRoom } = useRooms();
  const running = useRunningRoomKeys();
  const [collapsed, setCollapsed] = useLocalStorage(COLLAPSED_KEY, false, Schema.Boolean);
  const [dialogOpen, setDialogOpen] = useState(false);
  const selectedRoomIdRef = useRef(props.selectedRoomId);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a delete that finishes after the user opened another room must read that newer selection
  useLayoutEffect(() => {
    selectedRoomIdRef.current = props.selectedRoomId;
  });

  const canCreate = bots.length >= 2;
  // Until the first room, the roster is bots only; New room lives in the roster's + menu.
  if (rooms.length === 0) return null;

  const remove = async (stored: StoredRoom) => {
    const message = gt`Delete ${{ name: stored.room.name }}? The bots keep their own room threads.`;
    const confirmed = await (requestConfirmDialog(message, { variant: "destructive" }) ??
      readLocalApi()?.dialogs.confirm(message, { variant: "destructive" }));
    if (!confirmed) return;
    try {
      await deleteRoom(stored.key);
      if (selectedRoomIdRef.current === stored.key) props.onSelectRoom(null);
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`Could not delete the room`,
        ...(cause instanceof Error ? { description: cause.message } : {}),
      });
    }
  };

  return (
    <section aria-label={gt`Rooms`} className="mt-3 flex min-w-0 flex-col">
      <Collapsible open={!collapsed} onOpenChange={(open) => setCollapsed(!open)}>
        <div className="flex min-w-0 items-center gap-1 ps-1 pe-1.5">
          <div className="min-w-0 flex-1">
            <CollapsibleSectionHeader
              expanded={!collapsed}
              aria-controls="bots-rooms-list"
              onClick={() => setCollapsed(!collapsed)}
            >
              <T>Rooms</T>
            </CollapsibleSectionHeader>
          </div>
          <SharedTooltipTrigger
            side="right"
            label={canCreate ? gt`New room` : gt`You need at least two bots`}
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={gt`New room`}
                aria-disabled={!canCreate || undefined}
                onClick={() => {
                  if (canCreate) setDialogOpen(true);
                }}
              >
                <PlusIcon />
              </Button>
            }
          />
        </div>
        <CollapsiblePanel id="bots-rooms-list">
          <ul role="list" className="flex flex-col gap-0.5">
            {rooms.map((stored) => (
              <RoomRow
                key={stored.key}
                stored={stored}
                bots={bots}
                selected={props.selectedRoomId === stored.key}
                running={running.has(stored.key)}
                onSelect={() => props.onSelectRoom(stored.key)}
                onDelete={() => void remove(stored)}
              />
            ))}
          </ul>
        </CollapsiblePanel>
      </Collapsible>
      <CreateRoomDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onCreated={(key) => props.onSelectRoom(key)}
      />
    </section>
  );
}

function RoomRow(props: {
  stored: StoredRoom;
  bots: ReadonlyArray<Bot>;
  selected: boolean;
  running: boolean;
  onSelect: () => void;
  onDelete: () => void;
}): React.ReactElement {
  const gt = useGT();
  const { room, host } = props.stored;
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const stacked = room.members.slice(0, MAX_STACKED_AVATARS).map((member) => ({
    handle: member.handle,
    bot: props.bots.find(
      (candidate) =>
        candidate.ref.environmentId === host.environmentId &&
        candidate.manifest.handle === member.handle,
    ),
  }));
  const extra = room.members.length - stacked.length;

  const last = room.messages.at(-1);
  const author =
    last === undefined
      ? null
      : last.author === "user"
        ? gt`You`
        : (room.members.find((member) => member.handle === last.author)?.name ?? last.author);
  const line =
    last === undefined
      ? gt`${{ count: room.members.length }} bots`
      : `${author}: ${previewLine(last.text)}`;

  return (
    <li className="group/room-row relative">
      <button
        type="button"
        data-room-row=""
        aria-current={props.selected ? "page" : undefined}
        // Room for the More actions button only while it shows, so it never covers the text or the running dot.
        className={cn(
          BOTS_THEME.rosterRow,
          "grid grid-cols-[auto_minmax(0,1fr)_auto] content-center gap-0 hover:bg-muted/60",
          "group-focus-within/room-row:pe-10 group-hover/room-row:pe-10",
          menuOpen && "pe-10",
          props.selected && BOTS_THEME.rosterRowSelected,
        )}
        onClick={props.onSelect}
      >
        <span aria-hidden data-room-avatars="" className={AVATAR_STACK}>
          {stacked.map(({ handle, bot }, index) => (
            <span key={handle} className={index === 0 ? STACK_BACK : STACK_FRONT}>
              {bot ? <BotAvatar bot={bot} size="sm" /> : <LeftMemberAvatar size="sm" />}
            </span>
          ))}
          {extra > 0 ? (
            <span data-room-extra="" className={cn(ROOM_EXTRA_CHIP, "absolute top-0 right-0")}>
              +{extra}
            </span>
          ) : null}
        </span>
        <span
          data-room-name=""
          className={cn(
            "col-start-2 row-start-1 min-w-0 truncate text-(length:--bots-text-body,0.9375rem) leading-5.5 font-semibold",
            !room.needsYou && !props.running && "col-span-2",
          )}
        >
          {room.name}
        </span>
        <span
          data-room-line=""
          className={cn(
            "col-start-2 row-start-2 min-w-0 truncate text-sm text-muted-foreground",
            (room.needsYou || !props.running) && "col-span-2",
          )}
        >
          {line}
        </span>
        {room.needsYou ? (
          <Badge
            variant="warning"
            size="sm"
            className="col-start-3 row-start-1 ms-2 self-center justify-self-end"
          >
            <T>Your turn</T>
          </Badge>
        ) : props.running ? (
          <span className="col-start-3 row-span-2 row-start-1 ms-2 flex size-6 shrink-0 items-center justify-center">
            <span
              role="img"
              aria-label={gt`Bots are talking`}
              data-room-running=""
              className="size-2 rounded-full bg-info motion-safe:animate-status-pulse"
            />
          </span>
        ) : null}
      </button>
      <span
        className={cn(
          "absolute inset-y-0 right-3 flex items-center opacity-0 group-focus-within/room-row:opacity-100 group-hover/room-row:opacity-100",
          menuOpen && "opacity-100",
        )}
      >
        <Button
          ref={moreRef}
          variant="ghost"
          size="icon-xs"
          aria-label={gt`More actions for ${{ name: room.name }}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <MoreHorizontalIcon />
        </Button>
      </span>
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup anchor={moreRef} align="start" finalFocus={moreRef}>
          <MenuItem variant="destructive" onClick={props.onDelete}>
            <T>Delete room</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}
