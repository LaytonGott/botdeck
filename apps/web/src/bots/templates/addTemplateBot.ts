import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";

import { toHandle } from "../botTemplate";
import { roleFromJob } from "../newBot/botFormValues";
import { addBotSkill, type BotFolder } from "../details/knowledge/botSkills";
import {
  createBot,
  resumeCreateBot,
  type CreateBotDeps,
  type CreateBotResult,
} from "../newBot/createBot";
import type { SharedTemplate } from "./template";

/** The template's name as a handle, with -2, -3… when that one is taken. */
export function freeHandle(name: string, taken: ReadonlyArray<string>): string {
  let base: string;
  try {
    base = toHandle(name);
  } catch {
    base = "bot";
  }
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) {
    const handle = `${base.slice(0, 28)}-${n}`;
    if (!taken.includes(handle)) return handle;
  }
}

/** The new bot's opening message: it meets its new owner instead of reporting for duty. */
function templateFirstMessage(name: string): string {
  const shown = name.replace(/["`\r\n]/g, "");
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Agent prompts stay in English.
  return `You were just added from the "${shown}" bot template, and you are meeting your new owner for the first time. Read AGENTS.md and MEMORY.md. Don't run commands, change files or use apps in this chat: say hi in one sentence, ask what to call them, and ask for the details you need to start your job. Ask about any apps listed in AGENTS.md that they should link.`;
}

/**
 * Puts the template's documents into a new bot's default files. Skills go in through the same path
 * as a skill written in the app, so one whose name is already taken is left out.
 */
async function applyTemplateFiles(
  files: Record<string, string>,
  folder: BotFolder,
  shared: SharedTemplate,
): Promise<void> {
  const sections = ["## Your job (from a shared template)", shared.instructions];
  if (shared.routines.length > 0) {
    sections.push(
      "## Routines to offer\n\nThese came with the template and are not scheduled. Offer to set them up once you know your person.\n\n" +
        shared.routines
          .map((routine) => `- **${routine.name}** (${routine.schedule}): ${routine.prompt}`)
          .join("\n"),
    );
  }
  if (shared.template.includes.apps.length > 0) {
    sections.push(
      "## Apps to link\n\n" + shared.template.includes.apps.map((app) => `- ${app}`).join("\n"),
    );
  }
  const agents = `${(files["AGENTS.md"] ?? "").trimEnd()}\n\n${sections.join("\n\n")}\n`;
  files["AGENTS.md"] = agents;
  files["GEMINI.md"] = agents;
  if (shared.memories.length > 0) {
    files["MEMORY.md"] =
      `${(files["MEMORY.md"] ?? "").trimEnd()}\n\n${shared.memories.map((line) => `- ${line}`).join("\n")}\n`;
  }
  const skills = new Map<string, { path: string; text: string }[]>();
  for (const [path, text] of Object.entries(shared.skillFiles)) {
    const [name = "", ...rest] = path.split("/");
    skills.set(name, [...(skills.get(name) ?? []), { path: rest.join("/"), text }]);
  }
  for (const [name, skillFiles] of skills) {
    const skillMd = skillFiles.find((file) => file.path === "SKILL.md");
    if (!skillMd) continue;
    const companions = skillFiles.filter((file) => file !== skillMd);
    await addBotSkill(folder, name, skillMd.text, companions).catch(() => undefined);
  }
}

/** How many taken folders to step past before giving up. */
const MAX_FOLDER_TRIES = 50;

/** A result with the handle it was for, so a half-made bot can be finished under the same one. */
export type AddTemplateBotResult = CreateBotResult & { readonly handle: string };

/**
 * Makes an independent bot from a downloaded template through the usual create path: its own
 * folder, its files written once, and a first chat that asks the new owner who they are. Given an
 * earlier `unfinished` result and the same `deps`, it goes on with that bot instead.
 */
export async function addTemplateBot(
  deps: CreateBotDeps,
  shared: SharedTemplate,
  target: { readonly environmentId: EnvironmentId; readonly modelSelection: ModelSelection },
  botsFolder: string,
  takenHandles: ReadonlyArray<string>,
  unfinished: AddTemplateBotResult | null = null,
): Promise<AddTemplateBotResult> {
  const { name, description, avatar } = shared.template;
  const values = {
    name,
    title: roleFromJob(description) || name,
    description,
    rules: "",
    ...target,
  };
  const optionsFor = (handle: string) => ({
    handle,
    avatar,
    customizeFiles: (files: Record<string, string>, folder: BotFolder) =>
      applyTemplateFiles(files, folder, shared),
    firstMessage: templateFirstMessage(name),
  });
  if (unfinished?.ok === false && unfinished.ref) {
    const { handle } = unfinished;
    const result = await resumeCreateBot(deps, values, botsFolder, unfinished, optionsFor(handle));
    return { ...result, handle };
  }
  const taken = [...takenHandles];
  let handle = unfinished?.handle ?? freeHandle(name, taken);
  for (let tries = 1; ; tries++) {
    const result = await createBot(deps, values, botsFolder, optionsFor(handle));
    // A folder can exist without a bot in the roster; try the next handle.
    if (result.ok || result.reason !== "folder-exists" || tries >= MAX_FOLDER_TRIES)
      return { ...result, handle };
    taken.push(handle);
    handle = freeHandle(name, taken);
  }
}
