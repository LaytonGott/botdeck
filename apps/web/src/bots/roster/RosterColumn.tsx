import type { ScopedProjectRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { LayoutGridIcon, SearchIcon } from "lucide-react";
import { useRef, useState } from "react";

import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";

import type { Bot } from "../botRoster";
import type { MainBotState } from "../empty/useMainBot";
import { NewBotButton } from "../newBot/NewBotButton";
import { RoomsSection } from "../rooms/RoomsSection";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotRoster } from "./BotRoster";
import { ConnectAppsBar } from "./ConnectAppsButton";
import { RosterSearch } from "./RosterSearch";

export interface RosterColumnProps {
  readonly bots: ReadonlyArray<Bot>;
  readonly isPending: boolean;
  readonly hasFailedReads: boolean;
  readonly selected: ScopedProjectRef | null;
  readonly onSelect: (ref: ScopedProjectRef) => void;
  readonly selectedRoomId: string | null;
  readonly onSelectRoom: (roomId: string | null) => void;
  readonly mainBot?: MainBotState;
}

/** Fixed header (search, new bot), a list that scrolls on its own, fixed footer. */
export function RosterColumn(props: RosterColumnProps): React.ReactElement {
  const gt = useGT();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
  };

  return (
    <>
      <WorkspacePageHeader
        electron={isElectron}
        reserveNativeControls={false}
        className={cn(
          // The leftmost header: every sidebar state keeps the plain gutter, or the traffic-light
          // inset on macOS desktop.
          "[--workspace-titlebar-content-left:max(var(--workspace-gutter-start),var(--workspace-controls-left))] pl-(--workspace-titlebar-content-left)",
          BOTS_THEME.rosterHeader,
        )}
      >
        <div className="ms-auto flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
          <Button
            ref={searchToggleRef}
            variant="ghost"
            size="icon-sm-pill"
            aria-label={gt`Search bots`}
            aria-expanded={searchOpen}
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
          >
            <SearchIcon />
          </Button>
          <NewBotButton />
        </div>
      </WorkspacePageHeader>
      {searchOpen ? (
        <RosterSearch
          value={query}
          onChange={setQuery}
          onClose={() => {
            closeSearch();
            searchToggleRef.current?.focus();
          }}
        />
      ) : null}
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {props.bots.length === 0 ? (
          <div className="px-3 py-2 text-sm text-muted-foreground" role="status">
            {props.isPending ? (
              <p>
                <T>Loading bots…</T>
              </p>
            ) : props.mainBot?.status === "creating" ? (
              <p>
                <T>Setting up Main…</T>
              </p>
            ) : (
              <>
                <p>
                  <T>No bots yet.</T>
                </p>
                <p>
                  <T>Use + to create one.</T>
                </p>
              </>
            )}
          </div>
        ) : null}
        {props.mainBot?.status === "failed" ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-destructive-foreground"
          >
            <span className="min-w-0 truncate">
              <T>Could not create Main.</T>
            </span>
            <Button variant="outline" size="xs" onClick={props.mainBot.retry}>
              <T>Try again</T>
            </Button>
          </div>
        ) : null}
        <BotRoster
          bots={props.bots}
          query={query}
          isPending={props.isPending || props.mainBot?.status === "creating"}
          hasFailedReads={props.hasFailedReads}
          selected={props.selected}
          onSelect={props.onSelect}
        />
        <RoomsSection selectedRoomId={props.selectedRoomId} onSelectRoom={props.onSelectRoom} />
        <button
          type="button"
          className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
          onClick={() => useBotsScreenStore.getState().openTemplateGallery()}
        >
          <LayoutGridIcon aria-hidden className="size-4 shrink-0" />
          <T>Bot templates</T>
        </button>
      </nav>
      <ConnectAppsBar />
    </>
  );
}
