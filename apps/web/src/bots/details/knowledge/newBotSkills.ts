/**
 * The skills every new bot gets. Each is one choice the user made with "Give new bots this skill",
 * kept in this app's storage rather than in any bot's folder, since a bot or a repository could
 * write its own folder. A choice names the machine, the bot it copies from and a hash of what was
 * chosen, so a skill that changed since is not copied until it is chosen again.
 */

import * as Schema from "effect/Schema";

import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";

import type { BotFolderPlace } from "./useBotFolder";
import { type BotFolder, failed, type SkillChangeResult } from "./botSkills";
import {
  checkSkillCopy,
  readSkillPackage,
  type SkillPackage,
  skillPackageDigest,
} from "./skillPackages";

export const NEW_BOT_SKILLS_STORAGE_KEY = "t3code:bots:new-bot-skills:v1";

const NewBotSkillChoice = Schema.Struct({
  environmentId: Schema.String,
  /** The folder of the bot the skill is copied from. */
  source: Schema.String,
  name: Schema.String,
  digest: Schema.String,
});
export type NewBotSkillChoice = typeof NewBotSkillChoice.Type;
export const NewBotSkillChoices = Schema.Array(NewBotSkillChoice);

const NONE: readonly NewBotSkillChoice[] = [];

export function readNewBotSkillChoices(): readonly NewBotSkillChoice[] {
  return readLocalStorageValue(NEW_BOT_SKILLS_STORAGE_KEY, NONE, NewBotSkillChoices);
}

function updateChoices(
  change: (choices: readonly NewBotSkillChoice[]) => readonly NewBotSkillChoice[],
): void {
  writeLocalStorageValue(NEW_BOT_SKILLS_STORAGE_KEY, change, NONE, NewBotSkillChoices);
}

/** The list with `choice` in it: one copy source per skill name on each machine. */
export function withChoice(
  choices: readonly NewBotSkillChoice[],
  choice: NewBotSkillChoice,
): NewBotSkillChoice[] {
  return [
    ...choices.filter(
      (entry) => entry.environmentId !== choice.environmentId || entry.name !== choice.name,
    ),
    choice,
  ];
}

/** The list without the skill on that machine; with `source`, only when it copies from there. */
export function withoutChoice(
  choices: readonly NewBotSkillChoice[],
  target: { environmentId: string; name: string; source?: string },
): NewBotSkillChoice[] {
  return choices.filter(
    (entry) =>
      entry.environmentId !== target.environmentId ||
      entry.name !== target.name ||
      (target.source !== undefined && entry.source !== target.source),
  );
}

/** Turns "Give new bots this skill" on for this bot's copy of the skill, or off. */
export async function setNewBotSkill(
  folder: BotFolder,
  place: BotFolderPlace,
  name: string,
  on: boolean,
): Promise<SkillChangeResult> {
  const { environmentId, workspaceRoot: source } = place;
  if (!on) {
    updateChoices((choices) => withoutChoice(choices, { environmentId, name }));
    return { ok: true };
  }
  const read = await readSkillPackage(folder, name);
  if (!read.ok && read.error === "unsupported-files") return read;
  if (!read.ok) return failed(read.error === "missing" ? "read-failed" : read.error);
  // A skill new bots would get only in part is not offered to them at all.
  const whole = checkSkillCopy(read.skill);
  if (!whole.ok) return whole;
  const digest = skillPackageDigest(read.skill);
  updateChoices((choices) => withChoice(choices, { environmentId, source, name, digest }));
  return { ok: true };
}

/** Forgets the choice when the skill leaves the bot it was copied from. */
export function forgetNewBotSkill(place: BotFolderPlace, name: string): void {
  updateChoices((choices) =>
    withoutChoice(choices, {
      environmentId: place.environmentId,
      name,
      source: place.workspaceRoot,
    }),
  );
}

/** The chosen skill, read again from its bot; null when it is gone, changed or would arrive in part. */
async function chosenSkill(
  choice: NewBotSkillChoice,
  folder: BotFolder,
): Promise<SkillPackage | null> {
  const read = await readSkillPackage(folder, choice.name).catch(() => null);
  if (!read?.ok || skillPackageDigest(read.skill) !== choice.digest) return null;
  return checkSkillCopy(read.skill).ok ? read.skill : null;
}

/** Which of this bot's skills new bots get, as chosen and unchanged since. */
export async function chosenNamesIn(
  folder: BotFolder,
  place: BotFolderPlace,
  choices: readonly NewBotSkillChoice[],
): Promise<Set<string>> {
  const mine = choices.filter(
    (choice) =>
      choice.environmentId === place.environmentId && choice.source === place.workspaceRoot,
  );
  const found = await Promise.all(mine.map((choice) => chosenSkill(choice, folder)));
  return new Set(found.flatMap((skill) => (skill ? [skill.name] : [])));
}

/** The skills a new bot on this machine gets, each read whole from the bot it was chosen in. */
export async function skillsForNewBot(
  environmentId: string,
  choices: readonly NewBotSkillChoice[],
  open: (source: string) => BotFolder,
): Promise<SkillPackage[]> {
  const found = await Promise.all(
    choices
      .filter((choice) => choice.environmentId === environmentId)
      .map((choice) => chosenSkill(choice, open(choice.source))),
  );
  return found.filter((skill) => skill !== null);
}
