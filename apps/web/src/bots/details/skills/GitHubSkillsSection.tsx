import { T, useGT } from "gt-react";
import { GithubIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import type { Bot } from "../../botRoster";
import { useBotsFolder } from "../../newBot/botsFolder";
import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel } from "../BotEditRows";
import { removeGitHubSkill, type SkillActionResult } from "./githubSkillActions";
import { allowedSkillDomains } from "./skillChecks";
import { actionErrorText, sourceErrorText, sourceLabel } from "./skillCopy";
import {
  type GitHubSkillRecord,
  parseSkillsRecord,
  SKILLS_RECORD_PATH,
  skillFolders,
} from "./skillInstall";
import {
  type QuarantineAction,
  SkillQuarantineNotice,
  SkillQuarantineReview,
  SkillUpdateReview,
} from "./SkillQuarantine";
import { checkGitHubSkills, type GitHubSkillsCheck } from "./skillTamper";
import {
  checkSkillUpdate,
  type ReapprovalPlan,
  type SkillUpdate,
  type SkillUpdateCheck,
} from "./skillUpdates";
import { useSkillSourceDeps } from "./useSkillSourceDeps";

/**
 * The skills added from GitHub, from `.bot/skills.json`; null until it is read. With
 * `settledOnly`, null too while a read is pending, failed (the query keeps its last answer) or
 * found the record cut short or not a skills list, so no skill is called hand-made on an old answer.
 */
export function useGitHubSkills(
  bot: Bot,
  options: { readonly settledOnly?: boolean } = {},
): {
  readonly skills: readonly GitHubSkillRecord[] | null;
  readonly refresh: () => void;
} {
  const query = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId: bot.project.environmentId,
      input: {
        cwd: bot.project.workspaceRoot,
        relativePath: SKILLS_RECORD_PATH,
        allowMissing: true,
      },
    }),
  );
  const data = query.data;
  const record = data ? parseSkillsRecord(data.exists === false ? null : data.contents) : null;
  if (options.settledOnly) {
    const settled = query.isSuccess && !query.isPending && data !== null && !data.truncated;
    return { skills: settled && record ? record.skills : null, refresh: query.refresh };
  }
  return { skills: data ? (record?.skills ?? []) : null, refresh: query.refresh };
}

/**
 * Checks the bot's GitHub skills against what was approved and quarantines changed ones. The send
 * waits for it so a changed skill never loads for that turn. It reads skills.json fresh each time,
 * which also updates the notices shown from it.
 */
export function useGitHubSkillsCheck(bot: Bot): () => Promise<GitHubSkillsCheck> {
  const deps = useSkillSourceDeps(bot);
  const [botsFolder] = useBotsFolder();
  return () => checkGitHubSkills(deps, botsFolder, new Date().toISOString());
}

type OpenReview =
  | { readonly kind: "quarantine"; readonly name: string; readonly plan: ReapprovalPlan }
  | { readonly kind: "update"; readonly name: string; readonly update: SkillUpdate };

/**
 * The GitHub skills on the Skill and mode files page: where each came from, Check for update,
 * Remove, and a notice for any that changed since they were approved. Opening the page checks them.
 */
