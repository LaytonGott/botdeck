import { T, useGT } from "gt-react";
import { FileTextIcon, ShieldAlertIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel } from "../BotEditRows";
import { SkillMdPreview, SkillReviewIssues, SkillScriptsToggle } from "./SkillReviewIssues";
import {
  installGitHubSkill,
  removeGitHubSkill,
  type SkillActionResult,
} from "./githubSkillActions";
import { allowedSkillDomains } from "./skillChecks";
import { actionErrorText, sourceLabel } from "./skillCopy";
import {
  type GitHubSkillRecord,
  hasQuarantineGaps,
  skillCopies,
  type SkillCopy,
  skillQuarantineFolder,
} from "./skillInstall";
import { readQuarantinedSkill, type SkillFileDiff } from "./skillTamper";
import {
  isRenamed,
  type ReapprovalPlan,
  reapprovalPlan,
  reapproveSkill,
  reviewUpdate,
  type SkillUpdate,
} from "./skillUpdates";
import { useSkillSourceDeps } from "./useSkillSourceDeps";

const unexpected = (): SkillActionResult => ({ ok: false, error: "unexpected" });

const DIFF_LINE = {
  add: "bg-diff-addition/12 text-diff-addition-foreground",
  remove: "bg-diff-deletion/12 text-diff-deletion-foreground",
  context: "text-muted-foreground",
  gap: "text-muted-foreground/60",
} as const;

const DIFF_MARK = { add: "+", remove: "-", context: " ", gap: "" } as const;

/** Each changed file with its changed lines, two lines of context around them. */
function SkillDiffList({ diffs }: { diffs: readonly SkillFileDiff[] }): React.ReactElement {
  const gt = useGT();
  const statusText = (status: SkillFileDiff["status"]) =>
    status === "added" ? gt`New file` : status === "removed" ? gt`Removed` : gt`Changed`;
  return (
    <div data-testid="skill-diffs" className="flex min-w-0 flex-col gap-2">
      {diffs.map((diff) => (
        <section
          key={diff.path}
          aria-label={diff.path}
          className={cn(BOTS_THEME.card, "flex min-w-0 flex-col overflow-hidden")}
        >
          <header className="flex min-w-0 items-center justify-between gap-3 px-4 py-2.5">
            <span className="flex min-w-0 items-center gap-2.5">
              <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate font-mono text-xs">{diff.path}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
              <span>{statusText(diff.status)}</span>
              <span className="font-mono text-diff-addition-foreground">+{diff.added}</span>
              <span className="font-mono text-diff-deletion-foreground">-{diff.removed}</span>
            </span>
          </header>
          {diff.lines.length === 0 ? null : (
            <pre className="max-h-72 overflow-auto border-t border-border/60 py-1.5 font-mono text-xs leading-5 dark:border-white/6">
              {diff.lines.map((line, index) => (
                <div
                  // oxlint-disable-next-line react/no-array-index-key -- Diff lines have no identity beyond their order.
                  key={index}
                  className={cn("px-4 whitespace-pre-wrap wrap-break-word", DIFF_LINE[line.kind])}
                >
                  {line.kind === "gap" ? "⋯" : `${DIFF_MARK[line.kind]} ${line.text}`}
                </div>
              ))}
            </pre>
          )}
        </section>
      ))}
    </div>
  );
}

function copyFolder(name: string, copy: SkillCopy): string {
  return skillCopies(name).find((entry) => entry.copy === copy)!.folder;
}

type ActionFailure = Extract<SkillActionResult, { ok: false }>;
export type QuarantineAction = "reapprove" | "remove";

/** Why Re-approve or Remove didn't go through; null for a block Review already explains. */
function useFailureText(inReview: boolean) {
  const gt = useGT();
  return (failure: ActionFailure | null): string | null => {
    if (failure === null) return null;
    switch (failure.error) {
      case "blocked":
        return inReview
          ? null
          : gt`The changed files don't pass the checks. Open Review to see why.`;
      case "leftovers":
        return gt`Re-approve keeps only the reviewed files, and these are still in the skill's folders: ${{ files: failure.paths.join(", ") }}. Delete them, then Re-approve.`;
      case "linked":
        return gt`These link somewhere else, so nothing was changed and the skill stays switched off: ${{ files: failure.paths.join(", ") }}. Resolve the links, then try again.`;
      case "uncleared":
        return gt`These files can't be read, so nothing was removed: ${{ files: failure.paths.join(", ") }}. Delete them, then try again.`;
      default:
        return actionErrorText(gt, failure.error);
    }
  };
}

