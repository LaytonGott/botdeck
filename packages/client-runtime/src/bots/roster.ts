import {
  presentThreadShell,
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "../state/shell.ts";
import { isThreadWorking } from "../state/threadInbox.ts";
import { resolveThreadActivityTimestamp, toSortableTimestamp } from "../state/threadSort.ts";
import type {
  EnvironmentId,
  OrchestrationV2ThreadShell,
  ProjectId,
  ScopedProjectRef,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";

import { botChatTitle, type BotManifest } from "./manifest.ts";

export const BOT_MANIFEST_PATH = ".bot/bot.json";

export interface Bot {
  readonly ref: ScopedProjectRef;
  readonly project: EnvironmentProject;
  readonly manifest: BotManifest;
  readonly chat: EnvironmentThreadShell | null;
  readonly chatRef: ScopedThreadRef | null;
  /**
   * `resolved`: `chat` is final, so null means the bot has no Bot Chat. Otherwise `chat` is null
   * only because a lookup that may hold the chat is still loading or failed to load.
   */
  readonly chatLookup: BotChatLookup;
  readonly working: boolean;
  readonly lastActivityAt: string | null;
}

export type BotChatLookup = "resolved" | "pending" | "failed";

/**
 * Threads one read found outside the live shells: an environment's archive (with threads a hidden
 * tag keeps off the Archive screen), or a project's older settled threads, which the shell omits.
 */
export interface ThreadLookup {
  readonly environmentId: EnvironmentId;
  /** Set when the read covers only this project. */
  readonly projectId?: ProjectId;
  /** The last rows that loaded, kept while a newer read loads or after it fails. */
  readonly threads: ReadonlyArray<OrchestrationV2ThreadShell>;
  readonly status: "loaded" | "pending" | "failed";
}

/** Evaluate after matching both the live shells and the environment archive. */
export function needsOlderSettledLookup(bot: Pick<Bot, "chat">): boolean {
  return bot.chat === null;
}

/** Live ids cover the whole environment, including threads moved to another project. */
export function dropStaleArchiveRows(
  archived: ReadonlyArray<OrchestrationV2ThreadShell>,
  liveThreadIds: ReadonlySet<ThreadId>,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  return archived.filter((thread) => !liveThreadIds.has(thread.id));
}

/** The signal counts writes to this project's manifest. */
export function manifestRefreshKey(project: EnvironmentProject, fileChangeSignal: number): string {
  return JSON.stringify([
    project.environmentId,
    project.id,
    project.workspaceRoot,
    project.updatedAt,
    fileChangeSignal,
  ]);
}

export interface BotCandidate {
  readonly project: EnvironmentProject;
  readonly manifest: BotManifest;
}

/** The project's thread titled exactly `Bot Chat @<handle>`; the most active one if several are. */
export function findBotChat(
  candidate: BotCandidate,
  shells: ReadonlyArray<EnvironmentThreadShell>,
): EnvironmentThreadShell | null {
  const title = botChatTitle(candidate.manifest.handle);
  let found: EnvironmentThreadShell | null = null;
  for (const shell of shells) {
    if (!isBotChatOf(candidate, shell.environmentId, shell, title) || shell.deletedAt !== null) {
      continue;
    }
    if (found === null || activityMs(shell) > activityMs(found)) found = shell;
  }
  return found;
}

function isBotChatOf(
  candidate: BotCandidate,
  environmentId: EnvironmentId,
  thread: Pick<OrchestrationV2ThreadShell, "projectId" | "title">,
  title = botChatTitle(candidate.manifest.handle),
): boolean {
  return (
    environmentId === candidate.project.environmentId &&
    thread.projectId === candidate.project.id &&
    thread.title === title
  );
}

function activityMs(chat: EnvironmentThreadShell): number {
  return toSortableTimestamp(resolveThreadActivityTimestamp(chat) ?? undefined) ?? -Infinity;
}

/**
 * Each bot's live Bot Chat, else one its lookups found, else none. Archiving or settling long ago
 * takes a chat out of the live shells, so only loaded lookups without it confirm there is none.
 */
export function buildBots(
  candidates: ReadonlyArray<BotCandidate>,
  shells: ReadonlyArray<EnvironmentThreadShell>,
  lookups: ReadonlyArray<ThreadLookup>,
): Bot[] {
  return candidates.map((candidate) => {
    const { environmentId, id: projectId } = candidate.project;
    const own = lookups.filter(
      (lookup) =>
        lookup.environmentId === environmentId &&
        (lookup.projectId === undefined || lookup.projectId === projectId),
    );
    const chat =
      findBotChat(candidate, shells) ??
      findBotChat(
        candidate,
        own.flatMap((lookup) =>
          lookup.threads
            .filter((thread) => isBotChatOf(candidate, lookup.environmentId, thread))
            .map((thread) => presentThreadShell(lookup.environmentId, thread)),
        ),
      );
    return {
      ref: { environmentId, projectId },
      project: candidate.project,
      manifest: candidate.manifest,
      chat,
      chatRef: chat === null ? null : { environmentId: chat.environmentId, threadId: chat.id },
      chatLookup: chat === null ? lookupStatus(own) : "resolved",
      working: chat !== null && isThreadWorking(chat),
      lastActivityAt: chat === null ? null : resolveThreadActivityTimestamp(chat),
    };
  });
}

function lookupStatus(lookups: ReadonlyArray<ThreadLookup>): BotChatLookup {
  if (lookups.length === 0 || lookups.some((lookup) => lookup.status === "pending")) {
    return "pending";
  }
  return lookups.some((lookup) => lookup.status === "failed") ? "failed" : "resolved";
}

type SortableBot = Pick<Bot, "chat" | "lastActivityAt" | "manifest">;

/** Latest activity first; bots without a Bot Chat last; ties by name. */
export function sortBots<T extends SortableBot>(bots: ReadonlyArray<T>): T[] {
  return [...bots].sort((left, right) => {
    const leftHasChat = left.chat !== null;
    if (leftHasChat !== (right.chat !== null)) return leftHasChat ? -1 : 1;
    const activity =
      (toSortableTimestamp(right.lastActivityAt ?? undefined) ?? -Infinity) -
      (toSortableTimestamp(left.lastActivityAt ?? undefined) ?? -Infinity);
    if (activity !== 0 && !Number.isNaN(activity)) return activity;
    return left.manifest.name.localeCompare(right.manifest.name);
  });
}

/** Case-insensitive match on the bot's name, handle or role (`title`). */
export function searchBots<T extends Pick<Bot, "manifest">>(
  bots: ReadonlyArray<T>,
  query: string,
): ReadonlyArray<T> {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return bots;
  return bots.filter(({ manifest }) =>
    [manifest.name, manifest.handle, manifest.title].some((field) =>
      field.toLocaleLowerCase().includes(needle),
    ),
  );
}
