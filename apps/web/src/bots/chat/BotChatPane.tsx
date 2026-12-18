import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";

import { useSelectedBotRef } from "../screen/useSelectedBot";
import { useBots, useUnresolvedBotStatus } from "../useBots";
import { BotChatMissing } from "./BotChatMissing";
import { BotChatSurface } from "./BotChatSurface";
import { BotDetailsToggle } from "./BotDetailsToggle";
import { BotsBackButton } from "./BotsBackButton";

/** The selected bot's chat surface, or why it cannot be shown. */
export function BotChatPane(): React.ReactElement {
  const selected = useSelectedBotRef();
  const { bots } = useBots();
  const bot = bots.find(
    ({ ref }) =>
      ref.environmentId === selected?.environmentId && ref.projectId === selected.projectId,
  );

  if (!bot) return <UnresolvedBot />;

  if (bot.chat === null || bot.chatRef === null) {
    return (
      <PaneFrame besidePanel>
        <BotChatMissing bot={bot} />
      </PaneFrame>
    );
  }

  // T3 opens no archived thread; unarchiving brings the chat back here.
  if (bot.chat.archivedAt !== null) {
    return (
      <PaneEmpty
        besidePanel
        title={<T>This chat is archived</T>}
        description={<T>Unarchive it to keep chatting with this bot.</T>}
        action={
          <Button render={<Link to="/settings/archived" />} size="sm">
            <T>Open archived threads</T>
          </Button>
        }
      />
    );
  }

  return <BotChatSurface key={bot.chatRef.threadId} bot={bot} chatRef={bot.chatRef} />;
}

function UnresolvedBot() {
  const status = useUnresolvedBotStatus(useSelectedBotRef());
  if (status === "pending") {
    return (
      <PaneFrame>
        <p className="p-6 text-sm text-muted-foreground" role="status">
          <T>Loading the bot…</T>
        </p>
      </PaneFrame>
    );
  }
  return (
    <PaneEmpty
      title={status === "failed" ? <T>Bot unavailable</T> : <T>Bot not found</T>}
      description={
        status === "failed" ? (
          <T>Some bots could not be read. Check that its environment is connected.</T>
        ) : (
          <T>No bot lives in this project.</T>
        )
      }
      action={
        <Button render={<Link to="/bots" />} size="sm" variant="outline" className="max-md:hidden">
          <T>All bots</T>
        </Button>
      }
    />
  );
}

/** A pane without the chat header still gets the window drag region and the way back. */
function PaneFrame({
  children,
  besidePanel = false,
}: {
  readonly children: ReactNode;
  readonly besidePanel?: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <WorkspacePageHeader electron={isElectron} reserveNativeControls>
        <BotsBackButton />
        {besidePanel ? <BotDetailsToggle /> : null}
      </WorkspacePageHeader>
      {children}
    </div>
  );
}

function PaneEmpty({
  title,
  description,
  action,
  besidePanel = false,
}: {
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly action?: ReactNode;
  readonly besidePanel?: boolean;
}) {
  return (
    <PaneFrame besidePanel={besidePanel}>
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        {action ? <EmptyContent>{action}</EmptyContent> : null}
      </Empty>
    </PaneFrame>
  );
}
