import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import type { Bot } from "../../botRoster";
import { useBotsFolder } from "../../newBot/botsFolder";
import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel } from "../BotEditRows";
import { EnvironmentPageShell } from "../environment/EnvironmentList";
import { installGitHubSkill, isSkillNameTaken, type SkillActionResult } from "./githubSkillActions";
import {
  type FoundSkill,
  loadSkillSource,
  readSkillFiles,
  type SkillSource,
  type SkillSourceError,
} from "./githubSkillSource";
import { parseGitHubSkillUrl } from "./githubSkillUrl";
import { allowedSkillDomains, reviewSkill, type SkillReadResult } from "./skillChecks";
import { actionErrorText, sourceErrorText, sourceLabel } from "./skillCopy";
import { skillCacheRoot } from "./skillInstall";
import { SkillModelCheckCard } from "./SkillModelCheckCard";
import { type SkillCheckState, skillAddStep } from "./skillModelCheck";
import { createSkillCheckRunDeps, runSkillModelCheck } from "./skillModelRun";
import { SkillMdPreview, SkillReviewIssues, SkillScriptsToggle } from "./SkillReviewIssues";
import { useSkillSourceDeps } from "./useSkillSourceDeps";

interface PickedSkill {
  readonly skill: FoundSkill;
  readonly reads: ReadonlyMap<string, SkillReadResult>;
  readonly taken: boolean;
}

type Stage =
  | { readonly kind: "url"; readonly error: SkillSourceError | { code: "bad-url" } | null }
  | { readonly kind: "loading"; readonly label: string }
  | { readonly kind: "pick"; readonly source: SkillSource }
  | {
      readonly kind: "review";
      readonly source: SkillSource;
      readonly picked: readonly PickedSkill[];
    };

/**
 * Adds skills from a GitHub link: paste, pick when the repository holds several, review what the
 * checks found, then add. A skill with anything blocking can't be added.
 */
