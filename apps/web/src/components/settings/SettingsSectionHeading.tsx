import { useMessages } from "gt-react";

import { SETTINGS_SECTION_LABELS, type SettingsPath } from "./settingsSearch";

export function SettingsSectionHeading({ section }: { section: SettingsPath }) {
  const m = useMessages();
  return (
    <h2 className="mx-auto w-full max-w-4xl px-6 pt-7 text-2xl font-semibold">
      {m(SETTINGS_SECTION_LABELS[section])}
    </h2>
  );
}
