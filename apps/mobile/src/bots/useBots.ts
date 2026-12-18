import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { type EnvironmentId, type ThreadId } from "@t3tools/contracts";
import { isNetworkPath } from "@t3tools/shared/path";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import { orchestrationEnvironment } from "../state/orchestration";
import { environmentProjects, projectEnvironment } from "../state/projects";
import { environmentShell } from "../state/shell";
import { environmentThreadShells, olderSettledThreads } from "../state/threads";
import { decodeBotManifest, type BotManifest } from "@t3tools/client-runtime/bots/manifest";
import {
  BOT_MANIFEST_PATH,
  buildBots,
  findBotChat,
  sortBots,
  type Bot,
  type BotCandidate,
  type ThreadLookup,
} from "@t3tools/client-runtime/bots/roster";

import {
  projectManifestReadKey,
  offShellRows,
  olderSettledTargets,
  olderSettledSearchInput,
  type OlderSettledChatTarget,
} from "./botsData.logic";

interface ManifestRead {
  readonly manifest: BotManifest | null;
  readonly pending: boolean;
  /** The latest read failed; `manifest` is the last one that loaded, if any. */
  readonly failed: boolean;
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

const manifestReadAtom = Atom.family((project: EnvironmentProject) => {
  const query = projectEnvironment.readFile({
    environmentId: project.environmentId,
    input: { cwd: project.workspaceRoot, relativePath: BOT_MANIFEST_PATH, allowMissing: true },
  });
  return Atom.make((get): ManifestRead => {
    const detail = projectManifestReadKey(
      project,
      (environmentId, path) => get(manifestWritesAtom(JSON.stringify([environmentId, path]))).count,
    );
    const result = get(revisionedQuery(query, project.updatedAt, { detail }));
    const failed = AsyncResult.isFailure(result) && !result.waiting;
    const file = AsyncResult.getOrElse(result, () => null);
    if (file === null) return { manifest: null, pending: !failed, failed };
    // A read stops at the server's size limit, and a prefix can decode where the whole file does not.
    const readable = file.exists !== false && !file.truncated;
    return { manifest: readable ? decodeBotManifest(file.contents) : null, pending: false, failed };
  }).pipe(Atom.withLabel("bots:manifest"));
});

const projectsWithReadsAtom = Atom.make((get) => {
  const projects = get(environmentProjects.projectsAtom);
  const reads = projects.map((project) => get(manifestReadAtom(project)));
  return { projects, reads };
});

const lookupStatus = (result: AsyncResult.AsyncResult<unknown, unknown>): ThreadLookup["status"] =>
  result.waiting || AsyncResult.isInitial(result)
    ? "pending"
    : AsyncResult.isFailure(result)
      ? "failed"
      : "loaded";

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
        threads: offShellRows(threads, () =>
          get(environmentThreadShells.environmentThreadRefsAtom(environmentId)),
        ),
        status: lookupStatus(result),
      };
    }),
  ).pipe(Atom.withLabel("bots:archived-threads")),
);

const archivedThreadsAtom = (environmentIds: ReadonlyArray<EnvironmentId>) =>
  archivedThreadsFamily(JSON.stringify([...new Set(environmentIds)].sort()));

const NO_REMOVALS: ReadonlyMap<ThreadId, number> = new Map();

const olderSettledChatFamily = Atom.family((key: string) => {
  const { environmentId, projectId, title } = JSON.parse(key) as OlderSettledChatTarget;
  return Atom.make((get): ThreadLookup => {
    const older = get(olderSettledThreads.olderSettledAtom(environmentId));
    // Null: the shell keeps every settled thread. A zero count: it left none of this project's out.
    if (older === null || (older.counts.get(projectId) ?? 0) === 0) {
      return { environmentId, projectId, threads: [], status: "loaded" };
    }
    const result = get(
      olderSettledThreads.searchAtom(
        environmentId,
        olderSettledSearchInput(projectId, title, older.before),
      ),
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
      threads: offShellRows(threads, () =>
        get(environmentThreadShells.environmentThreadRefsAtom(environmentId)),
      ),
      status: lookupStatus(result),
    };
  }).pipe(Atom.withLabel(`bots:older-settled-chat:${key}`));
});

const olderSettledChatsFamily = Atom.family((keys: string) =>
  Atom.make((get) =>
    (JSON.parse(keys) as string[]).map((key) => get(olderSettledChatFamily(key))),
  ).pipe(Atom.withLabel("bots:older-settled-chats")),
);

export interface BotsState {
  readonly bots: ReadonlyArray<Bot>;
  /** Some project's `.bot/bot.json`, or a lookup that may hold a Bot Chat, has not loaded yet. */
  readonly isPending: boolean;
  /** Some project's `.bot/bot.json` could not be read, so a bot may be missing or out of date. */
  readonly hasFailedReads: boolean;
}

/** Every project in every connected environment with a valid `.bot/bot.json`, latest activity first. */
export function useBots(): BotsState {
  const { projects, reads } = useAtomValue(projectsWithReadsAtom);
  const candidates: BotCandidate[] = [];
  projects.forEach((project, index) => {
    const manifest = reads[index]?.manifest;
    if (manifest) candidates.push({ project, manifest });
  });
  const shells = useAtomValue(
    environmentThreadShells.threadShellsForProjectRefsAtom(
      candidates.map(({ project }) => ({
        environmentId: project.environmentId,
        projectId: project.id,
      })),
    ),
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
    olderSettledChatsFamily(
      JSON.stringify(
        olderSettledTargets(candidates, shells, archives).map((target) => JSON.stringify(target)),
      ),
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
