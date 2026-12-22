import { T, useGT } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  FolderIcon,
  GithubIcon,
  PlusIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel, ROW_ACTION } from "../BotEditRows";
import { GitHubSkillsSection, useGitHubSkills } from "../skills/GitHubSkillsSection";
import {
  baseName,
  type BotEnvironment,
  type EnvironmentGroupId,
  type EnvironmentPage,
  isSafeBotPath,
  MAX_FILES,
  parentFolder,
  sectionsByFolder,
} from "./botEnvironment";

/** Rows shown at most on one folder page; runs grow without end. */
const MAX_FOLDER_ROWS = 200;

/** A page inside the Settings tab: Back (or Escape) returns to the page before it. */
export function EnvironmentPageShell({
  title,
  subtitle,
  end,
  busy = false,
  onBack,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  end?: ReactNode;
  /** While a save runs, Back waits for it. */
  busy?: boolean;
  onBack: () => void;
  children: ReactNode;
}): React.ReactElement {
  const gt = useGT();
  return (
    <section
      aria-label={title}
      data-testid="bot-environment-page"
      className="flex min-w-0 grow flex-col gap-3 pb-6"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
        event.preventDefault();
        if (!busy) onBack();
      }}
    >
      <div className="flex min-w-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          autoFocus
          aria-label={gt`Back`}
          disabled={busy}
          onClick={onBack}
        >
          <ChevronLeftIcon />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="line-clamp-2 text-base leading-5 font-semibold wrap-break-word">
            {title}
          </h3>
          {subtitle ? (
            <p className="truncate text-xs leading-4 text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        {end}
      </div>
      {children}
    </section>
  );
}