/** Re-approve and Remove for one quarantined skill, and reading it for Review. */
function useQuarantineActions(
  bot: Bot,
  skill: GitHubSkillRecord,
  onChanged: (action: QuarantineAction) => void,
) {
  const deps = useSkillSourceDeps(bot);
  const [busy, setBusy] = useState<QuarantineAction | "review" | null>(null);
  const [result, setResult] = useState<SkillActionResult | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const run = async (action: QuarantineAction, task: () => Promise<SkillActionResult>) => {
    setBusy(action);
    const outcome = await task().catch(unexpected);
    setBusy(null);
    setConfirmingRemove(false);
    setResult(outcome);
    if (outcome.ok) onChanged(action);
  };
  const domains = allowedSkillDomains(bot.manifest.provider);
  return {
    busy,
    failure: result?.ok === false ? result : null,
    confirmingRemove,
    /** Remove asks first, as it deletes the skill's files and record. */
    askRemove: () => {
      setResult(null);
      setConfirmingRemove(true);
    },
    keep: () => setConfirmingRemove(false),
    reapprove: (plan: ReapprovalPlan) => run("reapprove", () => reapproveSkill(deps, skill, plan)),
    remove: () => run("remove", () => removeGitHubSkill(deps, skill.name)),
    /** Reads the quarantined files for Review; null when they can't be read. */
    loadPlan: async (): Promise<ReapprovalPlan | null> => {
      const { quarantine } = skill;
      if (quarantine === undefined) return null;
      setBusy("review");
      setResult(null);
      const kept = await readQuarantinedSkill(deps, skill).catch(() => null);
      setBusy(null);
      if (kept === null) setResult({ ok: false, error: "read-failed" });
      return kept && reapprovalPlan({ ...skill, quarantine }, kept, domains);
    },
  };
}

/**
 * "<name> changed since you approved it", with Review, Re-approve and Remove. Re-approve opens
 * Review, so only files the user has seen are ever approved.
 */
export function SkillQuarantineNotice({
  bot,
  skill,
  onReview,
  onChanged,
  className,
}: {
  bot: Bot;
  skill: GitHubSkillRecord;
  onReview: (plan: ReapprovalPlan) => void;
  onChanged: (action: QuarantineAction) => void;
  className?: string;
}): React.ReactElement {
  const gt = useGT();
  const actions = useQuarantineActions(bot, skill, onChanged);
  const failureText = useFailureText(false)(actions.failure);
  const busy = actions.busy !== null;
  const review = async () => {
    const plan = await actions.loadPlan();
    if (plan) onReview(plan);
  };
  return (
    <div
      role="status"
      data-testid={`skill-quarantine-${skill.name}`}
      className={cn(BOTS_THEME.card, "flex min-w-0 flex-col gap-2 px-4 py-3", className)}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="flex min-w-0 flex-col">
          <p className="text-sm font-medium">
            {gt`${{ name: skill.name }} changed since you approved it`}
          </p>
          <p className="text-xs text-muted-foreground">
            {gt`The bot can't use it until you re-approve or remove it. Its files are kept in ${{ folder: skillQuarantineFolder(skill.name) }}.`}
          </p>
          <QuarantineGaps skill={skill} />
        </div>
      </div>
      {failureText ? (
        <p role="alert" className="text-xs text-destructive-foreground">
          {failureText}
        </p>
      ) : null}
      {actions.confirmingRemove ? (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <RemoveQuestion name={skill.name} className="min-w-48 flex-1 pl-6.5" />
          <span className="flex shrink-0 items-center gap-1">
            <Button size="xs" variant="ghost" disabled={busy} onClick={actions.keep}>
              <T>Keep</T>
            </Button>
            <Button
              size="xs"
              variant="destructive"
              disabled={busy}
              onClick={() => void actions.remove()}
            >
              {actions.busy === "remove" ? <Spinner /> : null}
              <T>Remove</T>
            </Button>
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => void review()}>
            {actions.busy === "review" ? <Spinner /> : null}
            <T>Review</T>
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onClick={actions.askRemove}>
            <T>Remove</T>
          </Button>
          <Button
            size="xs"
            disabled={busy || hasQuarantineGaps(skill.quarantine)}
            onClick={() => void review()}
          >
            <T>Re-approve</T>
          </Button>
        </div>
      )}
    </div>
  );
}

