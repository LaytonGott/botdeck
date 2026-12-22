import { ModelSelection } from "@t3tools/contracts";
import { Option, Schema } from "effect";

import type { BotAvatarSpec } from "../botManifest";
import type { Bot } from "../botRoster";
import { fillTemplate } from "../botTemplate";
import { fencedLines, parseRules } from "../details/knowledge/agentsLists";

export interface EditableBotValues {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly rules: string;
  readonly modelSelection: ModelSelection | null;
  readonly avatar: BotAvatarSpec | null;
}

/** The rules under "## Your rules", one per line, read the way the Rules card reads them. */
export function rulesFromAgentsFile(agentsText: string | null): string {
  return parseRules(agentsText).join("\n");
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

/**
 * Splits instructions at `## ` headings, ignoring headings inside fenced code blocks, which are
 * found the same way the Knowledge cards find them.
 */
function agentsSections(text: string): AgentsSection[] {
  const sections: { heading: string | null; lines: string[] }[] = [{ heading: null, lines: [] }];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const fenced = fencedLines(lines);
  lines.forEach((line, index) => {
    if (!fenced[index] && /^##\s/.test(line)) {
      sections.push({ heading: line.trim(), lines: [line] });
    } else {
      sections.at(-1)!.lines.push(line);
    }
  });
  return sections.map(({ heading, lines }) => ({ heading, text: lines.join("\n").trim() }));
}

/** Each fenced code block in a section's text, its fence lines included. */
function fencedBlocks(text: string): string[] {
  const lines = text.split("\n");
  const fenced = fencedLines(lines);
  const blocks: string[][] = [];
  lines.forEach((line, index) => {
    if (!fenced[index]) return;
    if (index > 0 && fenced[index - 1]) blocks.at(-1)!.push(line);
    else blocks.push([line]);
  });
  return blocks.map((block) => block.join("\n"));
}

/**
 * The regenerated instructions plus every hand-written `## ` section of the current AGENTS.md,
 * each after the template section it followed, and every fenced example added inside a template
 * section, at its end. Fences `previous` wrote (the old description's) are not kept.
 */
function keepCustomSections(generated: string, current: string | null, previous: string): string {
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
  const written = new Map(
    keyed(agentsSections(previous)).map(({ section, key }) => [key, fencedBlocks(section.text)]),
  );
  const known = new Set(freshKeyed.flatMap(({ key }) => (key ? [key] : [])));
  const extras = new Map<string | null, AgentsSection[]>();
  const examples = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const { section, key } of keyed(agentsSections(current))) {
    if (key === null || known.has(key)) {
      anchor = key;
      const template = [...(written.get(key) ?? [])];
      const kept = fencedBlocks(section.text).filter((block) => {
        const index = template.indexOf(block);
        if (index === -1) return true;
        template.splice(index, 1);
        return false;
      });
      if (kept.length > 0) examples.set(key, kept);
    } else {
      extras.set(anchor, [...(extras.get(anchor) ?? []), section]);
    }
  }
  if (extras.size === 0 && examples.size === 0) return generated;
  const blocks: string[] = [];
  for (const { section, key } of freshKeyed) {
    const kept = (examples.get(key) ?? []).filter((block) => !section.text.includes(block));
    const text = [section.text, ...kept].filter(Boolean).join("\n\n");
    if (text) blocks.push(text);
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
    fillTemplate({ ...manifest, rules })["AGENTS.md"]!,
  );
  return [
    { relativePath: "AGENTS.md", contents: agents },
    { relativePath: "GEMINI.md", contents: agents },
    { relativePath: ".bot/bot.json", contents: JSON.stringify(updated, null, 2) + "\n" },
  ];
}
