import { Navigate, Outlet } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { SidebarInset } from "~/components/ui/sidebar";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";

import type { Bot } from "../botRoster";
import { BotsEmptyState } from "../empty/BotsEmptyState";
import { useFirstRunMainBot } from "../empty/useMainBot";
import { BotMemoryDialog } from "../newBot/BotMemoryDialog";
import { NewBotDialog } from "../newBot/NewBotDialog";
import { RoomView } from "../rooms/RoomView";
import { RosterColumn } from "../roster/RosterColumn";
import { TemplateGallery } from "../templates/TemplateGallery";
import { TemplateReviewDialog } from "../templates/TemplateReviewDialog";
import { useBots } from "../useBots";
import { BOTS_THEME } from "./botsTheme";
import { BotPageWindow } from "./BotPageWindow";
import {
  useLastOpenedBotRef,
  useOpenBot,
  useOpenRoom,
  useRememberOpenBot,
  useSelectedBotRef,
  useSelectedRoomId,
} from "./useSelectedBot";

/** Bots mode: roster, chat and details side by side, filling the window without T3's sidebar. */
export function BotsShell(): React.ReactElement {
  const gt = useGT();
  const { bots, isPending, hasFailedReads } = useBots();
  const selected = useSelectedBotRef();
  const selectedRoomId = useSelectedRoomId();
  const openBot = useOpenBot();
  const openRoom = useOpenRoom();
  const landing = selected === null && selectedRoomId === null;
  const onMainCreated = useStableCallback((ref: Bot["ref"]) => {
    if (landing) openBot(ref);
  });
  const mainBot = useFirstRunMainBot({
    bots,
    isPending,
    hasFailedReads,
    onCreated: onMainCreated,
  });
  const bot = bots.find(
    ({ ref }) =>
      ref.environmentId === selected?.environmentId && ref.projectId === selected.projectId,
  );
  const lastBot = useLastOpenedBotRef();
  useRememberOpenBot(bot?.ref);
  const wide = useMediaQuery("md");
  // From md a bot is always open: the one open last in this browser, else the most recent.
  const fallback =
    wide && landing && !isPending
      ? (bots.find(
          ({ ref }) =>
            ref.environmentId === lastBot?.environmentId && ref.projectId === lastBot.projectId,
        ) ?? bots[0])
      : undefined;
  // Below md there is room for one pane: the roster until a bot or room is open.
  const paneOpen = !landing;

  return (
    <SidebarInset
      {...workspaceAreaProps("bots", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div
        className={cn(
          // No sidebar toggle sits at the window edge here. Below md each pane starts there, so a
          // header keeps only the traffic-light inset; from md the roster is the leftmost column.
          "[--workspace-titlebar-content-left:max(var(--workspace-gutter-start),var(--workspace-controls-left))] md:[--workspace-titlebar-content-left:var(--workspace-gutter-start)]",
          BOTS_THEME.shell,
        )}
      >
        <aside
          aria-label={gt`Bots`}
          className={cn(BOTS_THEME.rosterColumn, paneOpen ? "max-md:hidden" : null)}
        >
          <RosterColumn
            bots={bots}
            isPending={isPending}
            hasFailedReads={hasFailedReads}
            selected={selected}
            onSelect={openBot}
            selectedRoomId={selectedRoomId}
            onSelectRoom={openRoom}
            mainBot={mainBot}
          />
        </aside>
        {/* SidebarInset is already the page main landmark, so the center column is a region. */}
        <section
          aria-label={gt`Chat`}
          className={cn("flex min-h-0 min-w-0 flex-1 flex-col", paneOpen ? null : "max-md:hidden")}
        >
          {selectedRoomId !== null ? (
            <RoomView roomId={selectedRoomId} />
          ) : selected ? (
            <Outlet />
          ) : fallback ? (
            <Navigate
              to="/bots/$environmentId/$projectId"
              params={fallback.ref}
              search={{}}
              replace
            />
          ) : bots.length === 0 && !isPending && mainBot.status !== "creating" ? (
            <BotsEmptyState />
          ) : null}
        </section>
        {bot && selectedRoomId === null ? <BotPageWindow bot={bot} /> : null}
      </div>
      <NewBotDialog />
      <BotMemoryDialog />
      <TemplateGallery />
      <TemplateReviewDialog />
    </SidebarInset>
  );
}
