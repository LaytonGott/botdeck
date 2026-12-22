/** Changes the Knowledge tab makes to a bot's AGENTS.md and references folder. */

import { type BotFolder, inFolderQueue } from "./botSkills";
import { freeReferencePath, withReferenceAdded } from "./agentsLists";

export type AgentsChangeResult = "ok" | "changed" | "read-failed" | "write-failed";

/** The largest file the References card copies in; bigger files belong somewhere else. */
export const MAX_REFERENCE_BYTES = 1024 * 1024;

/**
 * A picked file's text, decoded strictly: a file that is not valid UTF-8 would otherwise be saved
 * with replacement characters in place of what it held.
 */
export async function referenceFileText(
  file: Blob,
): Promise<{ readonly text: string } | "binary" | "not-utf8"> {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return "not-utf8";
  }
  return text.includes("\u0000") ? "binary" : { text };
}

/**
 * Reads AGENTS.md fresh, applies `change` and writes it back, with GEMINI.md kept the same copy as
 * the edit form keeps it. `change` returns null when the file no longer has what it changes.
 */
export function changeAgentsFile(
  folder: BotFolder,
  change: (agents: string) => string | null,
): Promise<AgentsChangeResult> {
  return inFolderQueue(folder.queueKey, async () => {
    const read = await folder.read("AGENTS.md");
    if (!read.ok) return "read-failed";
    const next = change(read.exists ? read.text : "");
    if (next === null) return "changed";
    for (const path of ["AGENTS.md", "GEMINI.md"]) {
      if (!(await folder.write(path, next))) return "write-failed";
    }
    return "ok";
  });
}

/**
 * Copies a text file into the references folder under a free name, then lists it. A file there
 * that can't be read as text still holds its name; a read that failed outright stops the copy
 * before anything is written, so it can be tried again.
 */
export async function addReferenceFile(
  folder: BotFolder,
  file: { readonly name: string; readonly text: string },
  label: string,
): Promise<AgentsChangeResult | "names-unchecked"> {
  const path = await freeReferencePath(file.name, async (candidate) => {
    const read = await folder.read(candidate);
    if (read.ok) return read.exists;
    return read.reason === "unreadable" ? null : true;
  });
  if (path === null) return "names-unchecked";
  if (!(await folder.write(path, file.text))) return "write-failed";
  return changeAgentsFile(folder, (agents) => withReferenceAdded(agents, label, path));
}
