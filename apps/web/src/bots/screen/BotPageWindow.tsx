import { T } from "gt-react";
import { useRef } from "react";

import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";

import type { Bot } from "../botRoster";
import { BotDetailsPanel } from "../details/BotDetailsPanel";
import { useBotDetailsPanel } from "./useBotDetailsPanel";

/** The bot page: a big centered window over the chat, the whole screen on a phone. */
export function BotPageWindow({ bot }: { readonly bot: Bot }) {
  const { open, setOpen } = useBotDetailsPanel();
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setOpen(false);
      }}
    >
      <DialogPopup
        showCloseButton={false}
        initialFocus={panel}
        className="h-[min(52rem,calc(100dvh-2rem))] max-h-none w-full max-w-180 overflow-hidden max-sm:fixed max-sm:inset-0 max-sm:h-auto"
      >
        <DialogTitle className="sr-only">
          <T>Bot details</T>
        </DialogTitle>
        <BotDetailsPanel ref={panel} bot={bot} onClose={() => setOpen(false)} />
      </DialogPopup>
    </Dialog>
  );
}
