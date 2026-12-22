import { part, plural, T, useGT } from "gt-react";

import type { Bot } from "../../botRoster";
import { BotDetailRow } from "../BotEditRows";
import { BotSection } from "../BotSection";
import type { BotEnvironment, EnvironmentGroupId, EnvironmentPage } from "./botEnvironment";
import {
  EnvironmentFileRow,
  EnvironmentFolderPage,
  EnvironmentGroupPage,
  groupTitle,
} from "./EnvironmentList";
import { EnvironmentFilePage, NewSkillPage } from "./EnvironmentTextEditor";
import { AddGitHubSkillPage } from "../skills/AddGitHubSkillPage";

const GROUPS: readonly EnvironmentGroupId[] = ["skills", "rules", "tools"];

/**
 * What the bot works with beyond its instructions: skills and modes, rules and data, tools and
 * scripts. Skill and mode files always shows, since skills are added from its page; the other rows are
 * left out while empty.
 */
export function EnvironmentCard({
  environment,
  githubSkillCount,
  onOpen,
}: {
  environment: BotEnvironment | null;
  /** Skills added from GitHub, or null while `.bot/skills.json` is read. */
  githubSkillCount: number | null;
  onOpen: (page: EnvironmentPage) => void;
}): React.ReactElement | null {
  const gt = useGT();
  const rows = GROUPS.map((group) => ({ group, count: environment?.[group].length ?? 0 })).filter(
    (row) => row.count > 0 || row.group === "skills",
  );
  const rowValue = (group: EnvironmentGroupId, count: number) => {
    const files =
      count > 0
        ? gt`${plural({ count }, { one: part`${{ count }} file`, other: part`${{ count }} files` })}`
        : null;
    if (group !== "skills") return files;
    if (environment === null || githubSkillCount === null) return null;
    const fromGitHub = githubSkillCount > 0 ? gt`${{ count: githubSkillCount }} from GitHub` : null;
    if (files && fromGitHub) return `${files} · ${fromGitHub}`;
    return files ?? fromGitHub ?? gt`None yet`;
  };
  return (
    <BotSection
      label={<T context="the files in a bot's folder">Files</T>}
      testId="bot-environment-card"
      className="px-4 py-1"
    >
      {rows.map(({ group, count }) => (
        <BotDetailRow
          key={group}
          testId={`bot-env-row-${group}`}
          label={groupTitle(gt, group)}
          value={rowValue(group, count)}
          onOpen={() => onOpen({ kind: "group", group })}
        />
      ))}
    </BotSection>
  );
}

/** Read-only viewers under Developer: the run folders, config files and agent instruction files. */
export function EnvironmentDeveloperRows({
  environment,
  onOpen,
}: {
  environment: BotEnvironment | null;
  onOpen: (page: EnvironmentPage) => void;
}): React.ReactElement | null {
  if (!environment) return null;
  const { developerFolders, developerFiles } = environment;
  if (developerFolders.length === 0 && developerFiles.length === 0) return null;
  return (
    <>
      {developerFolders.map((path) => (
        <EnvironmentFileRow
          key={path}
          name={`${path}/`}
          folder
          testId={`bot-env-dev-${path}`}
          onOpen={() => onOpen({ kind: "folder", path })}
        />
      ))}
      {developerFiles.map((path) => (
        <EnvironmentFileRow
          key={path}
          name={path}
          testId={`bot-env-dev-${path}`}
          onOpen={() => onOpen({ kind: "file", path, editable: false })}
        />
      ))}
    </>
  );
}

/** The page on top of the Settings tab's stack. */
export function EnvironmentPageView({
  bot,
  page,
  environment,
  onOpen,
  onBack,
  onChanged,
}: {
  bot: Bot;
  page: EnvironmentPage;
  environment: BotEnvironment | null;
  onOpen: (page: EnvironmentPage) => void;
  onBack: () => void;
  /** A file was written: read the folder again. */
  onChanged: () => void;
}): React.ReactElement {
  switch (page.kind) {
    case "group":
      return (
        <EnvironmentGroupPage
          bot={bot}
          group={page.group}
          environment={environment}
          onOpen={onOpen}
          onBack={onBack}
          onChanged={onChanged}
        />
      );
    case "folder":
      return <EnvironmentFolderPage bot={bot} path={page.path} onOpen={onOpen} onBack={onBack} />;
    case "file":
      return (
        <EnvironmentFilePage
          bot={bot}
          path={page.path}
          editable={page.editable}
          onBack={onBack}
          onSaved={onChanged}
        />
      );
    case "new-skill":
      return (
        <NewSkillPage
          bot={bot}
          environment={environment}
          onBack={onBack}
          onCreated={() => {
            onChanged();
            onBack();
          }}
        />
      );
    case "github-skill":
      return <AddGitHubSkillPage bot={bot} onBack={onBack} onAdded={onChanged} />;
  }
}