/** Review of a quarantined skill: how each changed copy differs, and the checks on it. */
export function SkillQuarantineReview({
  bot,
  skill,
  plan,
  onClose,
  onChanged,
}: {
  bot: Bot;
  skill: GitHubSkillRecord;
  plan: ReapprovalPlan;
  onClose: () => void;
  onChanged: (action: QuarantineAction) => void;
}): React.ReactElement {
  const gt = useGT();
  const actions = useQuarantineActions(bot, skill, (action) => {
    onChanged(action);
    onClose();
  });
  const failureText = useFailureText(true)(actions.failure);
  const renamed = isRenamed(skill, plan.review);
  const blocked = plan.review.blocks.length > 0 || renamed || hasQuarantineGaps(skill.quarantine);
  const busy = actions.busy !== null;
  const { copies, approvedMissing } = plan.diffs;
  return (
    <div data-testid="skill-quarantine-review" className="flex min-w-0 flex-col gap-3">
      <ReviewHeader
        skill={skill}
        detail={gt`Changed since you approved it. Re-approve keeps the files below with new hashes.`}
      />
      {copies.map(({ copy, diffs }) => (
        <div key={copy} className="flex min-w-0 flex-col gap-2">
          <BotCardLabel>
            {copies.length > 1 && copy === plan.copy
              ? gt`${{ folder: copyFolder(skill.name, copy) }} (kept on Re-approve)`
              : copyFolder(skill.name, copy)}
          </BotCardLabel>
          <SkillDiffList diffs={diffs} />
        </div>
      ))}
      <QuarantineGaps skill={skill} className="px-1" />
      {approvedMissing.length > 0 ? (
        <p className="px-1 text-xs text-muted-foreground">
          {gt`The approved text of ${{ files: approvedMissing.join(", ") }} could not be found, so only the new text shows.`}
        </p>
      ) : null}
      <SkillReviewIssues review={plan.review} />
      <ReviewFooter
        error={
          failureText ??
          (renamed
            ? gt`SKILL.md now names it ${{ name: plan.review.name ?? "" }}, so it can't be re-approved. Remove it instead.`
            : null)
        }
      >
        {actions.confirmingRemove ? (
          <>
            <RemoveQuestion name={skill.name} className="min-w-0 flex-1 px-1" />
            <Button size="sm" variant="ghost" disabled={busy} onClick={actions.keep}>
              <T>Keep</T>
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void actions.remove()}
            >
              {actions.busy === "remove" ? <Spinner /> : null}
              <T>Remove</T>
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              <T>Close</T>
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={actions.askRemove}>
              <T>Remove</T>
            </Button>
            <Button
              size="sm"
              disabled={busy || blocked}
              onClick={() => void actions.reapprove(plan)}
            >
              {actions.busy === "reapprove" ? <Spinner /> : null}
              <T>Re-approve</T>
            </Button>
          </>
        )}
      </ReviewFooter>
    </div>
  );
}

/**
 * Review of a newer commit, the same as a new add: the checks, Include scripts starting from the
 * approved choice, SKILL.md as it will be written, and the changed files and lines. Approve writes
 * exactly the files shown.
 */