export function AddGitHubSkillPage({
  bot,
  onBack,
  onAdded,
}: {
  bot: Bot;
  onBack: () => void;
  onAdded: () => void;
}): React.ReactElement {
  const gt = useGT();
  const id = useId();
  const deps = useSkillSourceDeps(bot);
  const [botsFolder] = useBotsFolder();
  const [url, setUrl] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "url", error: null });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [checks, setChecks] = useState<Readonly<Record<string, SkillCheckState>>>({});
  const checkRuns = useRef(new Set<AbortController>());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaving the page stops model checks still running
  useEffect(() => {
    const runs = checkRuns.current;
    return () => {
      for (const run of runs) run.abort();
    };
  }, []);

  /** Has the model read a skill the hard checks let through; nothing runs for a blocked one. */
  const startCheck = async (source: SkillSource, picked: PickedSkill) => {
    const key = picked.skill.folder;
    const allowed = allowedSkillDomains(bot.manifest.provider);
    const plain = reviewPicked(source, picked, false, allowed);
    if (plain.blocks.length > 0 || picked.taken || plain.name === null) {
      setChecks((current) => ({ ...current, [key]: { kind: "skipped" } }));
      return;
    }
    // Every file Add could write, scripts included when they pass the checks.
    const withScripts = reviewPicked(source, picked, true, allowed);
    const files = (withScripts.blocks.length === 0 ? withScripts : plain).install;
    const run = new AbortController();
    checkRuns.current.add(run);
    setChecks((current) => ({ ...current, [key]: { kind: "checking" } }));
    const outcome = await runSkillModelCheck(createSkillCheckRunDeps(), {
      environmentId: bot.ref.environmentId,
      projectId: bot.ref.projectId,
      cwd: skillCacheRoot(botsFolder),
      skill: { name: plain.name },
      files,
      signal: run.signal,
    }).catch(() => ({ ok: false, reason: "failed" }) as const);
    checkRuns.current.delete(run);
    let next: SkillCheckState;
    if (outcome.ok) next = { kind: "done", check: outcome.check };
    else if (outcome.reason === "aborted") return;
    else next = { kind: "failed", reason: outcome.reason };
    setChecks((current) => ({ ...current, [key]: next }));
  };

  const review = async (source: SkillSource, skills: readonly FoundSkill[]) => {
    setStage({ kind: "loading", label: gt`Checking files…` });
    const picked: PickedSkill[] = [];
    for (const skill of skills) {
      const reads = await readSkillFiles(deps, source, skill);
      const name = reviewPicked(source, { skill, reads }, false, []).name;
      const taken =
        name !== null &&
        (picked.some(
          (entry) => entry.skill !== skill && reviewPicked(source, entry, false, []).name === name,
        ) ||
          (await isSkillNameTaken(deps, name, skillSourceRef(source, skill))));
      picked.push({ skill, reads, taken });
    }
    setChecks({});
    setStage({ kind: "review", source, picked });
    for (const entry of picked) void startCheck(source, entry);
  };

  const check = async () => {
    const link = parseGitHubSkillUrl(url);
    if (link === null) {
      setStage({ kind: "url", error: { code: "bad-url" } });
      return;
    }
    setStage({ kind: "loading", label: gt`Copying ${{ repo: `${link.owner}/${link.repo}` }}…` });
    const loaded = await loadSkillSource(deps, link, botsFolder);
    if (!loaded.ok) {
      setStage({ kind: "url", error: loaded.error });
      return;
    }
    const { source } = loaded;
    if (source.skills.length === 1) {
      await review(source, source.skills);
      return;
    }
    setChosen(new Set());
    setStage({ kind: "pick", source });
  };

  const busy = stage.kind === "loading";
  return (
    <EnvironmentPageShell
      title={gt`Add from GitHub`}
      subtitle={
        stage.kind === "pick"
          ? sourceLabel(stage.source.owner, stage.source.repo, stage.source.sha)
          : null
      }
      busy={busy}
      onBack={onBack}
    >
      {stage.kind === "url" ? (
        <form
          className="flex min-w-0 flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void check();
          }}
        >
          <div className={cn(BOTS_THEME.card, "min-w-0 space-y-1.5 p-4")}>
            <Label htmlFor={`${id}-url`}>
              <T>GitHub link</T>
            </Label>
            <Input
              id={`${id}-url`}
              value={url}
              placeholder="github.com/owner/repo"
              aria-invalid={stage.error !== null}
              onChange={(event) => setUrl(event.target.value)}
            />
            {stage.error ? (
              <p role="alert" className="text-xs text-destructive-foreground">
                {sourceErrorText(gt, stage.error)}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                <T>
                  A repository, or a folder in it that holds a SKILL.md. The skill is checked before
                  anything is added, and nothing in it is run.
                </T>
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={onBack}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" size="sm" disabled={url.trim() === ""}>
              <T>Check</T>
            </Button>
          </div>
        </form>
      ) : stage.kind === "loading" ? (
        <div className={cn(BOTS_THEME.card, "px-4 py-4")}>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            {stage.label}
          </p>
        </div>
      ) : stage.kind === "pick" ? (
        <PickSkills
          source={stage.source}
          chosen={chosen}
          onChosenChange={setChosen}
          onReview={() =>
            void review(
              stage.source,
              stage.source.skills.filter((skill) => chosen.has(skill.folder)),
            )
          }
        />
      ) : (
        stage.picked.map((picked) => (
          <SkillReviewCard
            key={picked.skill.folder}
            bot={bot}
            source={stage.source}
            picked={picked}
            check={checks[picked.skill.folder] ?? { kind: "checking" }}
            onRetryCheck={() => void startCheck(stage.source, picked)}
            onAdded={onAdded}
          />
        ))
      )}
    </EnvironmentPageShell>
  );
}

function reviewPicked(
  source: SkillSource,
  picked: Pick<PickedSkill, "skill" | "reads">,
  includeScripts: boolean,
  allowedDomains: readonly string[],
) {
  return reviewSkill({
    owner: source.owner,
    entries: picked.skill.entries,
    reads: picked.reads,
    folder: picked.skill.folder,
    lfsRules: source.lfsRules,
    includeScripts,
    allowedDomains,
    sourceBlocks: picked.skill.blocks,
  });
}

function skillSourceRef(source: SkillSource, skill: FoundSkill) {
  return { owner: source.owner, repo: source.repo, path: skill.folder, sha: source.sha };
}

