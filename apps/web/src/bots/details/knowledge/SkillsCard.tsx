import { part, plural, T, useGT } from "gt-react";
import { FilePlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";

import type { Bot } from "../../botRoster";
import { useOwnerName } from "../../newBot/ownerName";
import { BOTS_THEME } from "../../screen/botsTheme";
import { PAGE_LABEL_ACTION, PageEmpty, PageRow, PageSection } from "../BotPageParts";
import { EnvironmentPageShell } from "../environment/EnvironmentList";
import { friendlySkillName, type SkillOwner, skillIcon } from "../logos/brandLogos";
import { SkillIconTile } from "../logos/LogoTiles";
import {
  removeGitHubSkill,
  resetSkillsRecord,
  type SkillActionResult,
  type SkillsRecordResetResult,
} from "../skills/githubSkillActions";
import { useGitHubSkills } from "../skills/GitHubSkillsSection";
import {
  addBotSkill,
  type BotSkill,
  failed as failedChange,
  PROTECTED_SKILLS,
  removeBotSkill,
  type SkillChangeResult,
  type YourSkill,
} from "./botSkills";
import { KnowledgeError, KnowledgeSkeletons, skillErrorText } from "./knowledgeParts";
import { forgetNewBotSkill, setNewBotSkill } from "./newBotSkills";
import { copySkillBetweenBots, fromSkillAction } from "./skillPackages";
import { BuiltInSkillsDialog, NewSkillDialog, YourSkillsDialog } from "./SkillDialogs";
import { type BotFolders, useBotSkills } from "./useBotKnowledge";

/** Your skills show your initials from Your name, or the plain owner circle without one. */
function useSkillOwner(): SkillOwner {
  const [name] = useOwnerName();
  return { name: name?.trim() || null, imageUrl: null };
}

/** The bot's skills and what can be done to them: add, copy from a bot, remove, give new bots. */
function useSkillActions(bot: Bot, folders: BotFolders) {
  const gt = useGT();
  const { skills, failed, newBotNames, reload } = useBotSkills(bot, folders);
  const github = useGitHubSkills(bot, { settledOnly: true });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recordBroken, setRecordBroken] = useState(false);
  /** The last removal stopped on a read that may work next time, so it can be tried again. */
  const [removalRetry, setRemovalRetry] = useState(false);
  const [resetting, setResetting] = useState(false);

  const clear = () => {
    setError(null);
    setRecordBroken(false);
    setRemovalRetry(false);
    setNotice(null);
  };
  const done = (result: SkillChangeResult, skill?: string) => {
    clear();
    setError(skillErrorText(gt, result, skill));
    reload();
    return result;
  };
  return {
    skills,
    failed,
    newBotNames,
    reload,
    error,
    notice,
    recordBroken,
    removalRetry,
    resetting,
    /** Null until the install record is read whole: until then no skill can be called hand-made. */
    fromGitHub: github.skills ? new Set(github.skills.map((entry) => entry.name)) : null,
    add: async (skill: { name: string; text: string }) =>
      done(await addBotSkill(folders.folder, skill.name, skill.text)),
    copy: async (skill: YourSkill) => {
      const result = await copySkillBetweenBots(skill.folder, folders.folder, skill.name);
      // A skill from GitHub arrives with its install record, which the GitHub list reads.
      github.refresh();
      return done(result, skill.name);
    },
    remove: async (skill: BotSkill) => {
      clear();
      // A failed read changed nothing to show, so the list is not read again: the skill stays on
      // screen with Try again, even if the folder can't be listed right now.
      const retryable = (message: string) => {
        clear();
        setError(message);
        setRemovalRetry(true);
        return failedChange("read-failed");
      };
      // It reads the record again itself, whatever the record query last said: a GitHub skill
      // also loses its files, record and deny rules, and a hand-made one is left alone. A record
      // it cannot read stops the whole removal.
      const outcome = await removeGitHubSkill(folders.folder, skill.name).catch(
        (): SkillActionResult => ({ ok: false, error: "unexpected" }),
      );
      github.refresh();
      if (!outcome.ok) {
        if (outcome.error === "read-failed") {
          return retryable(gt`Could not check where this skill came from, so nothing was removed.`);
        }
        // Only this bot's own record stops a removal, so a reset here is the way out.
        if (outcome.error === "bad-record") {
          setRecordBroken(true);
          setError(
            gt`.bot/skills.json is not a skills list, so nothing was changed. Fix the file, or reset the skills record to start a new one.`,
          );
          reload();
          return fromSkillAction(outcome);
        }
        return done(fromSkillAction(outcome));
      }
      // A GitHub skill's files are already emptied, each checked to resolve inside its folder; the
      // hand-made removal below checks no links, so it runs only for a skill with no record.
      if (!outcome.handMade) {
        forgetNewBotSkill(bot.project, skill.name);
        return done({ ok: true });
      }
      const result = await removeBotSkill(folders.folder, skill.name);
      if (!result.ok && result.error === "read-failed") {
        return retryable(skillErrorText(gt, result) ?? "");
      }
      if (result.ok) forgetNewBotSkill(bot.project, skill.name);
      return done(result);
    },
    toggleNewBots: async (skill: BotSkill, on: boolean) =>
      done(await setNewBotSkill(folders.folder, bot.project, skill.name, on)),
    /** Saves the unreadable skills record under another name and starts an empty one. */
    resetRecord: async () => {
      setResetting(true);
      const outcome = await resetSkillsRecord(folders.folder).catch(
        (): SkillsRecordResetResult => ({ ok: false, error: "write-failed" }),
      );
      setResetting(false);
      github.refresh();
      reload();
      if (!outcome.ok) {
        setError(
          outcome.error === "read-failed"
            ? gt`Could not read the bot's folder.`
            : gt`Could not write to the bot's folder.`,
        );
        return;
      }
      setError(null);
      setRecordBroken(false);
      setNotice(
        outcome.savedAs === null
          ? gt`.bot/skills.json reads fine now, so nothing was changed.`
          : gt`Started a new skills record. The old one is saved as ${{ path: outcome.savedAs }}.`,
      );
    },
  };
}

