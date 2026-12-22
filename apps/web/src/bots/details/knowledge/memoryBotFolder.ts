import { fillTemplate } from "../../botTemplate";
import type { BotFolder } from "./botSkills";
import type { BotFolderPlace } from "./useBotFolder";

export type MemoryBotFolder = BotFolder & { readonly files: Map<string, string> };

/** A bot folder held in a map of path to text, for tests: what a write leaves is what a read sees. */
export function memoryBotFolder(
  key: string,
  initial: Record<string, string> = {},
): MemoryBotFolder {
  const files = new Map(Object.entries(initial));
  return {
    files,
    queueKey: key,
    read: async (path) => {
      const text = files.get(path);
      return { ok: true, exists: text !== undefined, text: text ?? "" };
    },
    write: async (path, contents) => {
      files.set(path, contents);
      return true;
    },
    listEntries: async (path) => {
      const prefix = `${path}/`;
      const names = new Map<string, "file" | "directory">();
      for (const file of files.keys()) {
        if (!file.startsWith(prefix)) continue;
        const rest = file.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash > 0) names.set(prefix + rest.slice(0, slash), "directory");
        else names.set(file, "file");
      }
      return names.size === 0 ? null : [...names].map(([path, kind]) => ({ path, kind }));
    },
    isInFolder: async (folder, path) => files.has(`${folder}/${path}`),
  };
}

const folders = new Map<string, MemoryBotFolder>();

/** The test folder for a bot's root, made from the bot template on first use. */
export function memoryFolderAt(
  workspaceRoot: string,
  seed?: Record<string, string>,
): MemoryBotFolder {
  let folder = folders.get(workspaceRoot);
  if (!folder || seed) {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- test seed for a bot's files, not shown copy
    const template = fillTemplate({ name: "Bot", title: "Helper", createdAt: "2026-12-18" });
    folder = memoryBotFolder(workspaceRoot, seed ?? template);
    folders.set(workspaceRoot, folder);
  }
  return folder;
}

export function resetMemoryFolders(): void {
  folders.clear();
}

/** Stands in for `useBotFolder` in browser tests: every bot's folder lives in memory. */
export function memoryBotFolderModule() {
  return {
    makeBotFolder: (_registry: unknown, place: BotFolderPlace) =>
      memoryFolderAt(place.workspaceRoot),
    useBotFolderFactory: () => (place: BotFolderPlace) => memoryFolderAt(place.workspaceRoot),
    refreshAgentsFile: () => {},
  };
}
