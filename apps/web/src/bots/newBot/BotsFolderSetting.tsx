import { T } from "gt-react";
import { useId } from "react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { Input } from "~/components/ui/input";
import { useCommitOnBlur } from "~/hooks/useCommitOnBlur";
import { useOwnerName } from "./ownerName";
import { DEFAULT_BOTS_FOLDER, useBotsFolder } from "./botsFolder";

export function BotsFolderSetting() {
  const id = useId();
  const [owner, setOwner] = useOwnerName();
  const ownerField = useCommitOnBlur(owner ?? "", (name) => setOwner(name.trim()));
  const [folder, setFolder] = useBotsFolder();
  const field = useCommitOnBlur(folder, (draft) => setFolder(draft.trim() || DEFAULT_BOTS_FOLDER));

  return (
    <>
      <SettingsRow
        id="bot-owner-name"
        title={
          <label htmlFor={`${id}-owner`}>
            <T>Your name</T>
          </label>
        }
        description={<T>What new bots call you.</T>}
        devicePreference
        control={
          <Input
            id={`${id}-owner`}
            size="sm"
            className="w-full @min-[32rem]/settings-row:w-52"
            autoComplete="given-name"
            {...ownerField}
          />
        }
      />
      <SettingsRow
        id="bots-folder"
        title={
          <label htmlFor={id}>
            <T>Bots folder</T>
          </label>
        }
        description={
          <span id={`${id}-description`}>
            <T>New bots are created inside this folder.</T>
          </span>
        }
        devicePreference
        control={
          <Input
            id={id}
            aria-describedby={`${id}-description`}
            size="sm"
            className="w-full @min-[32rem]/settings-row:w-52"
            spellCheck={false}
            {...field}
          />
        }
      />
    </>
  );
}
