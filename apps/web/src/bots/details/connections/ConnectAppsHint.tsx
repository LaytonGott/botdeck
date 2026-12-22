import { T } from "gt-react";

import { PopoverTitle } from "~/components/ui/popover";

/**
 * How to link an app, for the Connectors card and the roster's Link apps button alike. There
 * is no page for adding one by hand yet, so the steps go through a bot.
 */
export function ConnectAppsHint(): React.ReactElement {
  return (
    <div data-testid="connect-apps-hint" className="flex flex-col gap-2">
      <PopoverTitle>
        <T>Link apps</T>
      </PopoverTitle>
      <ol className="m-0 flex list-decimal flex-col gap-1.5 ps-5 text-sm text-muted-foreground">
        <li>
          <T>Open a chat with any bot.</T>
        </li>
        <li>
          <T>Ask it to link the app, for example: "Link my GitHub."</T>
        </li>
        <li>
          <T>If the app needs a key, paste it into the private card the bot opens.</T>
        </li>
      </ol>
      <p className="text-sm text-muted-foreground">
        <T>The app then shows under Connectors, with a switch for each bot.</T>
      </p>
    </div>
  );
}
