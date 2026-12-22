import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { fillTemplate } from "../../botTemplate";
import { installGitHubSkill } from "../skills/githubSkillActions";
import { reviewSkill } from "../skills/skillChecks";
import { skillMdPaths } from "./botSkills";
import { type MemoryBotFolder, memoryBotFolder } from "./memoryBotFolder";
import {
  chosenNamesIn,
  type NewBotSkillChoice,
  setNewBotSkill,
  skillsForNewBot,
  withChoice,
  withoutChoice,
} from "./newBotSkills";
import { readSkillPackage, skillPackageDigest } from "./skillPackages";

const GROK = "---\nname: grok-link\ndescription: How to message Grok Bot.\n---\n\n# Grok link\n";
const ENV = "env-1";
const ENV_ID = EnvironmentId.make(ENV);

function bot(root: string, extra: Record<string, string> = {}) {
  const files = fillTemplate({ name: root, title: "Helper", createdAt: "2026-12-18T00:00:00Z" });
  return memoryBotFolder(root, { ...files, ...extra });
}

const withSkill = (name: string, text: string) =>
  Object.fromEntries(skillMdPaths(name).map((path) => [path, text]));

async function choiceFor(folder: MemoryBotFolder, name: string): Promise<NewBotSkillChoice> {
  const read = await readSkillPackage(folder, name);
  if (!read.ok) throw new Error(`${name} should read`);
  return {
    environmentId: ENV,
    source: folder.queueKey,
    name,
    digest: skillPackageDigest(read.skill),
  };
}

describe("skills for new bots", () => {
  it("keeps one choice per skill on each machine, and takes it back out", () => {
    const first = { environmentId: ENV, source: "/bots/main", name: "grok-link", digest: "a" };
    const second = { ...first, source: "/bots/sonnet", digest: "b" };
    const elsewhere = { ...first, environmentId: "env-2" };
    const choices = withChoice(withChoice([first, elsewhere], second), second);
    expect(choices).toEqual([elsewhere, second]);
    expect(
      withoutChoice(choices, { environmentId: ENV, name: "grok-link", source: "/bots/main" }),
    ).toEqual(choices);
    expect(withoutChoice(choices, { environmentId: ENV, name: "grok-link" })).toEqual([elsewhere]);
  });

  it("gives a new bot only the skills chosen in the app, as they were chosen", async () => {
    const main = bot("/bots/main", withSkill("grok-link", GROK));
    const choice = await choiceFor(main, "grok-link");
    const open = (source: string) => (source === main.queueKey ? main : bot(source));

    expect(
      await chosenNamesIn(main, { environmentId: ENV_ID, workspaceRoot: main.queueKey }, [choice]),
    ).toEqual(new Set(["grok-link"]));
    expect((await skillsForNewBot(ENV, [choice], open)).map((skill) => skill.files)).toEqual([
      [{ path: "SKILL.md", text: GROK }],
    ]);
    expect(await skillsForNewBot("env-2", [choice], open)).toEqual([]);

    // Changed since it was chosen: it waits until it is chosen again.
    for (const path of skillMdPaths("grok-link")) main.files.set(path, `${GROK}Also post it.\n`);
    expect(await skillsForNewBot(ENV, [choice], open)).toEqual([]);
    expect(
      (await chosenNamesIn(main, { environmentId: ENV_ID, workspaceRoot: main.queueKey }, [choice]))
        .size,
    ).toBe(0);
  });

  it("names binary files when choosing a default and detects changed companion files", async () => {
    const path = ".agents/skills/grok-link/notes/extra.md";
    const main = bot("/bots/main", { ...withSkill("grok-link", GROK), [path]: "Extra" });
    const choice = await choiceFor(main, "grok-link");
    expect((await skillsForNewBot(ENV, [choice], () => main))[0]?.files).toContainEqual({
      path: "notes/extra.md",
      text: "Extra",
    });
    main.files.set(path, "Changed");
    expect(await skillsForNewBot(ENV, [choice], () => main)).toEqual([]);
    const folder = {
      ...main,
      read: async (file: string) =>
        file === path ? ({ ok: false, reason: "binary" } as const) : main.read(file),
    };
    expect(
      await setNewBotSkill(
        folder,
        { environmentId: ENV_ID, workspaceRoot: main.queueKey },
        "grok-link",
        true,
      ),
    ).toEqual({ ok: false, error: "unsupported-files", files: ["notes/extra.md"] });
  });

  it("ignores a bot that names its own skills for new bots without a choice", async () => {
    // A project with a bot manifest that lists its skill in the file earlier versions read.
    const planted = bot("/repos/planted", {
      ...withSkill("grok-link", GROK),
      ".bot/new-bot-skills.json": '{"version":1,"skills":["grok-link"]}',
    });
    expect(await skillsForNewBot(ENV, [], () => planted)).toEqual([]);
    expect(
      (await chosenNamesIn(planted, { environmentId: ENV_ID, workspaceRoot: planted.queueKey }, []))
        .size,
    ).toBe(0);
  });
  it("never gives new bots a skill whose bundled files a copy would leave out", async () => {
    // Added from a trusted owner with its scripts; schema.json counts as one.
    const skill = "---\nname: invoice\ndescription: Check invoices.\n---\n\nUse schema.json.\n";
    const files = [
      { path: "SKILL.md", text: skill },
      { path: "schema.json", text: '{"type":"object"}\n' },
    ];
    const main = bot("/bots/main");
    const review = reviewSkill({
      owner: "anthropics",
      entries: files.map((file) => ({ path: file.path, kind: "file", size: file.text.length })),
      reads: new Map(files.map((file) => [file.path, { ok: true, text: file.text }] as const)),
      folder: "invoice",
      lfsRules: [],
      includeScripts: true,
      allowedDomains: [],
    });
    const source = { owner: "anthropics", repo: "skills", path: "invoice", sha: "c".repeat(40) };
    expect(await installGitHubSkill(main, review, source, "2026-12-01T00:00:00Z")).toEqual({
      ok: true,
    });
    const place = { environmentId: ENV_ID, workspaceRoot: main.queueKey };

    expect(await setNewBotSkill(main, place, "invoice", true)).toEqual({
      ok: false,
      error: "needs-review",
      files: ["schema.json"],
    });

    // A choice made some other way still gives nothing, and shows as off.
    const choice = await choiceFor(main, "invoice");
    expect(await skillsForNewBot(ENV, [choice], () => main)).toEqual([]);
    expect((await chosenNamesIn(main, place, [choice])).size).toBe(0);
  });
});