export function SkillUpdateReview({
  bot,
  skill,
  update,
  onClose,
  onChanged,
}: {
  bot: Bot;
  skill: GitHubSkillRecord;
  update: SkillUpdate;
  onClose: () => void;
  onChanged: () => void;
}): React.ReactElement {
  const gt = useGT();
  const deps = useSkillSourceDeps(bot);
  const [includeScripts, setIncludeScripts] = useState(skill.scriptsIncluded);
  const [approving, setApproving] = useState(false);
  const [result, setResult] = useState<SkillActionResult | null>(null);
  const { review, diffs } = reviewUpdate(
    update,
    includeScripts,
    allowedSkillDomains(bot.manifest.provider),
  );
  const renamed = isRenamed(skill, review);
  const blocked = review.blocks.length > 0 || renamed;
  const { source } = update;

  const approve = async () => {
    setApproving(true);
    const outcome = await installGitHubSkill(deps, review, source, new Date().toISOString(), {
      fromSha: skill.sha,
    }).catch(unexpected);
    setApproving(false);
    setResult(outcome);
    if (outcome.ok) {
      onChanged();
      onClose();
    }
  };

  return (
    <div data-testid="skill-update-review" className="flex min-w-0 flex-col gap-3">
      <ReviewHeader
        skill={skill}
        detail={gt`Update to ${{ commit: sourceLabel(source.owner, source.repo, source.sha) }}. Nothing changes until you approve.`}
      />
      <SkillReviewIssues review={review} />
      <SkillScriptsToggle review={review} disabled={approving} onChange={setIncludeScripts} />
      <BotCardLabel>
        <T>Changed files</T>
      </BotCardLabel>
      {diffs.length > 0 ? (
        <SkillDiffList diffs={diffs} />
      ) : (
        <p className="px-1 text-sm text-muted-foreground">
          <T>No file changes with these settings.</T>
        </p>
      )}
      <SkillMdPreview review={review} />
      <ReviewFooter
        error={
          renamed
            ? gt`SKILL.md now names it ${{ name: review.name ?? "" }}, so this update can't replace it.`
            : result?.ok === false
              ? actionErrorText(gt, result.error)
              : null
        }
      >
        <Button size="sm" variant="ghost" disabled={approving} onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button size="sm" disabled={approving || blocked} onClick={() => void approve()}>
          {approving ? <Spinner /> : null}
          <T>Approve update</T>
        </Button>
      </ReviewFooter>
    </div>
  );
}

/** What the quarantine couldn't take: files left where they were, and folders not fully listed. */
function QuarantineGaps({
  skill,
  className,
}: {
  skill: GitHubSkillRecord;
  className?: string;
}): React.ReactElement | null {
  const gt = useGT();
  const gaps = skill.quarantine;
  if (gaps === undefined || (gaps.unsaved.length === 0 && !gaps.incomplete)) return null;
  return (
    <div data-testid="skill-quarantine-gaps" className={cn("flex flex-col text-xs", className)}>
      {gaps.unsaved.length > 0 ? (
        <p className="text-warning">
          {gt`Left in place because they couldn't be copied for review: ${{ files: gaps.unsaved.join(", ") }}`}
        </p>
      ) : null}
      {gaps.incomplete ? (
        <p className="text-warning">
          <T>Some of its files couldn't be listed, so Review may not show them all.</T>
        </p>
      ) : null}
      <p className="text-muted-foreground">
        <T>
          Re-approve is off until every file is copied. Copying them is tried again with each
          message. Fix or delete those files, or remove the skill.
        </T>
      </p>
    </div>
  );
}

/** "Remove <name> from this bot?" and what removing does, beside Keep and Remove. */
function RemoveQuestion({ name, className }: { name: string; className?: string }) {
  const gt = useGT();
  return (
    <div className={cn("flex flex-col", className)}>
      <p className="text-sm font-medium">{gt`Remove ${{ name }} from this bot?`}</p>
      <p className="text-xs text-muted-foreground">
        <T>The bot stops using this skill and its files are emptied.</T>
      </p>
    </div>
  );
}

function ReviewHeader({ skill, detail }: { skill: GitHubSkillRecord; detail: string }) {
  const { owner, repo, path } = skill.source;
  return (
    <div className={cn(BOTS_THEME.card, "flex min-w-0 flex-col gap-1 px-4 py-3")}>
      <h4 className="truncate text-base font-semibold">{skill.name}</h4>
      <p className="text-sm text-muted-foreground">{detail}</p>
      <p className="truncate font-mono text-xs text-muted-foreground">
        {sourceLabel(owner, repo, skill.sha)}
        {path ? ` · ${path}` : null}
      </p>
    </div>
  );
}

function ReviewFooter({ error, children }: { error: string | null; children: React.ReactNode }) {
  return (
    <>
      {error ? (
        <p role="alert" className="px-1 text-sm text-destructive-foreground">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
    </>
  );
}
