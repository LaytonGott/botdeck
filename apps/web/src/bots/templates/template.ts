import { Schema } from "effect";
import { resolveBotAvatar } from "../avatar/botAvatar.logic";
import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES, type BotManifest } from "../botManifest";
import { inFolderQueue, PROTECTED_SKILLS, type BotFolder } from "../details/knowledge/botSkills";
import {
  findInvisibleText,
  findWarnings,
  reviewSkill,
  type SkillIssue,
  type SkillWarningCode,
} from "../details/skills/skillChecks";

export const root = ".botdeck-template/";
const manifestPath = root + "template.json";
const names = Schema.Array(Schema.String);
const Manifest = Schema.Struct({
  schema: Schema.Literal(1),
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  avatar: Schema.Struct({
    shape: Schema.Literals(BOT_AVATAR_SHAPES),
    color: Schema.Literals(BOT_AVATAR_COLORS),
  }),
  author: Schema.String,
  version: Schema.Number,
  created: Schema.String,
  includes: Schema.Struct({
    instructions: Schema.Boolean,
    skills: names,
    routines: names,
    memories: Schema.Number,
    apps: names,
  }),
  published: Schema.optional(
    Schema.Struct({
      gistId: Schema.String,
      url: Schema.String,
      audience: Schema.Literals(["link", "gallery"]),
      version: Schema.Number,
    }),
  ),
  skillFiles: Schema.optional(names),
  leftOut: Schema.optional(names),
});
export type Template = typeof Manifest.Type;
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Manifest));
const draft = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      instructions: Schema.String,
      memories: names,
      apps: names,
      skills: Schema.Record(Schema.String, Schema.String),
      routines: Schema.Array(
        Schema.Struct({ name: Schema.String, schedule: Schema.String, prompt: Schema.String }),
      ),
    }),
  ),
);

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function draftPath(id: string) {
  if (!uuid.test(id)) throw new Error("Invalid template ID");
  return ".bot/template-" + id + ".json";
}
export function templateRequest(id: string) {
  return (
    "Create a copy using .agents/skills/make-template/SKILL.md. Save the private draft to " +
    draftPath(id)
  );
}
export function requestId(text: string) {
  const id = text.match(/\.bot\/template-([a-f0-9-]+)\.json$/)?.[1];
  return id && uuid.test(id) && templateRequest(id) === text ? id : null;
}
export async function readTemplate(folder: BotFolder) {
  const file = await folder.read(manifestPath);
  if (!file.ok) throw new Error("Template unavailable");
  return file.exists ? decode(file.text) : null;
}
const limit = 256 * 1024;
function tooLarge(text: string) {
  return new TextEncoder().encode(text).length > limit;
}
const unsafeText = /[\p{Cc}&&[^\n\r\t]]/v;
const code = /```|~~~|#!\s*\/|<script\b|\b(?:console\.log|eval|exec|print)\s*\(|=>\s*\{/i;
const codeLine =
  /^[ \t]*(?:(?:function|def)\s+\w+\s*\(|(?:const|let|var)\s+\w+\s*=|import[ \t]+(?:[{*'"]|\w+[ \t]+from[ \t]+['"]|\w+(?:\.\w+)*(?:[ \t]+as[ \t]+\w+)?[ \t]*$)|(?:curl|bash|powershell|node|python)[ \t]+(?:-|\.{0,2}\/|https?:\/\/|[\w.-]+\.(?:py|js|sh|ps1)\b))/m;
const privateKey = /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi;
const secret =
  /(?:api[_ -]?key|authorization|credentials?|password|passwd|secret|token|bearer)["']?(?:\s*[:=]\s*|\s+)[^\r\n]+|\b(?:sk[-_]|pk_live_|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|ASIA|AIza|glpat-|npm_|eyJ|hf_|GOCSPX-|rk_live_|xapp-|ya29\.)[\w./+=-]{4,}|[\w+./=-]{32,}/gi;
const identity = /[\p{L}\p{N}._%+-]{0,128}@[\p{L}\p{N}_.-]+/gu;
function skillPath(path: string) {
  const [name] = path.split("/");
  return (
    name &&
    !PROTECTED_SKILLS.has(name) &&
    /^[a-z0-9-]+\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:txt|md)$/.test(path) &&
    !/(?:^|\/)(?:accounts?|runs?|chats?|scripts?|memory|credentials?|tokens?|private|personal|secrets?|con|prn|aux|nul|com\d|lpt\d)(?:[./_-]|$)/i.test(
      path,
    )
  );
}
/** The secret and identity filter every shared document goes through, on export and on publish. */
function makeFilter(owners: readonly string[]) {
  const leftOut = new Set<string>();
  const privateNames = owners
    .flatMap((name) => name.split(/\s+/))
    .filter(Boolean)
    .map((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "giu");
    });
  function clean(text: string) {
    if (
      tooLarge(text) ||
      unsafeText.test(text) ||
      code.test(text) ||
      codeLine.test(text) ||
      /(?:\[personal\]|\b(?:personal|private) memor(?:y|ies)\b|^(?:[^\S\r\n\u2028\u2029]|#)*(?:personal\b|private:))/im.test(
        text,
      )
    ) {
      leftOut.add("files");
      return "";
    }
    let value = text
      .replace(privateKey, "[removed]")
      .replace(secret, "[removed]")
      .replace(identity, "the user");
    for (const pattern of privateNames) value = value.replace(pattern, "the user");
    if (value !== text) leftOut.add("redacted");
    return value.trim();
  }
  return { clean, leftOut };
}

function buildTemplate(raw: string, bot: BotManifest, id: string, owners: readonly string[]) {
  draftPath(id);
  const input = draft(raw);
  const { clean, leftOut } = makeFilter(owners);
  const files: Record<string, string> = {};
  const skills: string[] = [];
  for (const [path, text] of Object.entries(input.skills)) {
    if (!skillPath(path) || clean(path) !== path) {
      leftOut.add("files");
      continue;
    }
    const value = clean(text);
    if (!value) continue;
    files[".agents/skills/" + path] = value;
    if (path.endsWith("/SKILL.md") && path.split("/").length === 2)
      skills.push(path.split("/")[0]!);
  }
  const skillFiles = Object.keys(files);
  const memories = input.memories
    .map((line) => {
      if (/\b(?:personal|private)\b/i.test(line)) {
        leftOut.add("files");
        return "";
      }
      return clean(line);
    })
    .filter(Boolean)
    .map((line) => "- " + line.replace(/\s+/g, " "));
  const routines = input.routines
    .map(({ name, schedule, prompt }) => ({
      name: clean(name),
      schedule: clean(schedule),
      prompt: clean(prompt),
    }))
    .filter((r) => r.name && r.schedule && r.prompt);
  const instructions = clean(input.instructions);
  if (!instructions) throw new Error("Missing safe instructions");
  files["AGENTS.md"] =
    instructions +
    "\n\nOn your first chat, introduce yourself. Ask the user for their name and the details you need to get started.\n";
  files["memory/general.md"] = memories.join("\n");
  files["routines.json"] = JSON.stringify(routines, null, 2);
  const template: Template = {
    schema: 1,
    id,
    name: clean(bot.name) || "Bot",
    description: clean(bot.description || bot.title),
    avatar: resolveBotAvatar(bot),
    author: "",
    version: 1,
    created: new Date().toISOString(),
    includes: {
      instructions: true,
      memories: memories.length,
      skills,
      routines: routines.map((r) => r.name),
      apps: input.apps.map(clean).filter(Boolean),
    },
    skillFiles,
    leftOut: [...leftOut],
  };
  if (Object.values(files).some(tooLarge) || tooLarge(JSON.stringify(template)))
    throw new Error("Template file too large");
  return { template, files };
}

export function finishTemplate(
  folder: BotFolder,
  bot: BotManifest,
  id: string,
  owners: readonly string[],
) {
  return inFolderQueue(folder.queueKey, async () => {
    const previous = await readTemplate(folder);
    if (previous?.id === id) return previous;
    if (previous?.published) throw new Error("Template already published");
    const path = draftPath(id);
    const file = await folder.read(path);
    if (!file.ok || !file.exists) throw new Error("Missing draft");
    const { template, files } = buildTemplate(file.text, bot, id, owners);
    // The workspace RPC cannot delete files. Clear retired skill documents before replacing the index.
    for (const old of previous?.skillFiles ?? []) {
      if (
        old.startsWith(".agents/skills/") &&
        skillPath(old.slice(".agents/skills/".length)) &&
        !Object.hasOwn(files, old)
      )
        files[old] = "";
    }
    for (const [key, text] of Object.entries(files)) {
      if (!(await folder.write(root + key, text))) throw new Error("Template write failed");
    }
    if (!(await folder.write(manifestPath, JSON.stringify(template))))
      throw new Error("Manifest write failed");
    await folder.write(path, "");
    return template;
  });
}

const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const leftOutKinds = new Set(["files", "redacted"]);

/** Gists are flat, so a template path's folders are joined with `~` (never used in a path). */
const gistFileName = (path: string) => path.replaceAll("/", "~");
const Routines = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ name: Schema.String, schedule: Schema.String, prompt: Schema.String }),
    ),
  ),
);

/**
 * Re-reads the fixed documents and listed skill files and runs them through the filter again, so a
 * document edited since Create a copy is checked before it leaves the computer.
 */
export async function exportTemplate(
  folder: BotFolder,
  template: Template,
  owners: readonly string[],
  author: string,
  version: number,
) {
  const { clean } = makeFilter(owners);
  const read = async (path: string) => {
    const file = await folder.read(root + path);
    if (!file.ok) throw new Error("Template unavailable");
    return file.exists ? file.text : "";
  };
  const files: Record<string, string> = {};
  const instructions = clean(await read("AGENTS.md"));
  if (!instructions) throw new Error("Missing safe instructions");
  files["AGENTS.md"] = instructions;
  const memories = (await read("memory/general.md"))
    .split(/\r?\n/)
    .map((line) => line.replace(/^-\s*/, ""))
    .filter((line) => line.trim() && !/\b(?:personal|private)\b/i.test(line))
    .map(clean)
    .filter(Boolean)
    .map((line) => "- " + line.replace(/\s+/g, " "));
  if (memories.length > 0) files["memory/general.md"] = memories.join("\n");
  let saved: ReturnType<typeof Routines> = [];
  try {
    saved = Routines((await read("routines.json")) || "[]");
  } catch {
    saved = [];
  }
  const routines = saved
    .map(({ name, schedule, prompt }) => ({
      name: clean(name),
      schedule: clean(schedule),
      prompt: clean(prompt),
    }))
    .filter((r) => r.name && r.schedule && r.prompt);
  files["routines.json"] = JSON.stringify(routines, null, 2);
  const skillFiles: string[] = [];
  for (const path of template.skillFiles ?? []) {
    const rest = path.slice(".agents/skills/".length);
    if (!path.startsWith(".agents/skills/") || !skillPath(rest) || clean(rest) !== rest) continue;
    const text = clean(await read(path));
    if (!text) continue;
    files[path] = text;
    skillFiles.push(path);
  }
  // Only known fields with checked values leave the computer: the workspace copy is editable.
  if (!uuid.test(template.id)) throw new Error("Invalid template ID");
  if (!isoTime.test(template.created) || Number.isNaN(Date.parse(template.created)))
    throw new Error("Invalid template date");
  if (!Number.isInteger(version) || version < 1) throw new Error("Invalid template version");
  const manifest: Template = {
    schema: 1,
    id: template.id,
    name: clean(template.name) || "Bot",
    description: clean(template.description),
    avatar: { shape: template.avatar.shape, color: template.avatar.color },
    author,
    version,
    created: template.created,
    includes: {
      instructions: true,
      memories: memories.length,
      skills: template.includes.skills.filter((name) =>
        skillFiles.includes(".agents/skills/" + name + "/SKILL.md"),
      ),
      routines: routines.map((r) => r.name),
      apps: template.includes.apps.map(clean).filter(Boolean),
    },
    skillFiles,
    leftOut: (template.leftOut ?? []).filter((kind) => leftOutKinds.has(kind)),
  };
  files["template.json"] = JSON.stringify(manifest);
  return {
    manifest,
    files: Object.fromEntries(
      Object.entries(files).map(([path, text]) => [gistFileName(path), text]),
    ),
  };
}

export async function writeManifest(folder: BotFolder, template: Template) {
  if (!(await folder.write(manifestPath, JSON.stringify(template))))
    throw new Error("Manifest write failed");
}

/** A shared template after the filter ran again on this computer, ready to become a new bot. */
export interface SharedTemplate {
  readonly template: Template;
  readonly instructions: string;
  readonly memories: readonly string[];
  readonly routines: ReadonlyArray<{ name: string; schedule: string; prompt: string }>;
  /** Skill documents by their path under `.agents/skills/`. */
  readonly skillFiles: Readonly<Record<string, string>>;
  /** Risky commands, outside links and the like in any of the documents, to show before adding. */
  readonly warnings: readonly SkillIssue<SkillWarningCode>[];
}

/** Far more than any real template; keeps a crafted one from holding up the window. */
const MAX_TEMPLATE_CHARS = 1024 * 1024;

const githubLogin = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/**
 * One downloaded skill through the checks every skill from the internet gets, as an untrusted
 * author's: only its name and description stay in the frontmatter. Null when any check blocks it.
 */
function checkedSkill(name: string, files: Readonly<Record<string, string>>) {
  const encoder = new TextEncoder();
  const texts = Object.entries(files).map(([path, text]) => {
    // A skill drafted without frontmatter goes by its folder's name.
    const unnamed = path === "SKILL.md" && !/^---\r?\n/.test(text);
    return [path, unnamed ? `---\nname: ${name}\n---\n${text}` : text] as const;
  });
  const review = reviewSkill({
    owner: "",
    entries: texts.map(([path, text]) => ({
      path,
      kind: "file",
      size: encoder.encode(text).length,
    })),
    reads: new Map(texts.map(([path, text]) => [path, { ok: true, text }] as const)),
    folder: "",
    lfsRules: [],
    includeScripts: false,
    allowedDomains: [],
  });
  const whole = review.blocks.length === 0 && review.dropped.length === 0;
  return whole && review.name === name ? review : null;
}

/**
 * Reads a downloaded template's flat gist files, which anyone can edit on GitHub after publishing:
 * only the fixed documents and checked skills are kept, all filtered again. `owner` is the gist's
 * owner as GitHub reports it; the author written in the file is never trusted.
 */
export function importTemplate(gistFiles: Readonly<Record<string, string>>, owner = "") {
  const files = new Map(
    Object.entries(gistFiles).map(([name, text]) => [name.replaceAll("~", "/"), text]),
  );
  const total = [...files.values()].reduce((sum, text) => sum + text.length, 0);
  if (total > MAX_TEMPLATE_CHARS) throw new Error("Template too large");
  const manifestText = files.get("template.json");
  if (manifestText === undefined || tooLarge(manifestText)) throw new Error("Missing template");
  const manifest = decode(manifestText);
  const { clean: filter, leftOut } = makeFilter([]);
  const clean = (text: string) => {
    const hidden = new Set(findInvisibleText(text).map((issue) => issue.line));
    if (hidden.size === 0) return filter(text);
    leftOut.add("files");
    return filter(
      text
        .split("\n")
        .filter((_line, index) => !hidden.has(index + 1))
        .join("\n"),
    );
  };
  // Labels go into AGENTS.md too, so they cannot bring headings or paragraphs of their own.
  const oneLine = (text: string) => clean(text).replace(/\s+/g, " ").slice(0, 60).trim();
  const instructions = clean(files.get("AGENTS.md") ?? "");
  if (!instructions) throw new Error("Missing safe instructions");
  const memories = (files.get("memory/general.md") ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^-\s*/, ""))
    .filter((line) => line.trim() && !/\b(?:personal|private)\b/i.test(line))
    .map(clean)
    .filter(Boolean)
    .map((line) => line.replace(/\s+/g, " "));
  let saved: ReturnType<typeof Routines> = [];
  try {
    saved = Routines(files.get("routines.json") || "[]");
  } catch {
    saved = [];
  }
  const routines = saved
    .map(({ name, schedule, prompt }) => ({
      name: oneLine(name),
      schedule: oneLine(schedule),
      prompt: clean(prompt),
    }))
    .filter((r) => r.name && r.schedule && r.prompt);
  const name = oneLine(manifest.name) || "Bot";
  const description = clean(manifest.description).slice(0, 500);
  const apps = manifest.includes.apps.slice(0, 20).map(oneLine).filter(Boolean);
  const downloaded = new Map<string, Record<string, string>>();
  for (const [path, text] of files) {
    if (!path.startsWith(".agents/skills/")) continue;
    const rest = path.slice(".agents/skills/".length);
    if (!skillPath(rest) || filter(rest) !== rest) continue;
    // Hidden text stays in here, so the skill check below refuses the whole skill for it.
    const value = filter(text);
    if (!value) continue;
    const skill = rest.slice(0, rest.indexOf("/"));
    downloaded.set(skill, { ...downloaded.get(skill), [rest.slice(skill.length + 1)]: value });
  }
  const skillFiles: Record<string, string> = {};
  const skills: string[] = [];
  const warnings: SkillIssue<SkillWarningCode>[] = [];
  for (const [file, text] of [
    ["template.json", [name, description, ...apps].join("\n")],
    ["AGENTS.md", instructions],
    ["memory/general.md", memories.join("\n")],
    ["routines.json", routines.map((r) => `${r.name} ${r.schedule} ${r.prompt}`).join("\n")],
  ] as const)
    for (const issue of findWarnings(text, [])) warnings.push({ ...issue, file });
  for (const [skill, documents] of downloaded) {
    const review = checkedSkill(skill, documents);
    if (!review) {
      leftOut.add("files");
      continue;
    }
    skills.push(skill);
    for (const file of review.install) skillFiles[`${skill}/${file.path}`] = file.text;
    for (const issue of review.warnings)
      warnings.push({ ...issue, file: `${skill}/${issue.file ?? "SKILL.md"}` });
  }
  const template: Template = {
    schema: 1,
    id: uuid.test(manifest.id) ? manifest.id : "",
    name,
    description,
    avatar: { shape: manifest.avatar.shape, color: manifest.avatar.color },
    author: githubLogin.test(owner) ? owner : "",
    version: Number.isInteger(manifest.version) && manifest.version > 0 ? manifest.version : 1,
    created: isoTime.test(manifest.created) ? manifest.created : "",
    includes: {
      instructions: true,
      memories: memories.length,
      skills,
      routines: routines.map((r) => r.name),
      apps,
    },
    skillFiles: Object.keys(skillFiles).map((path) => ".agents/skills/" + path),
    leftOut: [...leftOut],
  };
  return {
    template,
    instructions,
    memories,
    routines,
    skillFiles,
    warnings,
  } satisfies SharedTemplate;
}

/** The shared copy as a read-only folder, laid out like `.botdeck-template/`, for the details view. */
export function sharedTemplateFolder(shared: SharedTemplate): BotFolder {
  const files: Record<string, string> = {
    [root + "AGENTS.md"]: shared.instructions,
    [root + "memory/general.md"]: shared.memories.map((line) => "- " + line).join("\n"),
    [root + "routines.json"]: JSON.stringify(shared.routines, null, 2),
  };
  for (const [path, text] of Object.entries(shared.skillFiles))
    files[root + ".agents/skills/" + path] = text;
  return {
    queueKey: "shared-template\n" + shared.template.id,
    read: async (path) => ({
      ok: true,
      exists: Object.hasOwn(files, path),
      text: files[path] ?? "",
    }),
    write: async () => false,
    listEntries: async () => null,
    isInFolder: async () => false,
  };
}
