import { ModelSelection } from "@t3tools/contracts";
import { Option, Schema } from "effect";

import type { BotAvatarSpec } from "../botManifest";
import type { Bot } from "../botRoster";
import { EMPTY_RULES_BULLET, fillTemplate } from "../botTemplate";

export interface EditableBotValues {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly rules: string;
  readonly modelSelection: ModelSelection | null;
  readonly avatar: BotAvatarSpec | null;
}

const RULE_BULLET = /^\s*(?:[-*+]|\d+[.)])\s+(.*?)\s*$/;

export function rulesFromAgentsFile(agentsText: string | null): string {
  const lines = agentsText?.split(/\r?\n/) ?? [];
  const heading = lines.findIndex((line) => line.trimEnd() === "## Your rules");
  if (heading === -1) return "";

  const rules: string[] = [];
  let open = false;
  let afterBlank = false;
  for (const line of lines.slice(heading + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const text = line.trim();
    if (!text) {
      afterBlank = true;
      continue;
    }
    const bullet = RULE_BULLET.exec(line);
    if (bullet) {
      open = text !== EMPTY_RULES_BULLET && bullet[1]!.length > 0;
      if (open) rules.push(bullet[1]!);
    } else if (open && (!afterBlank || /^\s/.test(line))) {
      // Wrapped or indented continuation text belongs to the rule above it.
      rules[rules.length - 1] += ` ${text}`;
    } else {
      open = false;
    }
    afterBlank = false;
  }
  return rules.join("\n");
}

const decodeModelSelection = Schema.decodeUnknownOption(ModelSelection);

export function editableValuesForBot(
  { manifest, project }: Pick<Bot, "manifest" | "project">,
  agentsText: string | null,
): EditableBotValues {
  return {
    name: manifest.name,
    title: manifest.title,
    description: manifest.description,
    rules: rulesFromAgentsFile(agentsText),
    avatar: manifest.avatar ?? null,
    modelSelection:
      project.defaultModelSelection ??
      Option.getOrNull(
        decodeModelSelection({ instanceId: manifest.provider, model: manifest.model }),
      ),
  };
}

export interface BotFileWrite {
  readonly relativePath: "AGENTS.md" | "GEMINI.md" | ".bot/bot.json";
  readonly contents: string;
}

interface AgentsSection {
  readonly heading: string | null;
  readonly text: string;
}

/** Splits instructions at `## ` headings, ignoring headings inside fenced code blocks. */
function agentsSections(text: string): AgentsSection[] {
  const sections: { heading: string | null; lines: string[] }[] = [{ heading: null, lines: [] }];
  let fence: string | null = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const marker = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      const [, run, rest] = marker as unknown as [string, string, string];
      if (fence === null) fence = run;
      // Only a bare run of the same character, at least as long, closes the block.
      else if (run[0] === fence[0] && run.length >= fence.length && rest.trim() === "")
        fence = null;
    }
    if (fence === null && /^##\s/.test(line)) {
      sections.push({ heading: line.trim(), lines: [line] });
    } else {
      sections.at(-1)!.lines.push(line);
    }
  }
  return sections.map(({ heading, lines }) => ({ heading, text: lines.join("\n").trim() }));
}

/**
 * The regenerated instructions plus every `## ` section the bot's current AGENTS.md has
 * that the template does not, each kept after the template section it followed. Without
 * this, saving a name or avatar would delete instructions a bot or the user wrote by hand.
 */
function keepCustomSections(generated: string, current: string | null): string {
  if (!current) return generated;
  const fresh = agentsSections(generated);
  // Headings are matched by occurrence, so a hand-written section that repeats a template
  // heading (a second "## Your rules") is kept too, and each one is written back once.
  const keyed = (sections: AgentsSection[]) => {
    const seen = new Map<string, number>();
    return sections.map((section) => {
      if (section.heading === null) return { section, key: null };
      const count = (seen.get(section.heading) ?? 0) + 1;
      seen.set(section.heading, count);
      return { section, key: `${count}:${section.heading}` };
    });
  };
  const freshKeyed = keyed(fresh);
  const known = new Set(freshKeyed.flatMap(({ key }) => (key ? [key] : [])));
  const extras = new Map<string | null, AgentsSection[]>();
  let anchor: string | null = null;
  for (const { section, key } of keyed(agentsSections(current))) {
    if (key === null) continue;
    if (known.has(key)) {
      anchor = key;
    } else {
      extras.set(anchor, [...(extras.get(anchor) ?? []), section]);
    }
  }
  if (extras.size === 0) return generated;
  const blocks: string[] = [];
  for (const { section, key } of freshKeyed) {
    if (section.text) blocks.push(section.text);
    // Sections that came before any template heading go right after the preamble.
    for (const extra of extras.get(key) ?? []) blocks.push(extra.text);
  }
  return `${blocks.join("\n\n")}\n`;
}

export function buildEditBotWrites(
  { manifest }: Pick<Bot, "manifest">,
  { name, title, description, rules, modelSelection, avatar }: EditableBotValues,
  currentAgents: string | null = null,
): BotFileWrite[] {
  const { avatar: _previousAvatar, ...rest } = manifest;
  const updated = {
    ...rest,
    ...(avatar ? { avatar } : {}),
    name,
    title,
    description,
    provider: modelSelection?.instanceId ?? manifest.provider,
    model: modelSelection?.model ?? manifest.model,
  };
  // The template's own sections are regenerated; sections added by hand are kept.
  const agents = keepCustomSections(
    fillTemplate({ ...updated, rules })["AGENTS.md"]!,
    currentAgents,
  );
  return [
    { relativePath: "AGENTS.md", contents: agents },
    { relativePath: "GEMINI.md", contents: agents },
    { relativePath: ".bot/bot.json", contents: JSON.stringify(updated, null, 2) + "\n" },
  ];
}
