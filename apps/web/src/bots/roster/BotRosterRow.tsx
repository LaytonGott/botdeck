import { T, useGT } from "gt-react";
import { MoreHorizontalIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";

import type { NeedsYouReason } from "../attention/needsYou";
import { useBotNeedsYou } from "../attention/useBotNeedsYou";
import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import type { BotChatPreview } from "../preview/botChatPreview";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { rosterRowModel, type RosterRowModel } from "./rosterRowModel";

export function BotRosterRow(props: {
  bot: Bot;
  selected: boolean;
  preview: BotChatPreview | null | undefined;
  tabIndex: number;
  onSelect: () => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
}): React.ReactElement {
  const { bot } = props;
  const gt = useGT();
  const { reason } = useBotNeedsYou(bot);
  const model = rosterRowModel({ bot, preview: props.preview, reason });
  const accent = botAccent(bot.manifest);
  const rowRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // Null opens at the More actions button. Kept after close so the popup stays put while it animates out.
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const openMenu = (point: { x: number; y: number } | null) => {
    setMenuPoint(point);
    setMenuOpen(true);
  };

  const line = useRowLine(model);
  const name = bot.manifest.name;
  // A waiting row's line already starts with "Your turn", so the label needs no suffix.
  const label = gt`${{ name }}, ${{ line }}`;

  const row = (
    <button
      ref={rowRef}
      type="button"
      data-bot-roster-row=""
      tabIndex={props.tabIndex}
      aria-label={label}
      aria-current={props.selected ? "page" : undefined}
      className={cn(
        BOTS_THEME.rosterRow,
        "hover:bg-muted/60",
        props.selected && BOTS_THEME.rosterRowSelected,
      )}
      onClick={props.onSelect}
      onKeyDown={props.onKeyDown}
    />
  );

  return (
    <li
      className="group/bot-row relative"
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <SharedTooltipTrigger render={row} side="right" label={bot.manifest.title}>
        <BotAvatar bot={bot} size="md" working={bot.working} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className="truncate text-(length:--bots-text-body,0.9375rem) leading-5.5 font-semibold"
            data-bot-roster-name=""
          >
            {name}
          </span>
          <span
            className={cn(
              "truncate text-sm",
              model.kind === "waiting" ? accent.text : "text-muted-foreground",
            )}
            data-bot-roster-line=""
          >
            {line}
          </span>
        </span>
        {/* Keeps the trailing slot so the More actions button never covers the text. */}
        <span className="flex size-6 shrink-0 items-center justify-center">
          {model.needsYou ? (
            <span
              aria-hidden
              data-bot-roster-dot=""
              // Painted with the waiting line's own color so the two match in both themes.
              className={cn(
                "size-2 rounded-full bg-current group-focus-within/bot-row:invisible group-hover/bot-row:invisible",
                accent.text,
              )}
            />
          ) : null}
        </span>
      </SharedTooltipTrigger>
      <span
        className={cn(
          "absolute inset-y-0 right-3 flex items-center opacity-0 group-focus-within/bot-row:opacity-100 group-hover/bot-row:opacity-100",
          menuOpen && "opacity-100",
        )}
      >
        <Button
          ref={moreRef}
          variant="ghost"
          size="icon-xs"
          tabIndex={props.tabIndex}
          aria-label={gt`More actions for ${{ name }}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => openMenu(null)}
        >
          <MoreHorizontalIcon />
        </Button>
      </span>
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup
          anchor={
            menuPoint === null
              ? moreRef
              : { getBoundingClientRect: () => DOMRect.fromRect(menuPoint) }
          }
          align="start"
          finalFocus={menuPoint === null ? moreRef : rowRef}
        >
          <MenuItem
            onClick={() => {
              props.onSelect();
              useBotsScreenStore.getState().openEditBot(bot.ref);
            }}
          >
            <T>Edit</T>
          </MenuItem>
          <MenuItem onClick={() => useBotsScreenStore.getState().openMemory(bot.ref)}>
            <T>Open memory</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}

function useRowLine(model: RosterRowModel): string {
  const gt = useGT();
  const text = model.text;
  switch (model.kind) {
    case "waiting":
      return text === null ? waitingFallback(gt, model.reason) : gt`Your turn: ${{ text }}`;
    case "working":
      return gt`Working…`;
    case "preview":
      return model.fromUser && text !== null ? gt`You: ${{ text }}` : (text ?? "");
    case "no-chat":
      return gt`No chat yet`;
    case "role":
    case "looking":
      return text ?? "";
  }
}

function waitingFallback(gt: ReturnType<typeof useGT>, reason: NeedsYouReason | null): string {
  switch (reason) {
    case "approval":
      return gt`Your turn: approve a request`;
    case "mention":
      return gt`Your turn: read your mention`;
    default:
      return gt`Your turn: answer a question`;
  }
}
