import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { BlocksIcon, Settings2Icon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";

import { ConnectAppsHint } from "../details/connections/ConnectAppsHint";

/** The roster footer: settings, and how to connect outside apps, as the Connectors card shows. */
export function ConnectAppsBar(): React.ReactElement {
  const gt = useGT();
  const navigate = useNavigate();
  return (
    <div className="flex shrink-0 items-center gap-2 px-3 pt-2 pb-3">
      <Button
        variant="outline"
        size="icon-sm-pill"
        aria-label={gt`Settings`}
        onClick={() => void navigate({ to: "/settings" })}
      >
        <Settings2Icon />
      </Button>
      <Popover>
        <PopoverTrigger
          render={<Button variant="outline" size="sm-pill" className="min-w-0 flex-1" />}
        >
          <BlocksIcon />
          <span className="truncate">
            <T>Link apps</T>
          </span>
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="sm">
          <ConnectAppsHint />
        </PopoverPopup>
      </Popover>
    </div>
  );
}
