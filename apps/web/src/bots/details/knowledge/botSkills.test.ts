import { describe, expect, it } from "vite-plus/test";

import { fillTemplate } from "../../botTemplate";
import {
  addBotSkill,
  collectYourSkills,
  listBotSkills,
  removeBotSkill,
  skillFrontmatter,
  skillMdPaths,
  skillMdText,
  skillNameFrom,
} from "./botSkills";
import { memoryBotFolder } from "./memoryBotFolder";

const GROK = [
  "---",
  "name: grok-link",
  "description: How to message Grok Bot and how to answer it.",
  "---",
  "",
  "# Grok link",
  "",
].join("\n");

function templateBot(key: string, extra: Record<string, string> = {}) {
  const files = fillTemplate({ name: key, title: "Helper", createdAt: "2026-12-18T00:00:00Z" });
  return memoryBotFolder(key, { ...files, ...extra });
}

const withSkill = (name: string, text: string) =>
  Object.fromEntries(skillMdPaths(name).map((path) => [path, text]));

describe("skillFrontmatter", () => {
  it("reads plain, quoted and folded values", () => {
    expect(skillFrontmatter(GROK)).toEqual({
      name: "grok-link",
      description: "How to message Grok Bot and how to answer it.",
    });
    expect(skillFrontmatter('---\nname: a\ndescription: "Use: when \\"asked\\""\n---\n')).toEqual({
      name: "a",
      description: 'Use: when "asked"',
    });
    expect(
      skillFrontmatter("---\r\nname: b\r\ndescription: >\r\n  one\r\n  two\r\n---\r\n"),
    ).toEqual({ name: "b", description: "one two" });
    expect(skillFrontmatter("# no frontmatter")).toEqual({ name: null, description: "" });
  });

  it("writes a SKILL.md that reads back the same name and description", () => {
    const text = skillMdText({
      name: "weekly-report",
      description: "Use when asked: weekly\nreport #1",
      body: "1. Collect.\r\n2. Send.",
    });
    expect(text).toBe(
      '---\nname: weekly-report\ndescription: "Use when asked: weekly report #1"\n---\n\n1. Collect.\n2. Send.\n',
    );
    expect(skillFrontmatter(text)).toEqual({
      name: "weekly-report",
      description: "Use when asked: weekly report #1",
    });
    expect(skillNameFrom("  Weekly Report!! ")).toBe("weekly-report");
  });
});

describe("listBotSkills", () => {
  it("lists skills from both copies, the built-in one first, and skips emptied ones", async () => {
    const folder = templateBot("scout", {
      ...withSkill("grok-link", GROK),
      // Only in Claude's copy, as an older bot may have it.
      ".claude/skills/notes/SKILL.md": "---\nname: notes\ndescription: Take notes.\n---\n",
      // Removed earlier: emptied, not deleted.
      ...withSkill("old", ""),
    });
    const skills = await listBotSkills(folder);
    expect(skills?.map(({ name, description }) => ({ name, description }))).toEqual([
      { name: "bot-protocol", description: expect.stringContaining("") },
      { name: "grok-link", description: "How to message Grok Bot and how to answer it." },
      { name: "notes", description: "Take notes." },
    ]);
  });

  it("is null when neither skill folder can be listed", async () => {
    expect(await listBotSkills(memoryBotFolder("empty"))).toBeNull();
  });
});

describe("skill changes", () => {
  it("writes a new skill to both copies and refuses a name that is taken", async () => {
    const folder = templateBot("scout");
    const text = skillMdText({ name: "weekly", description: "Weekly.", body: "Do it." });
    expect(await addBotSkill(folder, "weekly", text)).toEqual({ ok: true });
    for (const path of skillMdPaths("weekly")) expect(folder.files.get(path)).toBe(text);
    expect(await addBotSkill(folder, "weekly", text)).toEqual({ ok: false, error: "taken" });
    expect(await addBotSkill(folder, "Bad Name", text)).toEqual({ ok: false, error: "bad-name" });
  });

  it("copies a skill from another bot into both copies", async () => {
    const main = templateBot("main", withSkill("grok-link", GROK));
    const writer = templateBot(
      "writer",
      withSkill("recreate-post", "---\nname: recreate-post\ndescription: Redo a post.\n---\n"),
    );
    const scout = templateBot("scout");
    const yours = await collectYourSkills([
      { name: "Main", folder: main },
      { name: "Writer", folder: writer },
    ]);
    expect(yours.map((skill) => [skill.name, skill.botNames])).toEqual([
      ["bot-protocol", ["Main", "Writer"]],
      ["grok-link", ["Main"]],
      ["recreate-post", ["Writer"]],
    ]);
    const grok = yours.find((skill) => skill.name === "grok-link")!;
    expect(await addBotSkill(scout, grok.name, grok.text)).toEqual({ ok: true });
    for (const path of skillMdPaths("grok-link")) expect(scout.files.get(path)).toBe(GROK);
  });

  it("removes both copies and keeps bot-protocol", async () => {
    const folder = templateBot("scout", withSkill("grok-link", GROK));
    expect(await removeBotSkill(folder, "grok-link")).toEqual({ ok: true });
    for (const path of skillMdPaths("grok-link")) expect(folder.files.get(path)).toBe("");
    expect((await listBotSkills(folder))?.map((skill) => skill.name)).toEqual(["bot-protocol"]);

    const protocol = folder.files.get(skillMdPaths("bot-protocol")[0]!);
    expect(await removeBotSkill(folder, "bot-protocol")).toEqual({ ok: false, error: "protected" });
    expect(folder.files.get(skillMdPaths("bot-protocol")[0]!)).toBe(protocol);
  });
});
