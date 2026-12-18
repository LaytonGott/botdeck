import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import {
  THREAD_SEARCH_QUERY_MAX_LENGTH,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type ScopedProjectRef,
  type ThreadId,
} from "@t3tools/contracts";
import { isNetworkPath, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { useContext } from "react";

import { orchestrationEnvironment } from "~/state/orchestration";
import { projectEnvironment } from "~/state/projects";
import { environmentShell, useEnvironmentShellStatus } from "~/state/shell";
import { environmentThreadShells, olderSettledThreads } from "~/state/threads";
import { environmentUnreachableAtom, useEnvironmentPresentation } from "~/state/presentation";
import { useProject, useProjects, useThreadShellsForProjectRefs } from "~/state/entities";

import { botChatTitle, decodeBotManifest, type BotManifest } from "./botManifest";
import {
  BOT_MANIFEST_PATH,
  buildBots,
  findBotChat,
  sortBots,
  type Bot,
  type BotCandidate,
  type ThreadLookup,
} from "./botRoster";

export interface ManifestRead {
  readonly manifest: BotManifest | null;
  readonly pending: boolean;
  /** The latest read failed; `manifest` is the last one that loaded, if any. */
  readonly failed: boolean;
}

interface ManifestTarget {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly revision: string;
}

interface ManifestWrites {
  readonly count: number;
  readonly settled: AsyncResult.AsyncResult<unknown, unknown> | null;
}

const NO_WRITES: ManifestWrites = { count: 0, settled: null };

const statValue = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  AsyncResult.getOrElse(result, () => null);

/** Counts writes to one manifest path, from the metadata refresh `projectsWriteFile` triggers. */
const manifestWritesAtom = Atom.family((key: string) => {
  const [environmentId, path] = JSON.parse(key) as [EnvironmentId, string];
  const metadata = projectEnvironment.fileMetadata({ environmentId, input: { path } });
  // The server answers null for every network path, so there null does not mean missing.
  const statable = !isNetworkPath(path);
  return Atom.make((get): ManifestWrites => {
    const previous = Option.getOrElse(get.self<ManifestWrites>(), () => NO_WRITES);
    const result = get(metadata);
    if (result.waiting || AsyncResult.isInitial(result)) return previous;
    if (previous.settled === null || result === previous.settled) {
      return { count: previous.count, settled: result };
    }
    // Every answer after a write counts, even one equal to the last (a same-length edit); a statable
    // path that is still missing is the metadata atom's own once-a-minute re-stat.
    const stillMissing =
      statable && statValue(previous.settled) === null && statValue(result) === null;
    return { count: stillMissing ? previous.count : previous.count + 1, settled: result };
  }).pipe(Atom.withLabel(`bots:manifest-writes:${key}`));
});

const manifestReadAtom = Atom.family((key: string) => {
  const { environmentId, cwd, revision } = JSON.parse(key) as ManifestTarget;
  const query = projectEnvironment.readFile({
    environmentId,
    input: { cwd, relativePath: BOT_MANIFEST_PATH, allowMissing: true },
  });
  const writes = manifestWritesAtom(
    JSON.stringify([environmentId, resolveWorkspaceFilePath(BOT_MANIFEST_PATH, cwd)]),
  );
  return Atom.make((get): ManifestRead => {
    // A new project revision or a write to the manifest refetches the cached read; else it is reused.
    const detail = String(get(writes).count);
    const result = get(revisionedQuery(query, revision, { detail }));
    const failed = AsyncResult.isFailure(result) && !result.waiting;
    const file = AsyncResult.getOrElse(result, () => null);
    if (file === null) return { manifest: null, pending: !failed, failed };
    // A read stops at the server's size limit, and a prefix can decode where the whole file does not.
    const readable = file.exists !== false && !file.truncated;
    return { manifest: readable ? decodeBotManifest(file.contents) : null, pending: false, failed };
  }).pipe(Atom.withLabel(`bots:manifest:${key}`));
});

const manifestTargetKey = (project: EnvironmentProject): string =>
  JSON.stringify({
    environmentId: project.environmentId,
    cwd: project.workspaceRoot,
    revision: project.updatedAt,
  } satisfies ManifestTarget);

const manifestReadsFamily = Atom.family((keys: string) =>
  Atom.make((get) => (JSON.parse(keys) as string[]).map((key) => get(manifestReadAtom(key)))).pipe(
    Atom.withLabel("bots:manifests"),
  ),
);

/** One read per project, in order; keyed by project revision so renders reuse cached reads. */
export function botManifestReadsAtom(
  projects: ReadonlyArray<EnvironmentProject>,
): Atom.Atom<ReadonlyArray<ManifestRead>> {
  return manifestReadsFamily(JSON.stringify(projects.map(manifestTargetKey)));
}

/** Only the linked project's shell and manifest can confirm that its bot is missing. */
export function useUnresolvedBotStatus(ref: ScopedProjectRef | null) {
  const environmentId = ref?.environmentId ?? null;
  const unreachable = useAtomValue(environmentUnreachableAtom(environmentId));
  const { presentation } = useEnvironmentPresentation(environmentId);
  const shell = useEnvironmentShellStatus(environmentId);
  const project = useProject(ref);
  const [read] = useAtomValue(botManifestReadsAtom(project ? [project] : []));
  const phase = presentation?.connection.phase;
  if (
    unreachable ||
    read?.failed ||
    phase === "available" ||
    phase === "offline" ||
    phase === "error" ||
    phase === "unsupported" ||
    phase === "reconnecting"
  )
    return "failed";
  if (phase !== "connected" || shell !== "live" || read?.pending) return "pending";
  return "missing";
}

const lookupStatus = (result: AsyncResult.AsyncResult<unknown, unknown>): ThreadLookup["status"] =>
  result.waiting || AsyncResult.isInitial(result)
    ? "pending"
    : AsyncResult.isFailure(result)
      ? "failed"
      : "loaded";

/**
 * Drops rows of threads that are live again, as after another client unarchived one: the live
 * shells hold them as they are now, renamed or moved to another project.
 */
function offShellRows(
  get: Atom.AtomContext,
  environmentId: EnvironmentId,
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  if (threads.length === 0) return threads;
  const live = new Set(
    get(environmentThreadShells.environmentThreadRefsAtom(environmentId)).map(
      (ref) => ref.threadId,
    ),
  );
  return threads.filter((thread) => !live.has(thread.id));
}

const archivedThreadsFamily = Atom.family((environmentIds: string) =>
  Atom.make((get) =>
    (JSON.parse(environmentIds) as EnvironmentId[]).map((environmentId): ThreadLookup => {
      // Read directly: `useArchivedThreadSnapshots` drops threads with hidden tags, which the live
      // shells keep, so an archived Bot Chat with one would read as no chat at all.
      const result = get(
        orchestrationEnvironment.archivedShellSnapshot({ environmentId, input: {} }),
      );
      const threads = AsyncResult.getOrElse(result, () => null)?.threads ?? [];
      return {
        environmentId,
        threads: offShellRows(get, environmentId, threads),
        status: lookupStatus(result),
      };
    }),
  ).pipe(Atom.withLabel("bots:archived-threads")),
);

const archivedThreadsAtom = (environmentIds: ReadonlyArray<EnvironmentId>) =>
  archivedThreadsFamily(JSON.stringify([...new Set(environmentIds)].toSorted()));

const NO_REMOVALS: ReadonlyMap<ThreadId, number> = new Map();

interface OlderSettledChatTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
}

