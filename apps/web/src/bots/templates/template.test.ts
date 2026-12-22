import { expect, it } from "vite-plus/test";
import { fillTemplate } from "../botTemplate";
import { memoryBotFolder } from "../details/knowledge/memoryBotFolder";
import { makeBotManifest } from "../testing/fixtures";
import { draftPath, finishTemplate, readTemplate, root } from "./template";

it("writes only filtered documents from a bot with personal data, credentials and unsafe skills", async () => {
  const id = "01234567-1234-4123-8123-123456789abc";
  const files = fillTemplate({ name: "Scout", title: "Research", createdAt: "2026-12-18" });
  for (const dir of [".agents", ".claude"])
    expect(files[dir + "/skills/make-template/SKILL.md"]).toContain("name: make-template");
  const privateFiles = {
    "accounts/user.txt": "login",
    ".env": "API_KEY=sk-fake123456",
    "MEMORY.md": "[personal] Birthday on Friday",
    "runs/a.txt": "logs",
    "chats/hi.txt": "hi",
    "cert.pem": "private",
    "user.key": "secret",
    "code.py": "print(123)",
  };
  const folder = memoryBotFolder("fixture", {
    ...files,
    ...privateFiles,
    [draftPath(id)]: JSON.stringify({
      instructions:
        "Help Alyssa (@lyss) or alyssa@example.org.\nAPI_KEY=sk-fake123456\nUse primary sources.",
      memories: ["[personal] Birthday on Friday", "Prefer direct quotes."],
      skills: {
        ...privateFiles,
        "research/SKILL.md": "Find sources for lyss.",
        "research/notes.md": "github_pat_abcdef0123456789",
        "research/accounts/data.md": "login",
        "research/secret.txt": "binary\0",
        "research/run.md": "#!/bin/bash",
        "research/large.md": "😀".repeat(70000),
        "../outside.md": "outside",
        "Alyssa/private.md": "private",
      },
      apps: ["Calendar"],
      routines: [{ name: "Brief", schedule: "daily", prompt: "Ask Alyssa", token: "secret" }],
    }),
  });
  const template = await finishTemplate(folder, makeBotManifest({ name: "Alyssa’s scout" }), id, [
    "Alyssa",
    "lyss",
  ]);
  expect(await readTemplate(folder)).toEqual(template);
  expect(template.includes).toEqual({
    instructions: true,
    memories: 1,
    skills: ["research"],
    routines: ["Brief"],
    apps: ["Calendar"],
  });
  expect(template.leftOut).toEqual(expect.arrayContaining(["files", "redacted"]));
  const shared = [...folder.files].filter(([path]) => path.startsWith(root));
  expect(shared.map(([path]) => path.slice(root.length)).sort()).toEqual([
    ".agents/skills/research/SKILL.md",
    ".agents/skills/research/notes.md",
    "AGENTS.md",
    "memory/general.md",
    "routines.json",
    "template.json",
  ]);
  expect(JSON.stringify(shared)).not.toMatch(
    /alyssa|lyss|example.org|fake123|Friday|login|github_pat|outside|secret|binary/i,
  );
  expect(folder.files.get(root + "AGENTS.md")).toContain("introduce yourself");
  expect(folder.files.get(root + "memory/general.md")).toBe("- Prefer direct quotes.");
});

it.each([
  [
    "Ask DAN and Tom. Avoid dangerous commands. Use custom tools. Keep Édan and Dan_2.",
    "Ask the user and the user. Avoid dangerous commands. Use custom tools. Keep Édan and Dan_2.",
  ],
  [
    "Import sources from the web.\nPython projects use uv.\nnode versions vary.",
    "Import sources from the web.\nPython projects use uv.\nnode versions vary.",
  ],
])("preserves ordinary words in template instructions: %s", async (instructions, expected) => {
  const id = "01234567-1234-4123-8123-123456789abc";
  const folder = memoryBotFolder("prose", {
    [draftPath(id)]: JSON.stringify({
      instructions,
      memories: ["Import reference notes.", "python -m pip", "import { read } from 'fs'"],
      skills: {},
      routines: [],
      apps: [],
    }),
  });
  await finishTemplate(folder, makeBotManifest(), id, ["Dan Tom"]);
  expect(folder.files.get(root + "AGENTS.md")).toContain(expected);
  expect(folder.files.get(root + "memory/general.md")).toBe("- Import reference notes.");
});
