import type { Bot } from "../../botRoster";
import { parseFile, useBotFile } from "./XDraftCard";
import { ACCOUNT_KEY } from "./xDraftFence";

/** The file at a writer bot's folder root that turns the X draft features on. */
export const XWRITER_FILE = "xwriter.json";

export type XAccount = {
  readonly key: string;
  readonly name: string;
  readonly handle: string;
  readonly finishing: boolean;
  readonly writingMemory: boolean;
};
export type XWriterConfig = { readonly accounts: readonly XAccount[] };

function text(value: unknown) {
  return typeof value === "string" && value.trim() !== "" && value.length <= 80
    ? value.trim()
    : null;
}

function flag(value: unknown) {
  return value === undefined ? false : typeof value === "boolean" ? value : null;
}

/** The writer's accounts, or null for a missing or malformed file. */
export function parseXWriterConfig(raw: string | null): XWriterConfig | null {
  const file = parseFile<unknown>(raw);
  if (typeof file !== "object" || file === null || !("accounts" in file)) return null;
  const list = file.accounts;
  if (!Array.isArray(list) || list.length === 0 || list.length > 20) return null;
  const accounts: XAccount[] = [];
  for (const entry of list as unknown[]) {
    if (typeof entry !== "object" || entry === null) return null;
    const row = entry as Record<string, unknown>;
    const key = row.key;
    const name = text(row.name);
    const handle = text(row.handle);
    const finishing = flag(row.finishing);
    const writingMemory = flag(row.writingMemory);
    if (
      typeof key !== "string" ||
      !ACCOUNT_KEY.test(key) ||
      accounts.some((account) => account.key === key) ||
      name === null ||
      handle === null ||
      finishing === null ||
      writingMemory === null
    )
      return null;
    accounts.push({ key, name, handle, finishing, writingMemory });
  }
  return { accounts };
}

export function useXWriterConfig(bot: Bot): XWriterConfig | null {
  return parseXWriterConfig(
    useBotFile(bot.ref.environmentId, bot.project.workspaceRoot, XWRITER_FILE),
  );
}

export function xAccount(config: XWriterConfig | null, key: string): XAccount | undefined {
  return config?.accounts.find((account) => account.key === key);
}
