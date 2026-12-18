import { part, plural, T, useGT } from "gt-react";
import { FilePlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { PAGE_LABEL_ACTION, PageEmpty, PageRow, PageSection } from "../BotPageParts";
import { EnvironmentPageShell } from "../environment/EnvironmentList";
import { friendlySkillName, type SkillOwner, skillIcon } from "../logos/brandLogos";
import { SkillIconTile } from "../logos/LogoTiles";
import { removeGitHubSkill } from "../skills/githubSkillActions";
import { useGitHubSkills } from "../skills/GitHubSkillsSection";
import {
  addBotSkill,
  type BotSkill,
  PROTECTED_SKILLS,
  removeBotSkill,
  type SkillChangeResult,
  type YourSkill,
} from "./botSkills";
import { KnowledgeError, KnowledgeSkeletons, skillErrorText } from "./knowledgeParts";
import { forgetNewBotSkill, setNewBotSkill } from "./newBotSkills";
import { copySkillBetweenBots } from "./skillPackages";
import { NewSkillDialog, YourSkillsDialog } from "./SkillDialogs";
import { type BotFolders, useBotSkills } from "./useBotKnowledge";

/** The app keeps no picture or name for you yet, so your skills show the plain owner circle. */
const OWNER: SkillOwner = { name: null, imageUrl: null };

/** The bot's skills and what can be done to them: add, copy from a bot, remove, give new bots. */
function useSkillActions(bot: Bot, folders: BotFolders) {
  const gt = useGT();
  const { skills, failed, newBotNames, reload } = useBotSkills(bot, folders);
  const github = useGitHubSkills(bot);
  const [error, setError] = useState<string | null>(null);

  const done = (result: SkillChangeResult) => {
    setError(skillErrorText(gt, result));
    reload();
    return result;
  };
  return {
    skills,
    failed,
    newBotNames,
    reload,
    error,
    fromGitHub: new Set((github.skills ?? []).map((entry) => entry.name)),
    add: async (skill: { name: string; text: string }) =>
      done(await addBotSkill(folders.folder, skill.name, skill.text)),
    copy: async (skill: YourSkill) => {
      const result = await copySkillBetweenBots(skill.folder, folders.folder, skill.name);
      // A skill from GitHub arrives with its install record, which the GitHub list reads.
      github.refresh();
      return done(result);
    },
    remove: async (skill: BotSkill) => {
      if (github.skills?.some((entry) => entry.name === skill.name)) {
        // Added from GitHub: its own remove also takes back its record and protections.
        const outcome = await removeGitHubSkill(folders.folder, skill.name);
        github.refresh();
        if (!outcome.ok) return done({ ok: false, error: "write-failed" });
      }
      const result = await removeBotSkill(folders.folder, skill.name);
      if (result.ok) forgetNewBotSkill(bot.project, skill.name);
      return done(result);
    },
    toggleNewBots: async (skill: BotSkill, on: boolean) =>
      done(await setNewBotSkill(folders.folder, bot.project, skill.name, on)),
  };
}

/**
 * The bot's skills, one row each with its icon and name; a row opens the skill. The built-in
 * protocol skill every bot has is counted under the card instead of listed; the count opens its
 * read-only page.
 */
export function SkillsCard({
  bot,
  folders,
  onOpenSkill,
}: {
  bot: Bot;
  folders: BotFolders;
  onOpenSkill: (name: string) => void;
}): React.ReactElement {
  const gt = useGT();
  const actions = useSkillActions(bot, folders);
  const { skills, failed } = actions;
  const [dialog, setDialog] = useState<"new" | "yours" | null>(null);
  const listed = (skills ?? []).filter((skill) => !PROTECTED_SKILLS.has(skill.name));
  const builtIn = (skills ?? []).filter((skill) => PROTECTED_SKILLS.has(skill.name));

  return (
    <>
      <PageSection
        label={<T>Skills</T>}
        testId="bot-skills-card"
        note={
          builtIn[0] ? (
            <button
              type="button"
              data-testid="bot-skills-built-in"
              className="rounded-sm text-left hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={() => onOpenSkill(builtIn[0]!.name)}
            >
              {gt`Plus ${plural(
                { count: builtIn.length },
                {
                  one: part`${{ count: builtIn.length }} built-in skill`,
                  other: part`${{ count: builtIn.length }} built-in skills`,
                },
              )} every bot has.`}
            </button>
          ) : null
        }
        action={
          <Menu>
            <MenuTrigger
              render={
                <button type="button" aria-label={gt`Add a skill`} className={PAGE_LABEL_ACTION} />
              }
            >
              <T>Add</T>
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => setDialog("new")}>
                <FilePlusIcon />
                <T>New skill</T>
              </MenuItem>
              <MenuItem onClick={() => setDialog("yours")}>
                <UsersIcon />
                <T>Add from your skills</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        }
      >
        {skills === null ? (
          <div className="px-4.5">
            <KnowledgeSkeletons />
          </div>
        ) : failed ? (
          <div className="px-4.5">
            <KnowledgeError onRetry={actions.reload}>
              <T>Could not read the skills</T>
            </KnowledgeError>
          </div>
        ) : listed.length === 0 ? (
          <PageEmpty>
            <T>No skills yet</T>
          </PageEmpty>
        ) : (
          listed.map((skill) => (
            <PageRow
              key={skill.name}
              testId={`bot-skill-${skill.name}`}
              icon={
                <SkillIconTile
                  icon={skillIcon(skill, {
                    owner: OWNER,
                    madeByOwner: !actions.fromGitHub.has(skill.name),
                  })}
                />
              }
              label={friendlySkillName(skill.name)}
              onOpen={() => onOpenSkill(skill.name)}
            />
          ))
        )}
      </PageSection>
      {actions.error ? (
        <p role="alert" className="mx-1 mt-2 text-xs text-destructive-foreground">
          {actions.error}
        </p>
      ) : null}
      <NewSkillDialog
        open={dialog === "new"}
        onClose={() => setDialog(null)}
        onAdd={(skill) => actions.add(skill)}
      />
      <YourSkillsDialog
        open={dialog === "yours"}
        botName={bot.manifest.name}
        others={folders.others}
        has={new Set((skills ?? []).map((skill) => skill.name))}
        onClose={() => setDialog(null)}
        onAdd={(skill) => actions.copy(skill)}
      />
    </>
  );
}

