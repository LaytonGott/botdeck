import { useGT } from "gt-react";
import { PanelRightIcon } from "lucide-react";

import { Button } from "~/components/ui/button";

import { useBotDetailsPanel } from "../screen/useBotDetailsPanel";

/** Opens the bot page window where the chat header, and its name, are missing. */
export function BotDetailsToggle(): React.ReactElement {
  const gt = useGT();
  const panel = useBotDetailsPanel();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={gt`Bot details`}
      aria-pressed={panel.open}
      className="ms-auto shrink-0"
      onClick={panel.toggle}
    >
      <PanelRightIcon />
    </Button>
  );
}