const olderSettledChatSearchAtom = (
  { environmentId, projectId, title }: OlderSettledChatTarget,
  before: string,
) =>
  olderSettledThreads.searchAtom(environmentId, {
    query: title.slice(0, THREAD_SEARCH_QUERY_MAX_LENGTH).trim(),
    olderSettledBefore: before,
    projectIds: [projectId],
    titlesOnly: true,
  });

const olderSettledChatFamily = Atom.family((key: string) => {
  const { environmentId, projectId, title } = JSON.parse(key) as OlderSettledChatTarget;
  return Atom.make((get): ThreadLookup => {
    const older = get(olderSettledThreads.olderSettledAtom(environmentId));
    // Null: the shell keeps every settled thread. A zero count: it left none of this project's out.
    if (older === null || (older.counts.get(projectId) ?? 0) === 0) {
      return { environmentId, projectId, threads: [], status: "loaded" };
    }
    const result = get(
      olderSettledChatSearchAtom({ environmentId, projectId, title }, older.before),
    );
    const found = AsyncResult.getOrElse(result, () => null);
    // A thread the shell removed (deleted) after the search read it is gone, though not live.
    const removedAt =
      AsyncResult.getOrElse(get(environmentShell.stateAtom(environmentId)), () => null)
        ?.removedAt ?? NO_REMOVALS;
    const readAt = found?.snapshotSequence ?? 0;
    const threads = (found?.threads ?? []).filter(
      (thread) => (removedAt.get(thread.id) ?? -1) <= readAt,
    );
    return {
      environmentId,
      projectId,
      threads: offShellRows(get, environmentId, threads),
      status: lookupStatus(result),
    };
  }).pipe(Atom.withLabel(`bots:older-settled-chat:${key}`));
});