/**
 * What the last skill change said, with a way out when the skills record can't be read, and
 * `onRetry` when a removal stopped on a read that may work next time.
 */
function SkillActionMessage({
  actions,
  className,
  onRetry,
  retrying = false,
}: {
  actions: ReturnType<typeof useSkillActions>;
  className?: string;
  onRetry?: () => void;
  retrying?: boolean;
}): React.ReactElement | null {
  if (actions.error) {
    return (
      <div className={cn("mx-1 flex min-w-0 flex-col items-start gap-2", className)}>
        <p role="alert" className="wrap-anywhere text-xs text-destructive-foreground">
          {actions.error}
        </p>
        {actions.removalRetry && onRetry ? (
          <Button size="xs" variant="outline" disabled={retrying} onClick={onRetry}>
            {retrying ? <Spinner /> : null}
            <T>Try again</T>
          </Button>
        ) : null}
        {actions.recordBroken ? (
          <Button
            size="xs"
            variant="outline"
            disabled={actions.resetting}
            onClick={() => void actions.resetRecord()}
          >
            {actions.resetting ? <Spinner /> : null}
            <T>Reset skills record</T>
          </Button>
        ) : null}
      </div>
    );
  }
  if (actions.notice) {
    return (
      <p
        role="status"
        className={cn("mx-1 wrap-anywhere text-xs text-muted-foreground", className)}
      >
        {actions.notice}
      </p>
    );
  }
  return null;
}

/**
 * The bot's skills, one row each with its icon and name; a row opens the skill. The built-in
 * skills every bot has are counted under the card instead of listed; the count opens a lone one's
 * read-only page, or a read-only list of them all.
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
  const owner = useSkillOwner();
  const { skills, failed } = actions;
  const [dialog, setDialog] = useState<"new" | "yours" | "built-in" | null>(null);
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
              onClick={() =>
                builtIn.length === 1 ? onOpenSkill(builtIn[0]!.name) : setDialog("built-in")
              }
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
                    owner,
                    madeByOwner: actions.fromGitHub?.has(skill.name) === false,
                  })}
                />
              }
              label={friendlySkillName(skill.name)}
              onOpen={() => onOpenSkill(skill.name)}
            />
          ))
        )}
      </PageSection>
      <SkillActionMessage actions={actions} className="mt-2" />
      <NewSkillDialog
        open={dialog === "new"}
        onClose={() => setDialog(null)}
        onAdd={(skill) => actions.add(skill)}
      />
      <BuiltInSkillsDialog
        open={dialog === "built-in"}
        skills={builtIn}
        onClose={() => setDialog(null)}
      />
      <YourSkillsDialog
        open={dialog === "yours"}
        botName={bot.manifest.name}
        others={folders.others}
        has={new Set((skills ?? []).filter((skill) => !skill.partial).map((skill) => skill.name))}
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
  const removeSkill = async (target: BotSkill) => {
    setRemoving(true);
    const result = await actions.remove(target);
    setRemoving(false);
    setConfirming(false);
    if (result.ok) onBack();
  };
  const fromGitHub = actions.fromGitHub?.has(name) === true;
  const source = builtIn
    ? gt({ context: "a skill every bot has" })`Built in`
    : fromGitHub
      ? gt`From GitHub`
      : null;

  return (
    <EnvironmentPageShell
      title={friendlySkillName(name)}
      subtitle={source === null ? name : `${name} · ${source}`}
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
            {skill.description ? (
              <p className={cn("px-4.5 py-3 leading-6 wrap-break-word", BOTS_THEME.pageText)}>
                {skill.description}
              </p>
            ) : (
              <PageEmpty>
                <T>No description</T>
              </PageEmpty>
            )}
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
                    onClick={() => void removeSkill(skill)}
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
          <SkillActionMessage
            actions={actions}
            onRetry={() => void removeSkill(skill)}
            retrying={removing}
          />
        </>
      )}
    </EnvironmentPageShell>
  );
}
