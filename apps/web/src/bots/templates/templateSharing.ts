import type {
  BotTemplateAudience,
  BotTemplateShareInput,
  BotTemplateShareResult,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { inFolderQueue, type BotFolder } from "../details/knowledge/botSkills";
import { exportTemplate, readTemplate, writeManifest, type Template } from "./template";

/** Runs one sharing step with the user's own GitHub CLI; rejects with a `BotTemplateShareError`. */
export type ShareTemplate = (input: BotTemplateShareInput) => Promise<BotTemplateShareResult>;

const GALLERY_CATEGORY = "general";
const templateLink = (gistId: string) => "https://laytongott.github.io/botdeck/t/#" + gistId;

/**
 * The new link could not be saved in the bot's folder. `withdrawn` says whether it was taken down
 * again; when it was not, `gistUrl` is where the user can delete it by hand.
 */
export class TemplateSaveError extends Schema.TaggedError<TemplateSaveError>()(
  "TemplateSaveError",
  { withdrawn: Schema.Boolean, gistUrl: Schema.String },
) {}

// Every view of one template (the chat card, the Share menu) follows what the last action saved.
const announced = new Map<string, Template>();
const listeners = new Set<() => void>();
const stateKey = (folder: BotFolder, id: string) => folder.queueKey + "\n" + id;
function announce(folder: BotFolder, template: Template) {
  announced.set(stateKey(folder, template.id), template);
  for (const listener of listeners) listener();
}
export function subscribeTemplates(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function announcedTemplate(folder: BotFolder, id: string): Template | undefined {
  return announced.get(stateKey(folder, id));
}

async function current(folder: BotFolder) {
  const template = await readTemplate(folder);
  if (!template) throw new Error("Template unavailable");
  return template;
}

export function publishTemplate(
  folder: BotFolder,
  owners: readonly string[],
  audience: BotTemplateAudience,
  share: ShareTemplate,
) {
  return inFolderQueue(folder.queueKey, async () => {
    const template = await current(folder);
    if (template.published) return template;
    // A client that cannot save the link must not leave an unmanaged publication behind.
    await writeManifest(folder, template);
    const { login } = await share({ action: "status" });
    const { manifest, files } = await exportTemplate(
      folder,
      template,
      owners,
      login,
      template.version,
    );
    const { gistId } = await share({
      action: "publish",
      audience,
      name: manifest.name,
      description: manifest.description,
      category: GALLERY_CATEGORY,
      files,
    });
    if (!gistId) throw new Error("Missing gist");
    const next: Template = {
      ...template,
      author: login,
      published: { gistId, url: templateLink(gistId), audience, version: template.version },
    };
    const saved = await writeManifest(folder, next).then(
      () => true,
      () => false,
    );
    if (!saved) {
      const withdrawn = await share({
        action: "delete",
        gistId,
        templateId: template.id,
        audience,
      }).then(
        () => true,
        () => false,
      );
      throw new TemplateSaveError({
        withdrawn,
        gistUrl: `https://gist.github.com/${login}/${gistId}`,
      });
    }
    announce(folder, next);
    return next;
  });
}

/** Re-filters and replaces the shared copy. Bots people already added keep their own files. */
export function updateTemplate(folder: BotFolder, owners: readonly string[], share: ShareTemplate) {
  return inFolderQueue(folder.queueKey, async () => {
    const template = await current(folder);
    if (!template.published) throw new Error("Template not published");
    const { login } = await share({ action: "status" });
    const version = template.version + 1;
    const { manifest, files } = await exportTemplate(folder, template, owners, login, version);
    await share({
      action: "update",
      gistId: template.published.gistId,
      templateId: template.id,
      name: manifest.name,
      description: manifest.description,
      files,
    });
    const next: Template = {
      ...template,
      author: login,
      version,
      published: { ...template.published, version },
    };
    await writeManifest(folder, next);
    announce(folder, next);
    return next;
  });
}

/** Turns the link off and withdraws an open gallery request. */
export function deleteTemplate(folder: BotFolder, share: ShareTemplate) {
  return inFolderQueue(folder.queueKey, async () => {
    const template = await current(folder);
    if (!template.published) return template;
    await share({
      action: "delete",
      gistId: template.published.gistId,
      templateId: template.id,
      audience: template.published.audience,
    });
    const { published: _published, ...rest } = template;
    const next: Template = rest;
    await writeManifest(folder, next);
    announce(folder, next);
    return next;
  });
}
