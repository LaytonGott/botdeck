import type {
  EnvironmentId,
  ModelSelection,
  ProjectId,
  ScopedProjectRef,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";

import { botChatTitle, type BotAvatarSpec } from "../botManifest";
import { BOT_MANIFEST_PATH } from "../botRoster";
import { fillTemplate, toHandle } from "../botTemplate";
import type { BotFolder } from "../details/knowledge/botSkills";
import { copySkillPackage, type SkillPackage } from "../details/knowledge/skillPackages";
import { isValidSkillName } from "../details/skills/skillChecks";
import type { BotFormValues } from "./botFormValues";
import { botFolderPath } from "./botsFolder";

function firstMessage(owner: string) {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Agent prompts stay in English.
  return `You were just created. Read AGENTS.md and MEMORY.md, then introduce yourself to ${owner || "your person"} in two sentences: who you are and what you can do for them.`;
}

export const BOT_FIRST_MESSAGE = firstMessage("");

/** The new bot's files before they are written, read and written as its folder will be. */
function stagedFolder(files: Record<string, string>, workspaceRoot: string): BotFolder {
  return {
    queueKey: `new-bot\n${workspaceRoot}`,
    read: async (path) => ({
      ok: true,
      exists: Object.hasOwn(files, path),
      text: files[path] ?? "",
    }),
    write: async (path, contents) => {
      files[path] = contents;
      return true;
    },
    listEntries: async () => null,
    isInFolder: async () => false,
  };
}

export interface CreateBotDeps {
  readonly owner?: string;
  pathExists(environmentId: EnvironmentId, path: string): Promise<boolean>;
  createProject(input: {
    environmentId: EnvironmentId;
    title: string;
    workspaceRoot: string;
    defaultModelSelection: ModelSelection;
  }): Promise<{ projectId: ProjectId; workspaceRoot: string }>;
  writeFile(input: {
    environmentId: EnvironmentId;
    cwd: string;
    relativePath: string;
    contents: string;
  }): Promise<void>;
  startChat(input: {
    environmentId: EnvironmentId;
    projectId: ProjectId;
    title: string;
    text: string;
    modelSelection: ModelSelection;
    runtimeMode: "full-access";
  }): Promise<{ threadId: ThreadId }>;
  now(): string;
  /**
   * The skills the user chose for every new bot, beyond the template's, each read whole from the bot
   * it was chosen in. A failed read gives none rather than stopping the new bot.
   */
  newBotSkills?(environmentId: EnvironmentId): Promise<readonly SkillPackage[]>;
}

interface CreatedProject {
  readonly ref: ScopedProjectRef;
  readonly workspaceRoot: string;
  readonly skipWriteFiles?: boolean;
}

export interface CreateBotOptions {
  /** Override the handle derived from `values.name` (e.g. `main-2`). */
  readonly handle?: string;
  /**
   * When the target folder already exists and holds `BOT_MANIFEST_PATH`, add it as a project
   * without overwriting its files or memory.
   */
  readonly allowExistingManifest?: boolean;
  /** The face picked in New Bot, written into the first manifest. */
  readonly avatar?: BotAvatarSpec;
  /**
   * Changes the new bot's files before they are written, such as a template's documents. It runs
   * after the bot's own skills are in place, so a skill it adds cannot take one of their names.
   */
  readonly customizeFiles?: (files: Record<string, string>, folder: BotFolder) => Promise<void>;
  /** The first chat's opening message, in place of the usual introduction. */
  readonly firstMessage?: string;
}

export type CreateBotStep = "check-folder" | "create-project" | "write-files" | "start-chat";
export type CreateBotResult =
  | {
      readonly ok: true;
      readonly ref: ScopedProjectRef;
      readonly chatRef: ScopedThreadRef;
      readonly handle: string;
    }
  | {
      readonly ok: false;
      readonly step: "check-folder" | "create-project";
      readonly reason: "folder-exists" | "failed";
      readonly message: string;
      readonly ref: null;
      readonly workspaceRoot: null;
    }
  | (CreatedProject & {
      readonly ok: false;
      readonly step: "write-files" | "start-chat";
      readonly reason: "failed";
      readonly message: string;
    });

export function createBot(
  deps: CreateBotDeps,
  values: BotFormValues,
  botsFolder: string,
  options?: CreateBotOptions,
): Promise<CreateBotResult> {
  return createOrResume(deps, values, botsFolder, null, options);
}

export function resumeCreateBot(
  deps: CreateBotDeps,
  values: BotFormValues,
  botsFolder: string,
  existing: CreatedProject,
  options?: CreateBotOptions,
): Promise<CreateBotResult> {
  return createOrResume(deps, values, botsFolder, existing, options);
}

function manifestPathIn(folderPath: string): string {
  return BOT_MANIFEST_PATH.split("/").reduce(botFolderPath, folderPath);
}

async function createOrResume(
  deps: CreateBotDeps,
  values: BotFormValues,
  botsFolder: string,
  existing: CreatedProject | null,
  options?: CreateBotOptions,
): Promise<CreateBotResult> {
  const { name, title, description, rules, modelSelection, environmentId } = values;
  let project = existing;
  let handle: string;
  let skipWriteFiles = existing?.skipWriteFiles === true;
  let setupStep: "check-folder" | "create-project" = "check-folder";
  try {
    if (!modelSelection || !environmentId) throw new Error("Missing model or environment");
    if (project && project.ref.environmentId !== environmentId) {
      throw new Error("Project environment mismatch");
    }
    handle = options?.handle ?? toHandle(name);
    if (!project) {
      const path = botFolderPath(botsFolder, handle);
      if (await deps.pathExists(environmentId, path)) {
        const canReuse =
          options?.allowExistingManifest === true &&
          (await deps.pathExists(environmentId, manifestPathIn(path)));
        if (!canReuse) {
          return {
            ok: false,
            step: setupStep,
            reason: "folder-exists",
            message: path,
            ref: null,
            workspaceRoot: null,
          };
        }
        skipWriteFiles = true;
      }
      setupStep = "create-project";
      const { projectId, workspaceRoot } = await deps.createProject({
        environmentId,
        title: name,
        workspaceRoot: path,
        defaultModelSelection: modelSelection,
      });
      project = { ref: { environmentId, projectId }, workspaceRoot };
    }
  } catch (error) {
    return {
      ok: false,
      step: setupStep,
      reason: "failed",
      message: error instanceof Error ? error.message : String(error),
      ref: null,
      workspaceRoot: null,
    };
  }

  let step: "write-files" | "start-chat" = skipWriteFiles ? "start-chat" : "write-files";
  try {
    if (!skipWriteFiles) {
      const files = fillTemplate({
        owner: deps.owner ?? "",
        name,
        handle,
        title,
        description,
        rules,
        provider: modelSelection.instanceId,
        model: modelSelection.model,
        createdAt: deps.now(),
        ...(options?.avatar ? { avatar: options.avatar } : {}),
      });
      const extraSkills = deps.newBotSkills
        ? await deps.newBotSkills(environmentId).catch(() => [])
        : [];
      const staged = stagedFolder(files, project.workspaceRoot);
      for (const skill of extraSkills) {
        // The template's own skills, such as bot-protocol, stay as the template has them; a skill
        // that cannot be copied is left out rather than stopping the new bot.
        if (!isValidSkillName(skill.name)) continue;
        await copySkillPackage(staged, skill).catch(() => undefined);
      }
      await options?.customizeFiles?.(files, staged);
      // Writing the manifest last keeps partial templates out of the roster.
      const entries = Object.entries(files).sort(
        ([a], [b]) => Number(a === BOT_MANIFEST_PATH) - Number(b === BOT_MANIFEST_PATH),
      );
      for (const [relativePath, contents] of entries) {
        await deps.writeFile({ environmentId, cwd: project.workspaceRoot, relativePath, contents });
      }
    }
    // The CLI also runs git init here. The client has no RPC for it.
    step = "start-chat";
    const { threadId } = await deps.startChat({
      ...project.ref,
      text: options?.firstMessage ?? firstMessage(deps.owner ?? ""),
      runtimeMode: "full-access",
      title: botChatTitle(handle),
      modelSelection,
    });
    return { ok: true, ref: project.ref, chatRef: { environmentId, threadId }, handle };
  } catch (error) {
    return {
      ok: false,
      step,
      reason: "failed",
      message: error instanceof Error ? error.message : String(error),
      ref: project.ref,
      workspaceRoot: project.workspaceRoot,
      ...(skipWriteFiles ? { skipWriteFiles: true } : {}),
    };
  }
}
