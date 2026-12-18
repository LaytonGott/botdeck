import { T, Var } from "gt-react";

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { useRetryBotChatLookup } from "../useBots";
import { StartChatButton } from "./StartChatButton";

export function BotChatMissing({ bot }: { bot: Bot }): React.ReactElement {
  return (
    <Empty className="flex-1">
      <EmptyHeader className="w-full min-w-0">
        <EmptyMedia>
          <BotAvatar bot={bot} size="lg" />
        </EmptyMedia>
        <EmptyTitle className="w-full min-w-0">
          <span className="block wrap-anywhere">{bot.manifest.name}</span>
        </EmptyTitle>
        {bot.chatLookup === "resolved" ? (
          <>
            <EmptyDescription>
              <T>No chat yet</T>
            </EmptyDescription>
            <EmptyDescription>
              <span className="wrap-anywhere">
                <T>
                  Start a chat to talk to <Var>{bot.manifest.name}</Var>.
                </T>
              </span>
            </EmptyDescription>
          </>
        ) : (
          <EmptyDescription role="status">
            {bot.chatLookup === "pending" ? (
              <span className="inline-flex items-center gap-2">
                <Spinner size="sm" aria-hidden />
                <T>Looking for this bot's chat…</T>
              </span>
            ) : (
              <T>Could not check for this bot's chat.</T>
            )}
          </EmptyDescription>
        )}
      </EmptyHeader>
      {bot.chatLookup === "resolved" ? (
        <EmptyContent>
          <StartChatButton bot={bot} size="default" />
        </EmptyContent>
      ) : bot.chatLookup === "failed" ? (
        <EmptyContent>
          <RetryChatLookupButton bot={bot} />
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

// Only a failed lookup mounts this, so the other states never reach the registry.
function RetryChatLookupButton({ bot }: { bot: Bot }): React.ReactElement {
  const retryChatLookup = useRetryBotChatLookup();
  return (
    <Button variant="outline" size="sm" onClick={() => retryChatLookup(bot)}>
      <T>Retry</T>
    </Button>
  );
}
