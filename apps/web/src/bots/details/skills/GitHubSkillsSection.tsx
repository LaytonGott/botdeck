import { T, useGT } from "gt-react";
import { GithubIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel } from "../BotEditRows";
import { removeGitHubSkill, type SkillActionResult } from "./githubSkillActions";
import { actionErrorText, sourceLabel } from "./skillCopy";
import {
  type GitHubSkillRecord,
  parseSkillsRecord,
  SKILLS_RECORD_PATH,
  skillFolders,
} from "./skillInstall";
import { useSkillSourceDeps } from "./useSkillSourceDeps";

/** The skills added from GitHub, from `.bot/skills.json`; null until it is read. */
export function useGitHubSkills(bot: Bot): {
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
  return { skills: data ? (record?.skills ?? []) : null, refresh: query.refresh };
}

/** The GitHub skills on the Skills & modes page: where each came from, and Remove. */
export function GitHubSkillsSection({
  bot,
  onChanged,
}: {
  bot: Bot;
  onChanged: () => void;
}): React.ReactElement | null {
  const gt = useGT();
  const { skills, refresh } = useGitHubSkills(bot);
  const [removed, setRemoved] = useState<readonly string[]>([]);
  const shown = (skills ?? []).filter((skill) => !removed.includes(skill.name));
  if (shown.length === 0 && removed.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BotCardLabel>{gt`From GitHub`}</BotCardLabel>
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
                refresh();
                onChanged();
              }}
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
}: {
  bot: Bot;
  skill: GitHubSkillRecord;
  onRemoved: () => void;
}) {
  const gt = useGT();
  const deps = useSkillSourceDeps(bot);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [result, setResult] = useState<SkillActionResult | null>(null);
  const { owner, repo, path } = skill.source;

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
          <Button
            size="xs"
            variant="ghost"
            className="shrink-0"
            onClick={() => setConfirming(true)}
          >
            <T>Remove</T>
          </Button>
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
      ) : null}
    </div>
  );
}
