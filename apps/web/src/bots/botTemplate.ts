import type { BotAvatarSpec } from "./botManifest";

const templateRoot = "../../../../bots/bot-template/";
const templateFiles = import.meta.glob<string>("../../../../bots/bot-template/**/*", {
  eager: true,
  exhaustive: true,
  import: "default",
  query: "?raw",
});

export const EMPTY_RULES_BULLET = "- None yet. Rules get added as you work together.";

export interface BotTemplateVars {
  readonly owner?: string;
  readonly name: string;
  readonly handle?: string;
  readonly title: string;
  readonly description?: string;
  readonly rules?: string;
  readonly provider?: string | null;
  readonly model?: string | null;
  readonly createdAt: string;
  /** The face picked in New Bot; without one the bot shows the face made from its handle. */
  readonly avatar?: BotAvatarSpec | null | undefined;
}

export function toHandle(name: string): string {
  const handle = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!handle) throw new Error(`Can't make a handle from name "${name}". Use letters or digits.`);
  return handle;
}

export function fillTemplate(vars: BotTemplateVars): Record<string, string> {
  const { name, title, description = "", provider = null, model = null, createdAt, avatar } = vars;
  const handle = vars.handle ?? toHandle(name);
  const rules = (vars.rules ?? "")
    .split(/\\n|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const replacements = new Map([
    ["NAME", name],
    ["OWNER", vars.owner?.trim() || "your person"],
    ["HANDLE", handle],
    ["TITLE", title],
    ["DESCRIPTION", description],
    ["RULES", rules.length ? rules.map((rule) => `- ${rule}`).join("\n") : EMPTY_RULES_BULLET],
  ]);

  const files = Object.fromEntries(
    Object.entries(templateFiles).map(([path, text]) => [
      path.slice(templateRoot.length),
      text.replace(/\{\{([A-Z]+)\}\}/g, (match, key: string) => replacements.get(key) ?? match),
    ]),
  );

  const agents = files["AGENTS.md"];
  if (agents === undefined) throw new Error("Bot template is missing AGENTS.md.");

  files["CLAUDE.md"] = "@AGENTS.md\n";
  files["GEMINI.md"] = agents;
  for (const [path, content] of Object.entries(files)) {
    if (path.startsWith(".agents/skills/")) {
      files[`.claude/${path.slice(".agents/".length)}`] = content;
    }
  }

  const manifest = {
    version: 1,
    name,
    handle,
    title,
    description,
    provider,
    model,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- Stored thread title must match the CLI output.
    homeThreadTitle: `Bot Chat @${handle}`,
    createdAt,
    ...(avatar ? { avatar: { shape: avatar.shape, color: avatar.color } } : {}),
  };
  files[".bot/bot.json"] = JSON.stringify(manifest, null, 2) + "\n";
  return files;
}
