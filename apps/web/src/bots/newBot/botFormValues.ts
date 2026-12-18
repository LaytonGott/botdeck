import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";

import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES, type BotAvatarSpec } from "../botManifest";
import { toHandle } from "../botTemplate";

export interface BotFormValues {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly rules: string;
  readonly modelSelection: ModelSelection | null;
  readonly environmentId: EnvironmentId | null;
}

export const EMPTY_BOT_FORM_VALUES: BotFormValues = {
  name: "",
  title: "",
  description: "",
  rules: "",
  modelSelection: null,
  environmentId: null,
};

export type BotFormError =
  | "name-required"
  | "name-no-handle"
  | "title-required"
  | "model-required"
  | "environment-required"
  | "handle-taken";

export function handlePreview(name: string): string | null {
  try {
    return toHandle(name);
  } catch {
    return null;
  }
}

export function validateBotForm(
  values: BotFormValues,
  existingHandles: ReadonlyArray<string>,
): BotFormError[] {
  const errors: BotFormError[] = [];
  const handle = handlePreview(values.name);
  if (!values.name.trim()) errors.push("name-required");
  else if (!handle) errors.push("name-no-handle");
  if (!values.title.trim()) errors.push("title-required");
  if (!values.modelSelection) errors.push("model-required");
  if (!values.environmentId) errors.push("environment-required");
  if (handle && existingHandles.includes(handle)) errors.push("handle-taken");
  return errors;
}

export const ROLE_MAX_LENGTH = 40;

/** The role shown under a new bot's name: the first sentence of its job, cut to fit. */
export function roleFromJob(job: string): string {
  // A sentence may wrap across lines; a blank line still ends the first paragraph.
  const paragraph = job.trim().split(/\n\s*\n/, 1)[0] ?? "";
  const text = paragraph.replace(/\s+/g, " ").trim();
  const sentence = (/^.*?(?:[.!?](?=\s|$)|[。！？])/u.exec(text)?.[0] ?? text)
    .replace(/[.。]+$/u, "")
    .trim();
  if (sentence.length <= ROLE_MAX_LENGTH) return sentence;
  // Cut at the last whole word when one ends past halfway, so the role reads cleanly.
  const space = sentence.slice(0, ROLE_MAX_LENGTH + 1).lastIndexOf(" ");
  const cut = space > ROLE_MAX_LENGTH / 2 ? space : ROLE_MAX_LENGTH;
  return sentence.slice(0, cut).replace(/[\s,;:-]+$/, "");
}

/** New Bot asks only for the job: it becomes the description, and the role is its first sentence. */
export function newBotValues(values: BotFormValues): BotFormValues {
  const description = values.description.trim();
  return { ...values, title: roleFromJob(description), description, rules: "" };
}

/** The job text a preset opens with, keeping the preset's role as its first sentence. */
export function jobFromPreset(preset: { readonly title: string; readonly description: string }) {
  const role = preset.title.trim();
  const rest = preset.description.trim();
  if (!role || !rest) return role || rest;
  return `${/[.!?]$/.test(role) ? role : `${role}.`} ${rest}`;
}

/** Clear is a deliberate pick in the picker, never a random starting face. */
const RANDOM_BOT_AVATAR_COLORS = BOT_AVATAR_COLORS.filter((color) => color !== "clear");

export function randomBotAvatar(random: () => number = Math.random): BotAvatarSpec {
  const pick = <A>(items: ReadonlyArray<A>) =>
    items[Math.min(items.length - 1, Math.floor(random() * items.length))]!;
  return { shape: pick(BOT_AVATAR_SHAPES), color: pick(RANDOM_BOT_AVATAR_COLORS) };
}