/** One skill: what it does, whether new bots get it, and Remove. */
export function SkillDetailPage({
  bot,
  folders,
  name,
  onBack,
}: {
  bot: Bot;
  folders: BotFolders;
  name: string;
  onBack: () => void;
}): React.ReactElement {
  const gt = useGT();
  const actions = useSkillActions(bot, folders);
  const skill = actions.skills?.find((entry) => entry.name === name) ?? null;
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const builtIn = PROTECTED_SKILLS.has(name);
  const fromGitHub = actions.fromGitHub.has(name);

  return (
    <EnvironmentPageShell
      title={friendlySkillName(name)}
      subtitle={name}
      busy={removing}
      onBack={onBack}
    >
      {actions.skills === null ? (
        <KnowledgeSkeletons />
      ) : skill === null ? (
        <PageSection name={gt`Skill`} className="mt-0">
          <PageEmpty>
            <T>This skill is no longer here</T>
          </PageEmpty>
        </PageSection>
      ) : (
        <>
          <PageSection name={gt`Skill`} className="mt-0" testId="bot-skill-detail">
            <PageRow
              icon={
                <SkillIconTile
                  icon={skillIcon(skill, { owner: OWNER, madeByOwner: !fromGitHub && !builtIn })}
                />
              }
              label={friendlySkillName(skill.name)}
              value={
                builtIn ? (
                  <T context="a skill every bot has">Built in</T>
                ) : fromGitHub ? (
                  <T>From GitHub</T>
                ) : null
              }
            />
            {skill.description ? (
              <p className={cn("px-4.5 py-3 leading-6 wrap-break-word", BOTS_THEME.pageText)}>
                {skill.description}
              </p>
            ) : null}
          </PageSection>
          {builtIn ? null : (
            <PageSection name={gt`Skill options`} className={BOTS_THEME.pageSwitches}>
              <PageRow
                label={<T>Give new bots this skill</T>}
                end={
                  <Switch
                    aria-label={gt`Give new bots this skill`}
                    checked={actions.newBotNames.has(skill.name)}
                    onCheckedChange={(checked) => void actions.toggleNewBots(skill, checked)}
                  />
                }
              />
              {confirming ? (
                <div className={BOTS_THEME.pageRow}>
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                    {gt`Remove ${{ name: friendlySkillName(skill.name) }} from this bot?`}
                  </span>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={removing}
                    onClick={() => setConfirming(false)}
                  >
                    <T>Keep</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="destructive"
                    disabled={removing}
                    onClick={async () => {
                      setRemoving(true);
                      const result = await actions.remove(skill);
                      setRemoving(false);
                      setConfirming(false);
                      if (result.ok) onBack();
                    }}
                  >
                    {removing ? <Spinner /> : null}
                    <T>Remove</T>
                  </Button>
                </div>
              ) : (
                <PageRow
                  testId="bot-skill-remove"
                  className="text-destructive-foreground"
                  label={<T>Remove skill</T>}
                  onOpen={() => setConfirming(true)}
                />
              )}
            </PageSection>
          )}
          {actions.error ? (
            <p role="alert" className="mx-1 text-xs text-destructive-foreground">
              {actions.error}
            </p>
          ) : null}
        </>
      )}
    </EnvironmentPageShell>
  );
}
