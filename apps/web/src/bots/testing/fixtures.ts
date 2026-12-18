import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
} from "@t3tools/contracts";

import { makeThreadFixture } from "~/test-fixtures";
import { botChatTitle, type BotManifest } from "../botManifest";
import { buildBots, type Bot, type BotCandidate, type ThreadLookup } from "../botRoster";

const CREATED_AT = "2026-12-01T00:00:00.000Z";
const DEFAULT_ENVIRONMENT_ID = "env-1";

export function makeBotManifest(overrides: Partial<BotManifest> = {}): BotManifest {
  const handle = overrides.handle ?? "scout";
  return {
    version: 1,
    name: "Scout",
    handle,
    title: "Finds AI posts worth writing about",
    description: "",
    provider: "codex",
    model: "gpt-test",
    homeThreadTitle: botChatTitle(handle),
    createdAt: CREATED_AT,
    ...overrides,
  };
}

export function makeBotProject(overrides: Partial<EnvironmentProject> = {}): EnvironmentProject {
  return {
    environmentId: EnvironmentId.make(DEFAULT_ENVIRONMENT_ID),
    id: ProjectId.make("project-scout"),
    title: "Scout",
    workspaceRoot: "/home/u/Bots/scout",
    defaultModelSelection: null,
    scripts: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

export function makeBotChatShell(
  bot: { readonly project: EnvironmentProject; readonly manifest: BotManifest },
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: bot.project.environmentId,
    projectId: bot.project.id,
    id: ThreadId.make(`thread-${bot.manifest.handle}`),
    title: botChatTitle(bot.manifest.handle),
    updatedAt: CREATED_AT,
    ...overrides,
  });
}

export interface MakeBotOptions {
  readonly name?: string;
  readonly handle?: string;
  readonly title?: string;
  readonly environmentId?: string;
  readonly chat?: "idle" | "working" | "none" | "pending";
  readonly lastActivityAt?: string | null;
  readonly manifest?: Partial<BotManifest>;
  readonly shell?: Partial<EnvironmentThreadShell>;
}

export function makeBot(options: MakeBotOptions = {}): Bot {
  const handle = options.handle ?? options.manifest?.handle ?? "scout";
  const manifest = makeBotManifest({
    handle,
    ...(options.name === undefined ? {} : { name: options.name }),
    ...(options.title === undefined ? {} : { title: options.title }),
    ...options.manifest,
  });
  const environmentId = EnvironmentId.make(options.environmentId ?? DEFAULT_ENVIRONMENT_ID);
  const project = makeBotProject({
    environmentId,
    id: ProjectId.make(`project-${handle}`),
    title: manifest.name,
    workspaceRoot: `/home/u/Bots/${handle}`,
  });
  const candidate: BotCandidate = { project, manifest };
  const chat = options.chat ?? "idle";

  if (chat === "none" || chat === "pending") {
    // No lookups leaves the chat unconfirmed (`pending`); a loaded empty one confirms there is none.
    const lookups: ThreadLookup[] =
      chat === "none" ? [{ environmentId, threads: [], status: "loaded" }] : [];
    return buildBots([candidate], [], lookups)[0]!;
  }

  const activity =
    typeof options.lastActivityAt === "string"
      ? { updatedAt: options.lastActivityAt, latestUserMessageAt: options.lastActivityAt }
      : {};
  const shell = makeBotChatShell(candidate, {
    ...(chat === "working" ? { remoteWorking: true } : {}),
    ...activity,
    ...options.shell,
  });
  return buildBots([candidate], [shell], [])[0]!;
}

export function makeScheduledTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id: ScheduledTaskId.make("task-daily-recap"),
    title: "Daily recap",
    prompt: "[Routine: Daily recap] Write a 3-line recap.",
    enabled: true,
    schedule: { type: "fixed_time", timeOfDay: "21:00" },
    projectId: ProjectId.make("project-scout"),
    threadId: null,
    workspaceStrategy: { type: "root" },
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-test" },
    runtimeMode: "full-access",
    interactionMode: "default",
    createdBy: "user",
    creationSource: "web",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
    ...overrides,
  };
}