/** One file or folder in a list card: its name, and a chevron since it opens. */
export function EnvironmentFileRow({
  name,
  folder = false,
  testId,
  onOpen,
}: {
  name: string;
  folder?: boolean;
  testId?: string;
  onOpen: () => void;
}): React.ReactElement {
  const Icon = folder ? FolderIcon : FileTextIcon;
  return (
    <button
      type="button"
      data-testid={testId}
      className={cn(BOTS_THEME.cardRow, ROW_ACTION)}
      onClick={onOpen}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{name}</span>
      </span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function groupTitle(gt: ReturnType<typeof useGT>, group: EnvironmentGroupId): string {
  switch (group) {
    case "skills":
      return gt`Skill and mode files`;
    case "rules":
      return gt`Rules and data`;
    case "tools":
      return gt`Tools and scripts`;
  }
}

/** The files of one Environment row, a card per folder. */
export function EnvironmentGroupPage({
  bot,
  group,
  environment,
  onOpen,
  onBack,
  onChanged,
}: {
  bot: Bot;
  group: EnvironmentGroupId;
  environment: BotEnvironment | null;
  onOpen: (page: EnvironmentPage) => void;
  onBack: () => void;
  onChanged: () => void;
}): React.ReactElement {
  const gt = useGT();
  const paths = environment?.[group] ?? [];
  const sections = sectionsByFolder(paths);
  const github = useGitHubSkills(bot);
  const hasGitHubSkills = group === "skills" && (github.skills?.length ?? 0) > 0;
  return (
    <EnvironmentPageShell
      title={groupTitle(gt, group)}
      subtitle={group === "tools" ? gt`Read only` : null}
      onBack={onBack}
      end={
        group === "skills" ? (
          <span className="flex shrink-0 items-center">
            <Button variant="ghost" size="sm" onClick={() => onOpen({ kind: "new-skill" })}>
              <PlusIcon />
              <T>New</T>
            </Button>
            <SharedTooltipTrigger
              label={gt`Add from GitHub`}
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={gt`Add from GitHub`}
                  onClick={() => onOpen({ kind: "github-skill" })}
                />
              }
            >
              <GithubIcon />
            </SharedTooltipTrigger>
          </span>
        ) : null
      }
    >
      {group === "skills" ? <GitHubSkillsSection bot={bot} onChanged={onChanged} /> : null}
      {environment === null ? (
        <LoadingCard />
      ) : sections.length === 0 ? (
        hasGitHubSkills ? null : (
          <div className={cn(BOTS_THEME.card, "px-4 py-4 text-sm text-muted-foreground")}>
            <T>Nothing here yet.</T>
          </div>
        )
      ) : (
        sections.map((section) => (
          <div key={section.folder} className="flex min-w-0 flex-col gap-2">
            <BotCardLabel>{section.folder === "" ? gt`Bot folder` : section.folder}</BotCardLabel>
            <div className={cn(BOTS_THEME.card, "flex min-w-0 flex-col px-4 py-1")}>
              {section.files.map((path) => (
                <EnvironmentFileRow
                  key={path}
                  name={baseName(path)}
                  testId={`bot-env-file-${path}`}
                  onOpen={() => onOpen({ kind: "file", path, editable: group !== "tools" })}
                />
              ))}
            </div>
          </div>
        ))
      )}
      {environment?.truncated ? (
        <p className="px-1 text-xs text-muted-foreground">
          {gt`This folder is large, so only the first ${{ count: MAX_FILES }} files are listed.`}
        </p>
      ) : null}
    </EnvironmentPageShell>
  );
}

/**
 * One level of a folder the walk leaves out (runs, inbox), read when opened: newest folders first,
 * every file read-only.
 */
export function EnvironmentFolderPage({
  bot,
  path,
  onOpen,
  onBack,
}: {
  bot: Bot;
  path: string;
  onOpen: (page: EnvironmentPage) => void;
  onBack: () => void;
}): React.ReactElement {
  const gt = useGT();
  const safe = isSafeBotPath(path);
  const query = useEnvironmentQuery(
    safe
      ? projectEnvironment.listEntries({
          environmentId: bot.project.environmentId,
          input: { cwd: bot.project.workspaceRoot, directoryPath: path },
        })
      : null,
  );
  const listed = (query.data?.entries ?? []).filter(
    (entry) => isSafeBotPath(entry.path) && parentFolder(entry.path) === path,
  );
  const folders = listed
    .filter((entry) => entry.kind === "directory")
    .map((entry) => entry.path)
    .toSorted((left, right) => right.localeCompare(left));
  const files = listed
    .filter((entry) => entry.kind === "file")
    .map((entry) => entry.path)
    .toSorted((left, right) => left.localeCompare(right));
  const rows = [...folders, ...files];
  const shown = rows.slice(0, MAX_FOLDER_ROWS);

  return (
    <EnvironmentPageShell title={`${path}/`} subtitle={gt`Read only`} onBack={onBack}>
      {!safe ? null : query.error && !query.data ? (
        <div className={cn(BOTS_THEME.card, "px-4 py-4")}>
          <p role="alert" className="text-sm text-destructive-foreground">
            {query.error}
          </p>
        </div>
      ) : !query.data ? (
        <LoadingCard />
      ) : rows.length === 0 ? (
        <div className={cn(BOTS_THEME.card, "px-4 py-4 text-sm text-muted-foreground")}>
          <T>Nothing here yet.</T>
        </div>
      ) : (
        <div className={cn(BOTS_THEME.card, "flex min-w-0 flex-col px-4 py-1")}>
          {shown.map((entryPath) => {
            const folder = folders.includes(entryPath);
            return (
              <EnvironmentFileRow
                key={entryPath}
                name={baseName(entryPath)}
                folder={folder}
                testId={`bot-env-file-${entryPath}`}
                onOpen={() =>
                  onOpen(
                    folder
                      ? { kind: "folder", path: entryPath }
                      : { kind: "file", path: entryPath, editable: false },
                  )
                }
              />
            );
          })}
        </div>
      )}
      {rows.length > shown.length ? (
        <p className="px-1 text-xs text-muted-foreground">
          {gt`Showing the first ${{ shown: MAX_FOLDER_ROWS }} of ${{ total: rows.length }}.`}
        </p>
      ) : null}
    </EnvironmentPageShell>
  );
}

export function LoadingCard(): React.ReactElement {
  return (
    <div className={cn(BOTS_THEME.card, "px-4 py-4")}>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        <T>Loading…</T>
      </p>
    </div>
  );
}
