import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronLeftIcon, GripHorizontalIcon } from "lucide-react";
import { useId } from "react";

import { Button } from "~/components/ui/button";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";

import { useBotNeedsYou } from "../attention/useBotNeedsYou";
import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { BOTS_PATH } from "../entry/botsCommand";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { useBotDetailsPanel } from "../screen/useBotDetailsPanel";

/** Floats over the transcript: the bot's pill in the middle toggles the details panel. */
export function BotChatHeader({
  bot,
  reserveNativeControls,
  electron = isElectron,
  actions,
}: {
  bot: Bot;
  reserveNativeControls: boolean;
  electron?: boolean;
  actions?: React.ReactNode;
}): React.ReactElement {
  const gt = useGT();
  const statusId = useId();
  const panel = useBotDetailsPanel();
  const needsYou = useBotNeedsYou(bot).reason !== null;
  const name = bot.manifest.name;
  // Your turn wins: a bot waiting on an approval is still mid-turn.
  const status = needsYou ? (
    <span id={statusId} className={botAccent(bot.manifest).text}>
      {gt`Your turn`}
    </span>
  ) : bot.working ? (
    <span id={statusId}>{gt`Working…`}</span>
  ) : null;

  return (
    <WorkspacePageHeader
      reserveNativeControls={reserveNativeControls}
      // oxlint-disable-next-line shadcn/no-raw-colors -- Match the dark backdrop of BOTS_THEME.chatSurface; the fade below softens the cut.
      className="pointer-events-none absolute inset-x-0 top-0 bg-background after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-linear-to-b after:from-background after:to-transparent dark:bg-zinc-800 dark:after:from-zinc-800"
    >
      <h1 className="sr-only">{name}</h1>
      <div className="flex flex-1 items-center justify-start gap-1">
        <Button
          render={<Link to={BOTS_PATH} />}
          variant="ghost"
          size="icon-sm-pill"
          aria-label={gt`All bots`}
          className="pointer-events-auto shrink-0 md:hidden"
        >
          <ChevronLeftIcon />
        </Button>
        {electron ? (
          <div
            aria-hidden
            data-slot="window-drag-handle"
            className="drag-region pointer-events-auto flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground/60 sm:size-7"
          >
            <GripHorizontalIcon className="pointer-events-none size-4" />
          </div>
        ) : null}
      </div>
      <button
        type="button"
        aria-expanded={panel.open}
        aria-label={gt`${{ name }} details`}
        aria-describedby={status ? statusId : undefined}
        onClick={panel.toggle}
        className={cn(
          BOTS_THEME.pill,
          "pointer-events-auto flex h-11 min-w-0 items-center gap-2.5 py-1 pr-4 pl-2 hover:brightness-97 dark:hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      >
        <BotAvatar bot={bot} size="sm" working={bot.working} />
        <span className="max-w-55 min-w-0 truncate text-(length:--bots-text-body,0.9375rem) font-semibold">
          {name}
        </span>
        {status ? (
          <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
            <span aria-hidden>·</span>
            {status}
          </span>
        ) : null}
      </button>
      <div className="flex flex-1 items-center justify-end">{actions}</div>
    </WorkspacePageHeader>
  );
}
