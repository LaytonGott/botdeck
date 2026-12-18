import { useLocation, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon } from "lucide-react";

import { SidebarUtilityItem } from "~/components/sidebar/SidebarChrome";
import { useSidebarMobile } from "~/components/ui/sidebar";

import { useBots } from "../useBots";
import { BOTS_PATH, isBotsPathname } from "./botsCommand";

export function BotsSidebarEntry(): React.ReactElement {
  const navigate = useNavigate();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isCurrent = useLocation({ select: (location) => isBotsPathname(location.pathname) });
  const anyWorking = useBots().bots.some((bot) => bot.working);
  const handleClick = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: BOTS_PATH });
  };

  return (
    <SidebarUtilityItem
      icon={<BotIcon />}
      isCurrent={isCurrent}
      label={gt`Bots`}
      onClick={handleClick}
      statusLabel={anyWorking ? gt`A bot is working` : null}
    />
  );
}