const olderSettledChatsFamily = Atom.family((keys: string) =>
  Atom.make((get) =>
    (JSON.parse(keys) as string[]).map((key) => get(olderSettledChatFamily(key))),
  ).pipe(Atom.withLabel("bots:older-settled-chats")),
);

/** Each bot's project searched for its Bot Chat among the older settled threads the shell omits. */
const olderSettledChatsAtom = (bots: ReadonlyArray<Bot>) =>
  olderSettledChatsFamily(
    JSON.stringify(
      bots.map((bot) =>
        JSON.stringify({
          environmentId: bot.ref.environmentId,
          projectId: bot.ref.projectId,
          title: botChatTitle(bot.manifest.handle),
        } satisfies OlderSettledChatTarget),
      ),
    ),
  );

/**
 * Reads a bot's Bot Chat lookups again: its environment's archived threads and the search among
 * older settled threads. Retry in the routines card and the missing-chat view share this.
 */
export function useRetryBotChatLookup(): (bot: Bot) => void {
  const registry = useContext(RegistryContext);
  return (bot) => {
    const { environmentId, projectId } = bot.ref;
    registry.refresh(orchestrationEnvironment.archivedShellSnapshot({ environmentId, input: {} }));
    const older = registry.get(olderSettledThreads.olderSettledAtom(environmentId));
    if (older === null) return;
    const search = olderSettledChatSearchAtom(
      { environmentId, projectId, title: botChatTitle(bot.manifest.handle) },
      older.before,
    );
    // The search is derived, and refreshing a derived atom reruns only its own read; its sources
    // hold the failed request, so refresh those.
    for (const source of registry.getNodes().get(search)?.parents ?? []) {
      registry.refresh(source.atom);
    }
  };
}

export interface BotsState {
  readonly bots: ReadonlyArray<Bot>;
  /** Some project's `.bot/bot.json`, or a lookup that may hold a Bot Chat, has not loaded yet. */
  readonly isPending: boolean;
  /** Some project's `.bot/bot.json` could not be read, so a bot may be missing or out of date. */
  readonly hasFailedReads: boolean;
}

/** Every project in every connected environment with a valid `.bot/bot.json`, latest activity first. */
export function useBots(): BotsState {
  const projects = useProjects();
  const reads = useAtomValue(botManifestReadsAtom(projects));
  const candidates: BotCandidate[] = [];
  projects.forEach((project, index) => {
    const manifest = reads[index]?.manifest;
    if (manifest) candidates.push({ project, manifest });
  });
  const shells = useThreadShellsForProjectRefs(
    candidates.map(({ project }) => ({
      environmentId: project.environmentId,
      projectId: project.id,
    })),
  );
  // An archived Bot Chat leaves the live shells; it is still the bot's chat.
  const archives = useAtomValue(
    archivedThreadsAtom(
      candidates
        .filter((candidate) => findBotChat(candidate, shells) === null)
        .map(({ project }) => project.environmentId),
    ),
  );
  // So does one that settled long ago, when the shell leaves older settled threads out.
  const olderSettled = useAtomValue(
    olderSettledChatsAtom(
      buildBots(candidates, shells, archives).filter((bot) => bot.chat === null),
    ),
  );
  const bots = sortBots(buildBots(candidates, shells, [...archives, ...olderSettled]));
  return {
    bots,
    isPending:
      reads.some((read) => read.pending) || bots.some((bot) => bot.chatLookup === "pending"),
    hasFailedReads: reads.some((read) => read.failed),
  };
}
