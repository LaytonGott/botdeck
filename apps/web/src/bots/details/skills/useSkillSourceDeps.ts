import { RegistryContext } from "@effect/atom-react";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useContext } from "react";

import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../../botRoster";
import { isSafeBotPath } from "../environment/botEnvironment";
import { makeBotFolder } from "../knowledge/useBotFolder";
import type { FileReadResult, SkillSourceDeps } from "./githubSkillSource";
import { SKILLS_RECORD_PATH } from "./skillInstall";
import { skillCloneRepository, skillReadFile } from "./skillRpc";
import type { SkillFolderDeps } from "./skillTamper";

export interface BotFileDeps {
  /** Adds and removes with the same key run one at a time. */
  readonly queueKey: string;
  /** Reads a file of the bot's folder; `exists: false` when it is not there. */
  readonly read: (relativePath: string) => Promise<FileReadResult>;
  /** Writes a file of the bot's folder; false when the path is unsafe or the write failed. */
  readonly write: (relativePath: string, contents: string) => Promise<boolean>;
}

function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const detail = (error as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail) return detail;
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return String(error);
}

function readFailure(error: unknown): FileReadResult {
  const failure =
    typeof error === "object" && error !== null ? (error as { failure?: unknown }).failure : null;
  return { ok: false, reason: failure === "binary_file" ? "binary" : "unreadable" };
}

/** GitHub's API, the clone and file reads, all on the bot's machine except the API call. */
export function useSkillSourceDeps(bot: Bot): SkillSourceDeps & SkillFolderDeps {
  const { environmentId, workspaceRoot } = bot.project;
  const registry = useContext(RegistryContext);
  const clone = useAtomCommand(skillCloneRepository, { reportFailure: false });
  const readFile = useAtomCommand(skillReadFile, { reportFailure: false });
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });

  const read = async (relativePath: string): Promise<FileReadResult> => {
    const target = {
      environmentId,
      input: { cwd: workspaceRoot, relativePath, allowMissing: true },
    };
    // skills.json is read through the query the Skills page shows, so every fresh read updates it.
    const result =
      relativePath === SKILLS_RECORD_PATH
        ? await executeAtomQuery(registry, projectEnvironment.readFile(target), {
            reportFailure: false,
            reportDefect: false,
            refresh: true,
          })
        : await readFile(target);
    if (result._tag === "Failure") return readFailure(squashAtomCommandFailure(result));
    if (result.value.truncated) return { ok: false, reason: "unreadable" };
    return {
      ok: true,
      exists: result.value.exists !== false,
      text: result.value.contents,
      ...(result.value.readOnly ? { readOnly: true } : {}),
    };
  };

  return {
    queueKey: `${environmentId}\n${workspaceRoot}`,
    fetchGitHub: async (path) => {
      try {
        const response = await fetch(`https://api.github.com/${path}`, {
          headers: { Accept: "application/vnd.github+json" },
        });
        if (!response.ok) return { ok: false, status: response.status };
        return { ok: true, json: await response.json() };
      } catch {
        return { ok: false, status: null };
      }
    },
    clone: async (remoteUrl, destinationPath) => {
      const result = await clone({ environmentId, input: { remoteUrl, destinationPath } });
      return result._tag === "Success" ? null : errorMessage(squashAtomCommandFailure(result));
    },
    // An absolute path: the cache sits outside the bot's folder, so `cwd` is only a valid anchor.
    readFile: read,
    // A file reached through a link out of the bot's folder is never read as the bot's own.
    read: async (relativePath) => {
      if (!isSafeBotPath(relativePath)) return { ok: false, reason: "unreadable" };
      const result = await read(relativePath);
      return result.ok && result.readOnly ? { ok: false, reason: "unreadable" } : result;
    },
    listEntries: (relativePath) =>
      makeBotFolder(registry, { environmentId, workspaceRoot }).listEntries(relativePath),
    // Read with the folder as the root, the server marks a file whose links lead out of it.
    isInFolder: async (folder, path) => {
      if (!isSafeBotPath(`${folder}/${path}`)) return false;
      const result = await readFile({
        environmentId,
        input: { cwd: `${workspaceRoot}/${folder}`, relativePath: path, allowMissing: true },
      });
      return result._tag === "Success" && result.value.exists !== false && !result.value.readOnly;
    },
    write: async (relativePath, contents) => {
      if (!isSafeBotPath(relativePath)) return false;
      const result = await writeFile({
        environmentId,
        input: { cwd: workspaceRoot, relativePath, contents },
      });
      return result._tag === "Success";
    },
  };
}
