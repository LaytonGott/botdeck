import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { ChevronLeftIcon } from "lucide-react";

import { Button } from "~/components/ui/button";

import { BOTS_PATH } from "../entry/botsCommand";

/** Below md the roster is hidden while a bot is open; this leads back to it. */
export function BotsBackButton(): React.ReactElement {
  return (
    <Button
      render={<Link to={BOTS_PATH} />}
      variant="ghost"
      size="icon-sm"
      className="shrink-0 md:hidden"
    >
      <ChevronLeftIcon />
      <span className="sr-only">
        <T>All bots</T>
      </span>
    </Button>
  );
}
