import { createFileRoute } from "@tanstack/react-router";

import { AppearanceSettingsPanel } from "../components/settings/AppearanceSettingsPanel";

function SettingsAppearanceRoute() {
  return <AppearanceSettingsPanel bots />;
}

export const Route = createFileRoute("/_chat/settings/appearance")({
  component: SettingsAppearanceRoute,
});
