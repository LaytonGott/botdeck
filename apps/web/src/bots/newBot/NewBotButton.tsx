import { T, useGT } from "gt-react";
import { BotIcon, LayoutGridIcon, PlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";

import { CreateRoomDialog } from "../rooms/CreateRoomDialog";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { useOpenRoom } from "../screen/useSelectedBot";
import { useBots } from "../useBots";

/** The roster's +: New bot, a bot from a template, or New room once there are two bots to put in one. */
export function NewBotButton(): React.ReactElement | null {
  const gt = useGT();
  const openNewBot = useBotsScreenStore((state) => state.openNewBot);
  const openTemplateGallery = useBotsScreenStore((state) => state.openTemplateGallery);
  const openRoom = useOpenRoom();
  const canCreateRoom = useBots().bots.length >= 2;
  const [roomDialogOpen, setRoomDialogOpen] = useState(false);

  return (
    <>
      <Menu>
        <MenuTrigger render={<Button variant="outline" size="icon-sm-pill" aria-label={gt`New`} />}>
          <PlusIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => openNewBot()}>
            <BotIcon />
            <T>New bot</T>
          </MenuItem>
          <MenuItem onClick={() => openTemplateGallery()}>
            <LayoutGridIcon />
            <T>From template</T>
          </MenuItem>
          <MenuItem
            disabled={!canCreateRoom}
            className="items-start"
            onClick={() => setRoomDialogOpen(true)}
          >
            <UsersIcon className="mt-0.5" />
            <span className="flex min-w-0 flex-col">
              <T>New room</T>
              {canCreateRoom ? null : (
                <span className="text-xs text-muted-foreground">
                  {gt`You need at least two bots`}
                </span>
              )}
            </span>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <CreateRoomDialog
        open={roomDialogOpen}
        onClose={() => setRoomDialogOpen(false)}
        onCreated={openRoom}
      />
    </>
  );
}