function PickSkills({
  source,
  chosen,
  onChosenChange,
  onReview,
}: {
  source: SkillSource;
  chosen: ReadonlySet<string>;
  onChosenChange: (next: ReadonlySet<string>) => void;
  onReview: () => void;
}) {
  const gt = useGT();
  const count = source.skills.length;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <BotCardLabel>{gt`${{ count }} skills in this repository`}</BotCardLabel>
      <div
        data-testid="github-skill-pick"
        className={cn(
          BOTS_THEME.card,
          "flex max-h-[55vh] min-w-0 flex-col overflow-y-auto px-4 py-1",
        )}
      >
        {source.skills.map((skill) => {
          const checked = chosen.has(skill.folder);
          return (
            <label
              key={skill.folder}
              className={cn(BOTS_THEME.cardRow, "cursor-pointer justify-start")}
            >
              <Checkbox
                checked={checked}
                onCheckedChange={(next) => {
                  const updated = new Set(chosen);
                  if (next) updated.add(skill.folder);
                  else updated.delete(skill.folder);
                  onChosenChange(updated);
                }}
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{skill.folder.split("/").at(-1) || source.repo}</span>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {skill.folder || "/"}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="flex items-center justify-end">
        <Button size="sm" disabled={chosen.size === 0} onClick={onReview}>
          {chosen.size > 1 ? gt`Review ${{ count: chosen.size }} skills` : gt`Review`}
        </Button>
      </div>
    </div>
  );
}

function SkillReviewCard({
  bot,
  source,
  picked,
  check,
  onRetryCheck,
  onAdded,
}: {
  bot: Bot;
  source: SkillSource;
  picked: PickedSkill;
  check: SkillCheckState;
  onRetryCheck: () => void;
  onAdded: () => void;
}) {
  const gt = useGT();
  const deps = useSkillSourceDeps(bot);
  const [includeScripts, setIncludeScripts] = useState(false);
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<SkillActionResult | null>(null);
  const [confirmingDanger, setConfirmingDanger] = useState(false);
  const review = reviewPicked(
    source,
    picked,
    includeScripts,
    allowedSkillDomains(bot.manifest.provider),
  );
  const taken = picked.taken || (result?.ok === false && result.error === "taken");
  const added = result?.ok === true;
  const blocked = review.blocks.length > 0;
  const title = review.name ?? picked.skill.folder.split("/").at(-1) ?? source.repo;

  const add = async (dangerConfirmed: boolean) => {
    if (blocked || taken || adding || added) return;
    const step = skillAddStep(check, dangerConfirmed);
    if (step === "wait") return;
    if (step === "confirm") {
      setConfirmingDanger(true);
      return;
    }
    setConfirmingDanger(false);
    setAdding(true);
    const outcome = await installGitHubSkill(
      deps,
      review,
      skillSourceRef(source, picked.skill),
      new Date().toISOString(),
      undefined,
      check.kind === "done" ? check.check : undefined,
    ).catch((): SkillActionResult => ({ ok: false, error: "unexpected" }));
    setAdding(false);
    setResult(outcome);
    if (outcome.ok) onAdded();
  };

  return (
    <article
      aria-label={title}
      data-testid={`github-skill-review-${picked.skill.folder || "root"}`}
      className="flex min-w-0 flex-col gap-3"
    >
      <div className={cn(BOTS_THEME.card, "flex min-w-0 flex-col gap-1 px-4 py-3")}>
        <h4 className="truncate text-base font-semibold">{title}</h4>
        {review.description ? (
          <p className="line-clamp-4 text-sm text-muted-foreground">{review.description}</p>
        ) : null}
        <p className="truncate font-mono text-xs text-muted-foreground">
          {sourceLabel(source.owner, source.repo, source.sha)}
          {picked.skill.folder ? ` · ${picked.skill.folder}` : null}
        </p>
      </div>

      <SkillReviewIssues review={review} />

      {check.kind !== "skipped" && !blocked && !taken ? (
        <SkillModelCheckCard state={check} onRetry={onRetryCheck} />
      ) : null}

      <SkillScriptsToggle review={review} disabled={adding || added} onChange={setIncludeScripts} />
      <SkillMdPreview review={review} />

      {taken && review.name !== null ? (
        <p role="alert" className="px-1 text-sm text-destructive-foreground">
          {gt`A skill named ${{ name: review.name }} is already in this bot, so it won't be replaced.`}
        </p>
      ) : result?.ok === false && result.error !== "taken" ? (
        <p role="alert" className="px-1 text-sm text-destructive-foreground">
          {actionErrorText(gt, result.error)}
        </p>
      ) : null}
      {confirmingDanger && !added ? (
        <div
          role="alertdialog"
          aria-label={gt`Add anyway?`}
          className={cn(
            BOTS_THEME.card,
            "flex min-w-0 flex-col gap-3 border-destructive/40 px-4 py-3 dark:border-destructive/40",
          )}
        >
          <p className="text-sm">
            <T>
              The model check found danger in this skill. Add it only if you trust where it came
              from.
            </T>
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirmingDanger(false)}>
              <T>Cancel</T>
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={adding}
              onClick={() => void add(true)}
            >
              {adding ? <Spinner /> : null}
              <T>Add anyway</T>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-end gap-3">
          {added ? (
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              <CheckIcon aria-hidden className="size-4" />
              <T>Added</T>
            </span>
          ) : (
            <Button
              size="sm"
              disabled={blocked || taken || adding || skillAddStep(check, false) === "wait"}
              onClick={() => void add(false)}
            >
              {adding ? <Spinner /> : null}
              <T>Add skill</T>
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