export function GitHubSkillsSection({
  bot,
  onChanged,
}: {
  bot: Bot;
  onChanged: () => void;
}): React.ReactElement | null {
  const gt = useGT();
  const { skills, refresh } = useGitHubSkills(bot);
  const checkSkills = useGitHubSkillsCheck(bot);
  const [removed, setRemoved] = useState<readonly string[]>([]);
  const [review, setReview] = useState<OpenReview | null>(null);
  const [live, setLive] = useState<readonly string[]>([]);
  const [unchecked, setUnchecked] = useState(false);
  const folderKey = `${bot.project.environmentId}\n${bot.project.workspaceRoot}`;
  const checkOnOpen = useEffectEvent(
    (_folder: string) =>
      void checkSkills().then(
        (result) => {
          setLive(result.live);
          setUnchecked(result.failed === true);
        },
        () => setUnchecked(true),
      ),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Opening the page hashes the installed skill files on disk against skills.json.
  useEffect(() => checkOnOpen(folderKey), [folderKey]);
  const changed = () => {
    refresh();
    onChanged();
  };
  const quarantineChanged = (name: string) => (action: QuarantineAction) => {
    if (action === "remove") setRemoved((names) => [...names, name]);
    changed();
  };
  const all = skills ?? [];
  const reviewed = review && all.find((skill) => skill.name === review.name);
  if (review && reviewed) {
    return review.kind === "quarantine" ? (
      <SkillQuarantineReview
        bot={bot}
        skill={reviewed}
        plan={review.plan}
        onClose={() => setReview(null)}
        onChanged={quarantineChanged(reviewed.name)}
      />
    ) : (
      <SkillUpdateReview
        bot={bot}
        skill={reviewed}
        update={review.update}
        onClose={() => setReview(null)}
        onChanged={changed}
      />
    );
  }
  const quarantined = all.filter(
    (skill) => skill.quarantine !== undefined && !removed.includes(skill.name),
  );
  const shown = all.filter(
    (skill) => skill.quarantine === undefined && !removed.includes(skill.name),
  );
  if (shown.length === 0 && quarantined.length === 0 && removed.length === 0 && !unchecked) {
    return null;
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BotCardLabel>{gt`From GitHub`}</BotCardLabel>
      {unchecked ? (
        <p role="alert" className="px-1 text-sm text-destructive-foreground">
          <T>
            Couldn't read .bot/skills.json, so these skills weren't checked. Messages won't send
            until it can be read.
          </T>
        </p>
      ) : null}
      {live.map((name) => (
        <p key={name} role="alert" className="px-1 text-sm text-destructive-foreground">
          {gt`${{ name }} changed or didn't finish installing, and couldn't be switched off. Messages won't send until it can be.`}
        </p>
      ))}
      {quarantined.map((skill) => (
        <SkillQuarantineNotice
          key={skill.name}
          bot={bot}
          skill={skill}
          onReview={(plan) => setReview({ kind: "quarantine", name: skill.name, plan })}
          onChanged={quarantineChanged(skill.name)}
        />
      ))}
      {shown.length > 0 ? (
        <div
          data-testid="github-skills"
          className={cn(BOTS_THEME.card, "flex min-w-0 flex-col px-4 py-1")}
        >
          {shown.map((skill) => (
            <GitHubSkillRow
              key={skill.name}
              bot={bot}
              skill={skill}
              onRemoved={() => {
                setRemoved((names) => [...names, skill.name]);
                changed();
              }}
              onUpdate={(update) => setReview({ kind: "update", name: skill.name, update })}
              onQuarantined={refresh}
            />
          ))}
        </div>
      ) : null}
      {removed.map((name) => (
        <p key={name} className="px-1 text-xs text-muted-foreground">
          {gt`Removed ${{ name }}. Its emptied folders stay until you delete them: ${{ folders: skillFolders(name).join(", ") }}`}
        </p>
      ))}
    </div>
  );
}

function GitHubSkillRow({
  bot,
  skill,
  onRemoved,
  onUpdate,
  onQuarantined,
}: {
  bot: Bot;
  skill: GitHubSkillRecord;
  onRemoved: () => void;
  onUpdate: (check: Extract<SkillUpdateCheck, { kind: "changes" }>) => void;
  onQuarantined: () => void;
}) {
  const gt = useGT();
  const deps = useSkillSourceDeps(bot);
  const [botsFolder] = useBotsFolder();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [result, setResult] = useState<SkillActionResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<Exclude<SkillUpdateCheck, { kind: "changes" }> | null>(null);
  const { owner, repo, path } = skill.source;

  const checkUpdate = async () => {
    setChecking(true);
    setUpdate(null);
    const outcome = await checkSkillUpdate(
      deps,
      botsFolder,
      skill,
      allowedSkillDomains(bot.manifest.provider),
    ).catch((): SkillUpdateCheck => ({ kind: "failed", error: { code: "github-failed" } }));
    setChecking(false);
    if (outcome.kind === "changes") onUpdate(outcome);
    else setUpdate(outcome);
    if (outcome.kind === "quarantined") onQuarantined();
  };

  const remove = async () => {
    setRemoving(true);
    const outcome = await removeGitHubSkill(deps, skill.name).catch((): SkillActionResult => ({
      ok: false,
      error: "unexpected",
    }));
    setRemoving(false);
    setResult(outcome);
    if (outcome.ok) onRemoved();
  };

  return (
    <div data-testid={`github-skill-${skill.name}`} className="flex min-w-0 flex-col gap-1 py-2.5">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5">
          <GithubIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{skill.name}</span>
            <span className="truncate font-mono text-xs text-muted-foreground">
              {sourceLabel(owner, repo, skill.sha)}
              {path ? ` · ${path}` : null}
            </span>
          </span>
        </span>
        {confirming ? (
          <span className="flex shrink-0 items-center gap-1">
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
              onClick={() => void remove()}
            >
              {removing ? <Spinner /> : null}
              <T>Remove</T>
            </Button>
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1">
            <SharedTooltipTrigger
              label={gt`Check for update`}
              render={
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Check for update`}
                  disabled={checking || skill.installing}
                  onClick={() => void checkUpdate()}
                />
              }
            >
              {checking ? <Spinner /> : <RefreshCwIcon />}
            </SharedTooltipTrigger>
            <Button size="xs" variant="ghost" onClick={() => setConfirming(true)}>
              <T>Remove</T>
            </Button>
          </span>
        )}
      </div>
      {result?.ok === false ? (
        <p role="alert" className="text-xs text-destructive-foreground">
          {actionErrorText(gt, result.error)}
        </p>
      ) : confirming ? (
        <p className="text-xs text-muted-foreground">
          <T>The bot stops using this skill and its files are emptied.</T>
        </p>
      ) : skill.installing ? (
        <p className="text-xs text-destructive-foreground">
          <T>Adding this skill stopped part way. Add it again to finish, or remove it.</T>
        </p>
      ) : update?.kind === "up-to-date" ? (
        <p role="status" className="text-xs text-muted-foreground">
          <T>Up to date</T>
        </p>
      ) : update?.kind === "gone" ? (
        <p role="alert" className="text-xs text-destructive-foreground">
          <T>This skill is no longer in the repository's default branch.</T>
        </p>
      ) : update?.kind === "failed" ? (
        <p role="alert" className="text-xs text-destructive-foreground">
          {sourceErrorText(gt, update.error)}
        </p>
      ) : null}
    </div>
  );
}

/** The quarantine notices above the chat's composer; Review opens in a dialog. */
export function SkillQuarantineNotices({ bot }: { bot: Bot }): React.ReactElement | null {
  const gt = useGT();
  const { skills, refresh } = useGitHubSkills(bot);
  const [reviewing, setReviewing] = useState<{ name: string; plan: ReapprovalPlan } | null>(null);
  const quarantined = (skills ?? []).filter((skill) => skill.quarantine !== undefined);
  const open = quarantined.find((skill) => skill.name === reviewing?.name);
  if (quarantined.length === 0) return null;
  return (
    <div className="mb-2 flex min-w-0 flex-col gap-2">
      {quarantined.map((skill) => (
        <SkillQuarantineNotice
          key={skill.name}
          bot={bot}
          skill={skill}
          onReview={(plan) => setReviewing({ name: skill.name, plan })}
          onChanged={refresh}
        />
      ))}
      <Dialog open={open !== undefined} onOpenChange={(next) => (next ? null : setReviewing(null))}>
        <DialogPopup className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{gt`Review ${{ name: open?.name ?? "" }}`}</DialogTitle>
            <DialogDescription>
              <T>What changed in this skill since you approved it.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {open && reviewing ? (
              <SkillQuarantineReview
                bot={bot}
                skill={open}
                plan={reviewing.plan}
                onClose={() => setReviewing(null)}
                onChanged={refresh}
              />
            ) : null}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
