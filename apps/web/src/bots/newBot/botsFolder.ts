import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export const BOTS_FOLDER_STORAGE_KEY = "bots:botsFolder";
export const DEFAULT_BOTS_FOLDER = "~/Bots";

export function useBotsFolder(): [string, (next: string) => void] {
  return useLocalStorage(BOTS_FOLDER_STORAGE_KEY, DEFAULT_BOTS_FOLDER, Schema.String);
}

export function botFolderPath(botsFolder: string, handle: string): string {
  const separator = /^(?:[a-z]:\\|\\\\)/i.test(botsFolder) ? "\\" : "/";
  return `${botsFolder.replace(/[\\/]+$/, "")}${separator}${handle}`;
}
