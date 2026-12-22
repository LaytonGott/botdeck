import * as Schema from "effect/Schema";

import { importTemplate, type SharedTemplate } from "./template";

/** The publisher's GitHub account; its templates get the Official badge. */
const OFFICIAL_AUTHOR = "LaytonGott";
const GALLERY_INDEX_URL =
  "https://raw.githubusercontent.com/LaytonGott/botdeck/bot-mode/templates/index.json";

const gistId = /^[A-Za-z0-9]{1,64}$/;
const isGistId = (value: string) => gistId.test(value);

/** The gist ID in a `botdeck://template/<gistId>` link, or null for any other link. */
export function readTemplateLink(url: string): string | null {
  const match = /^botdeck:\/\/template\/([A-Za-z0-9]{1,64})\/?$/i.exec(url.trim());
  return match?.[1] ?? null;
}

export const isOfficialAuthor = (author: string) =>
  author.toLowerCase() === OFFICIAL_AUTHOR.toLowerCase();

export type TemplateFetch = (url: string, init?: RequestInit) => Promise<Response>;

export type LoadedTemplate =
  | { readonly status: "ready"; readonly gistId: string; readonly shared: SharedTemplate }
  | { readonly status: "missing" | "failed" };

const Gist = Schema.Struct({
  owner: Schema.optional(Schema.NullOr(Schema.Struct({ login: Schema.String }))),
  files: Schema.Record(
    Schema.String,
    Schema.Struct({
      content: Schema.optional(Schema.String),
      truncated: Schema.optional(Schema.Boolean),
    }),
  ),
});
const decodeGist = Schema.decodeUnknownSync(Gist);

/** Downloads a template gist from GitHub's public API and runs the template filter on it again. */
export async function loadTemplate(id: string, fetcher: TemplateFetch): Promise<LoadedTemplate> {
  if (!isGistId(id)) return { status: "missing" };
  const response = await fetcher("https://api.github.com/gists/" + id, {
    headers: { Accept: "application/vnd.github+json" },
  }).catch(() => null);
  if (response?.status === 404) return { status: "missing" };
  if (!response?.ok) return { status: "failed" };
  try {
    const gist = decodeGist(await response.json());
    const files: Record<string, string> = {};
    for (const [name, file] of Object.entries(gist.files)) {
      // A truncated file is over a megabyte, far past the template limit.
      if (file.content !== undefined && !file.truncated) files[name] = file.content;
    }
    return { status: "ready", gistId: id, shared: importTemplate(files, gist.owner?.login ?? "") };
  } catch {
    return { status: "missing" };
  }
}

const GalleryEntry = Schema.Struct({
  gistId: Schema.String,
  name: Schema.String,
  description: Schema.String,
  author: Schema.String,
  category: Schema.optional(Schema.String),
});
export type GalleryEntry = typeof GalleryEntry.Type;
const decodeGallery = Schema.decodeUnknownSync(Schema.Array(Schema.Unknown));
const isEntry = Schema.is(GalleryEntry);

/** The public gallery list; entries that don't fit are skipped so one bad line can't hide the rest. */
export async function loadGallery(fetcher: TemplateFetch): Promise<readonly GalleryEntry[]> {
  const response = await fetcher(GALLERY_INDEX_URL, { cache: "no-cache" });
  if (!response.ok) throw new Error("Gallery unavailable");
  const seen = new Set<string>();
  return decodeGallery(await response.json()).filter(
    (entry): entry is GalleryEntry =>
      isEntry(entry) &&
      isGistId(entry.gistId) &&
      entry.name.trim() !== "" &&
      !seen.has(entry.gistId) &&
      Boolean(seen.add(entry.gistId)),
  );
}
