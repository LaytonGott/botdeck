import { T } from "gt-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import type { Bot } from "../botRoster";
import { useStartBotChat } from "./useStartBotChat";

export function StartChatButton({
  bot,
  size = "default",
}: {
  bot: Bot;
  size?: "sm" | "default";
}): React.ReactElement | null {
  const { missingModel, starting, error, start } = useStartBotChat(bot);
  if (bot.chat !== null || bot.chatLookup !== "resolved") return null;

  const button = (
    <Button
      variant="outline"
      size={size === "sm" ? "xs" : "default"}
      disabled={starting}
      aria-disabled={missingModel || undefined}
      aria-description={error ?? undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (!starting && !missingModel) void start();
      }}
    >
      {starting ? (
        <>
          <Spinner aria-hidden />
          <T>Starting…</T>
        </>
      ) : (
        <T>Start chat</T>
      )}
    </Button>
  );
  return (
    <>
      {error && (size === "sm" || missingModel) ? (
        <SharedTooltipTrigger label={error} render={button} />
      ) : (
        button
      )}
      {error && size === "default" ? (
        <p className="max-w-full text-xs wrap-anywhere text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
