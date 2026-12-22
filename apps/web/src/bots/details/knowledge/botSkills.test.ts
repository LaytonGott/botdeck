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
      { name: "make-template", description: expect.stringContaining("") },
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
      ["make-template", ["Main", "Writer"]],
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
    expect((await listBotSkills(folder))?.map((skill) => skill.name)).toEqual([
      "bot-protocol",
      "make-template",
    ]);

    const protocol = folder.files.get(skillMdPaths("bot-protocol")[0]!);
    expect(await removeBotSkill(folder, "bot-protocol")).toEqual({ ok: false, error: "protected" });
    expect(folder.files.get(skillMdPaths("bot-protocol")[0]!)).toBe(protocol);
  });

  it("finishes a half-written skill on retry, and still refuses different content", async () => {
    const text = skillMdText({ name: "weekly", description: "Weekly.", body: "Do it." });
    const companions = [{ path: "notes.md", text: "Notes.\n" }];
    const folder = templateBot("scout");
    const [first, second] = skillMdPaths("weekly");
    // The first SKILL.md went through; the write of the second one failed.
    const flaky = {
      ...folder,
      write: async (path: string, contents: string) =>
        path !== second && folder.write(path, contents),
    };
    expect(await addBotSkill(flaky, "weekly", text, companions)).toEqual({
      ok: false,
      error: "write-failed",
    });
    expect(folder.files.get(first!)).toBe(text);
    expect(folder.files.has(second!)).toBe(false);
    const weekly = async () =>
      (await listBotSkills(folder))?.find((skill) => skill.name === "weekly");
    expect((await weekly())?.partial).toBe(true);

    // A different skill under the same name is still refused, and nothing is written.
    const before = new Map(folder.files);
    const other = skillMdText({ name: "weekly", description: "Other.", body: "Else." });
    expect(await addBotSkill(folder, "weekly", other, companions)).toEqual({
      ok: false,
      error: "taken",
    });
    expect(
      await addBotSkill(folder, "weekly", text, [{ path: "notes.md", text: "Changed.\n" }]),
    ).toEqual({ ok: false, error: "taken" });
    expect(folder.files).toEqual(before);

    // The same skill again completes the missing copy.
    const written: string[] = [];
    const watched = {
      ...folder,
      write: async (path: string, contents: string) => {
        written.push(path);
        return folder.write(path, contents);
      },
    };
    expect(await addBotSkill(watched, "weekly", text, companions)).toEqual({ ok: true });
    expect(written).toEqual([second]);
    expect((await weekly())?.partial).toBeUndefined();
    for (const path of skillMdPaths("weekly")) expect(folder.files.get(path)).toBe(text);
    expect(folder.files.get(".claude/skills/weekly/notes.md")).toBe("Notes.\n");
    expect(folder.files.get(".agents/skills/weekly/notes.md")).toBe("Notes.\n");
    // Once both copies are there, the name is taken again.
    expect(await addBotSkill(folder, "weekly", text, companions)).toEqual({
      ok: false,
      error: "taken",
    });
  });

  it("refuses a retry when a file on the side missing SKILL.md changed, and changes neither side", async () => {
    const text = skillMdText({ name: "weekly", description: "Weekly.", body: "Do it." });
    const companions = [{ path: "notes.md", text: "Notes.\n" }];
    const folder = templateBot("scout");
    const [, second] = skillMdPaths("weekly");
    const flaky = {
      ...folder,
      write: async (path: string, contents: string) =>
        path !== second && folder.write(path, contents),
    };
    await addBotSkill(flaky, "weekly", text, companions);
    // The side whose SKILL.md is missing now holds a different notes.md.
    const missingSide = second!.replace(/SKILL\.md$/, "notes.md");
    const liveSide = skillMdPaths("weekly")[0]!.replace(/SKILL\.md$/, "notes.md");
    folder.files.set(missingSide, "Changed by hand.\n");
    const before = new Map(folder.files);

    expect(await addBotSkill(folder, "weekly", text, companions)).toEqual({
      ok: false,
      error: "taken",
    });
    expect(folder.files).toEqual(before);
    expect(folder.files.get(missingSide)).toBe("Changed by hand.\n");
    expect(folder.files.get(liveSide)).toBe("Notes.\n");
    expect(folder.files.has(second!)).toBe(false);
  });

  it("adds a skill again over what a removed one left behind", async () => {
    const folder = templateBot("scout", {
      ...withSkill("weekly", ""),
      ".agents/skills/weekly/notes.md": "Old notes.\n",
      ".claude/skills/weekly/notes.md": "Old notes.\n",
    });
    const text = skillMdText({ name: "weekly", description: "Weekly.", body: "Do it." });
    expect(
      await addBotSkill(folder, "weekly", text, [{ path: "notes.md", text: "New.\n" }]),
    ).toEqual({ ok: true });
    for (const path of skillMdPaths("weekly")) expect(folder.files.get(path)).toBe(text);
    expect(folder.files.get(".agents/skills/weekly/notes.md")).toBe("New.\n");
    expect(folder.files.get(".claude/skills/weekly/notes.md")).toBe("New.\n");
  });
});
