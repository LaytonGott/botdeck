import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts";
import { T, Var } from "gt-react";

import { Skeleton } from "~/components/ui/skeleton";

import { searchBots, type Bot } from "../botRoster";
import { useBotChatPreviews } from "../preview/useBotChatPreviews";
import { BotRosterRow } from "./BotRosterRow";

const SKELETON_ROWS = ["a", "b", "c"];

export function BotRoster({
  bots,
  query,
  isPending,
  hasFailedReads,
  selected,
  onSelect,
}: {
  bots: ReadonlyArray<Bot>;
  query: string;
  isPending: boolean;
  hasFailedReads: boolean;
  selected: ScopedProjectRef | null;
  onSelect: (ref: ScopedProjectRef) => void;
}): React.ReactElement {
  const previews = useBotChatPreviews(bots);
  const shown = searchBots(bots, query);
  const isSelected = (bot: Bot) =>
    selected?.environmentId === bot.ref.environmentId && selected.projectId === bot.ref.projectId;
  const focusIndex = Math.max(0, shown.findIndex(isSelected));

  const moveFocus = (event: React.KeyboardEvent) => {
    const rows = [
      ...(event.currentTarget
        .closest("ul")
        ?.querySelectorAll<HTMLElement>("[data-bot-roster-row]") ?? []),
    ];
    const index = rows.indexOf(event.currentTarget as HTMLElement);
    const target =
      event.key === "ArrowDown"
        ? rows[index + 1]
        : event.key === "ArrowUp"
          ? rows[index - 1]
          : event.key === "Home"
            ? rows[0]
            : event.key === "End"
              ? rows.at(-1)
              : undefined;
    if (target === undefined) return;
    event.preventDefault();
    target.focus();
  };

  return (
    <div className="flex min-w-0 flex-col">
      {isPending && bots.length === 0 ? (
        <ul aria-hidden className="flex flex-col gap-0.5" data-bot-roster-skeleton="">
          {SKELETON_ROWS.map((key) => (
            <li key={key} className="flex items-center gap-3 px-3 py-2.5">
              <Skeleton shape="pill" className="size-11 shrink-0" />
              <span className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-3 w-4/5" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ul role="list" className="flex flex-col gap-0.5">
          {shown.map((bot, index) => (
            <BotRosterRow
              key={`${bot.ref.environmentId}:${bot.ref.projectId}`}
              bot={bot}
              selected={isSelected(bot)}
              preview={bot.chatRef === null ? null : previews.get(scopedThreadKey(bot.chatRef))}
              tabIndex={index === focusIndex ? 0 : -1}
              onSelect={() => onSelect(bot.ref)}
              onKeyDown={moveFocus}
            />
          ))}
        </ul>
      )}
      {bots.length > 0 && shown.length === 0 ? (
        <p role="status" className="px-3 py-2 text-sm text-muted-foreground wrap-anywhere">
          <T>
            No bots match "<Var>{query.trim()}</Var>"
          </T>
        </p>
      ) : null}
      {hasFailedReads ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          <T>Some projects could not be checked for bots.</T>
        </p>
      ) : null}
    </div>
  );
}
