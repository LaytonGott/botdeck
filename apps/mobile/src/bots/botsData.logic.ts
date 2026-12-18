import { botChatTitle } from "@t3tools/client-runtime/bots/manifest";
import {
  BOT_MANIFEST_PATH,
  buildBots,
  dropStaleArchiveRows,
  manifestRefreshKey,
  needsOlderSettledLookup,
  type BotCandidate,
  type ThreadLookup,
} from "@t3tools/client-runtime/bots/roster";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  THREAD_SEARCH_QUERY_MAX_LENGTH,
  type EnvironmentId,
  type ProjectId,
  type ScopedThreadRef,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import { resolveWorkspaceFilePath } from "@t3tools/shared/path";

export function projectManifestReadKey(
  project: EnvironmentProject,
  writeCount: (environmentId: EnvironmentId, path: string) => number,
) {
  return manifestRefreshKey(
    project,
    writeCount(
      project.environmentId,
      resolveWorkspaceFilePath(BOT_MANIFEST_PATH, project.workspaceRoot),
    ),
  );
}

export function offShellRows(
  rows: ReadonlyArray<OrchestrationV2ThreadShell>,
  liveRefs: () => ReadonlyArray<ScopedThreadRef>,
) {
  return rows.length === 0
    ? rows
    : dropStaleArchiveRows(rows, new Set(liveRefs().map((ref) => ref.threadId)));
}

export interface OlderSettledChatTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
}

export function olderSettledTargets(
  candidates: ReadonlyArray<BotCandidate>,
  shells: ReadonlyArray<EnvironmentThreadShell>,
  archives: ReadonlyArray<ThreadLookup>,
): OlderSettledChatTarget[] {
  return buildBots(candidates, shells, archives)
    .filter(needsOlderSettledLookup)
    .map((bot) => ({ ...bot.ref, title: botChatTitle(bot.manifest.handle) }));
}

export function olderSettledSearchInput(projectId: ProjectId, title: string, before: string) {
  return {
    query: title.slice(0, THREAD_SEARCH_QUERY_MAX_LENGTH).trim(),
    olderSettledBefore: before,
    projectIds: [projectId],
    titlesOnly: true,
  };
}
