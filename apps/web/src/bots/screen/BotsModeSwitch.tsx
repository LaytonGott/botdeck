import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { useNavigateToMainApp } from "~/components/sidebar/mainAppLocation";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";

import { BOTS_PATH, isBotsPathname } from "../entry/botsCommand";

/** Bots / Code: Code returns to the last T3 page, Bots to the roster. */
export function BotsModeSwitch({
  onBackdrop = false,
}: {
  /** Over the sidebar's stage artwork: sits on a solid chip so the labels stay legible. */
  onBackdrop?: boolean;
}): React.ReactElement {
  const gt = useGT();
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const mode = useLocation({
    select: (location) => (isBotsPathname(location.pathname) ? "bots" : "code"),
  });
  const group = (
    <ToggleGroup aria-label={gt`Mode`} value={[mode]} className="shrink-0">
      <Toggle value="bots" onClick={() => void navigate({ to: BOTS_PATH })}>
        <T>Bots</T>
      </Toggle>
      <Toggle value="code" onClick={() => void navigateToMainApp()}>
        <T>Code</T>
      </Toggle>
    </ToggleGroup>
  );
  if (!onBackdrop) return group;
  return <div className="shrink-0 rounded-lg bg-background shadow-xs/10">{group}</div>;
}
