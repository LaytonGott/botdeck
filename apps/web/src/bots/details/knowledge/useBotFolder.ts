import { RegistryContext } from "@effect/atom-react";
import {
  executeAtomQuery,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { useContext } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";

import { isSafeBotPath } from "../environment/botEnvironment";
import { skillReadFile } from "../skills/skillRpc";
import type { BotFolder } from "./botSkills";

export interface BotFolderPlace {
  readonly environmentId: EnvironmentId;
  readonly workspaceRoot: string;
}

type Registry = Parameters<typeof runAtomCommand>[0];
const quiet = { reportFailure: false, reportDefect: false } as const;

/** Uncached reads, writes and one-level listings inside one bot's folder. */
export function makeBotFolder(registry: Registry, place: BotFolderPlace): BotFolder {
  const { environmentId, workspaceRoot: cwd } = place;
  return {
    queueKey: `${environmentId}\n${cwd}`,
    read: async (relativePath) => {
      if (!isSafeBotPath(relativePath)) return { ok: false, reason: "unreadable" };
      const result = await runAtomCommand(
        registry,
        skillReadFile,
        { environmentId, input: { cwd, relativePath, allowMissing: true } },
        quiet,
      );
      if (result._tag === "Failure") {
        const failure = squashAtomCommandFailure(result) as { failure?: unknown } | null;
        return { ok: false, reason: failure?.failure === "binary_file" ? "binary" : "unreadable" };
      }
      if (result.value.truncated) return { ok: false, reason: "too-large" };
      return { ok: true, exists: result.value.exists !== false, text: result.value.contents };
    },
    write: async (relativePath, contents) => {
      if (!isSafeBotPath(relativePath)) return false;
      const result = await runAtomCommand(
        registry,
        projectEnvironment.writeFile,
        { environmentId, input: { cwd, relativePath, contents } },
        quiet,
      );
      return result._tag === "Success";
    },
    listEntries: async (relativePath) => {
      if (!isSafeBotPath(relativePath)) return null;
      const result = await executeAtomQuery(
        registry,
        projectEnvironment.listEntries({
          environmentId,
          input: { cwd, directoryPath: relativePath },
        }),
        { ...quiet, refresh: true },
      );
      return result._tag === "Failure" || result.value.truncated ? null : result.value.entries;
    },
    // Read with the folder as the root, the server marks a file whose links lead out of it.
    isInFolder: async (folder, path) => {
      if (!isSafeBotPath(`${folder}/${path}`)) return false;
      const result = await runAtomCommand(
        registry,
        skillReadFile,
        {
          environmentId,
          input: { cwd: `${cwd}/${folder}`, relativePath: path, allowMissing: true },
        },
        quiet,
      );
      return result._tag === "Success" && result.value.exists !== false && !result.value.readOnly;
    },
  };
}

/** Opens bot folders with the app's connections. */
export function useBotFolderFactory(): (place: BotFolderPlace) => BotFolder {
  const registry = useContext(RegistryContext);
  return (place) => makeBotFolder(registry, place);
}

/** Tells every view of the bot's AGENTS.md to read it again after a write. */
export function refreshAgentsFile(place: BotFolderPlace): void {
  appAtomRegistry.refresh(
    projectEnvironment.readFile({
      environmentId: place.environmentId,
      input: { cwd: place.workspaceRoot, relativePath: "AGENTS.md", allowMissing: true },
    }),
  );
}
