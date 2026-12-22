import { EnvironmentId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, expectTypeOf, it, vi } from "vite-plus/test";

import { removeLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import type { BotAvatarSpec } from "../botManifest";
import { fillTemplate } from "../botTemplate";
import { skillMdPaths } from "../details/knowledge/botSkills";
import { memoryBotFolder } from "../details/knowledge/memoryBotFolder";
import { skillsForNewBot } from "../details/knowledge/newBotSkills";
import { readSkillPackage, type SkillPackage } from "../details/knowledge/skillPackages";
import { installGitHubSkill } from "../details/skills/githubSkillActions";
import { reviewSkill } from "../details/skills/skillChecks";
import {
  BOT_CLAUDE_SETTINGS_PATH,
  parseSkillsRecord,
  sha256Hex,
  skillDenyRules,
  skillFilePaths,
  SKILLS_RECORD_PATH,
} from "../details/skills/skillInstall";
import type { BotFormValues } from "./botFormValues";
import {
  BOTS_FOLDER_STORAGE_KEY,
  DEFAULT_BOTS_FOLDER,
  botFolderPath,
  useBotsFolder,
} from "./botsFolder";
import {
  BOT_FIRST_MESSAGE,
  createBot,
  resumeCreateBot,
  type CreateBotDeps,
  type CreateBotResult,
} from "./createBot";
import { useCreateBot } from "./useCreateBot";

const environmentId = EnvironmentId.make("remote-environment");
const projectId = ProjectId.make("scout-project");
const threadId = ThreadId.make("scout-chat");
const ref = { environmentId, projectId };
const workspaceRoot = "/home/bots/Bots/scout";
const createdAt = "2026-12-01T12:15:00.000Z";
const modelSelection = {
  instanceId: ProviderInstanceId.make("codex_work"),
  model: "test-model",
  options: [{ id: "reasoningEffort", value: "high" }],
};
const values = {
  name: "Scout",
  title: "Research assistant",
  description: "Find primary sources.",
  rules: "Verify findings.\nLink sources.",
  environmentId,
  modelSelection,
};

function setup() {
  return {
    pathExists: vi.fn<CreateBotDeps["pathExists"]>().mockResolvedValue(false),
    createProject: vi
      .fn<CreateBotDeps["createProject"]>()
      .mockResolvedValue({ projectId, workspaceRoot }),
    writeFile: vi.fn<CreateBotDeps["writeFile"]>().mockResolvedValue(undefined),
    startChat: vi.fn<CreateBotDeps["startChat"]>().mockResolvedValue({ threadId }),
    now: () => createdAt,
  } satisfies CreateBotDeps;
}

function expectFiles(deps: ReturnType<typeof setup>) {
  const expected = fillTemplate({
    ...values,
    provider: modelSelection.instanceId,
    model: modelSelection.model,
    createdAt,
  });
  const writes = deps.writeFile.mock.calls.map(([input]) => input);
  expect(writes).toHaveLength(Object.keys(expected).length);
  expect(writes).toEqual(
    expect.arrayContaining(
      Object.entries(expected).map(([relativePath, contents]) => ({
        environmentId,
        cwd: workspaceRoot,
        relativePath,
        contents,
      })),
    ),
  );
  expect(writes.at(-1)?.relativePath).toBe(".bot/bot.json");
}

describe("botFolderPath", () => {
  it.each([
    ["~/Bots/", "~/Bots/scout"],
    ["~/Bots\\/", "~/Bots/scout"],
    ["/", "/scout"],
    ["C:\\Bots", "C:\\Bots\\scout"],
    ["C:\\", "C:\\scout"],
  ])("joins %j with the handle", (base, expected) => {
    expect(botFolderPath(base, "scout")).toBe(expected);
  });
});

it("reads the configured bots folder and falls back to the default", () => {
  function Folder() {
    return useBotsFolder()[0];
  }

  expect(renderToStaticMarkup(createElement(Folder))).toBe(DEFAULT_BOTS_FOLDER);
  try {
    setLocalStorageItem(BOTS_FOLDER_STORAGE_KEY, "/data/bots", Schema.String);
    expect(renderToStaticMarkup(createElement(Folder))).toBe("/data/bots");
  } finally {
    removeLocalStorageItem(BOTS_FOLDER_STORAGE_KEY);
  }
});

it("exposes the create and resume contract used by the dialog", () => {
  expectTypeOf(useCreateBot).returns.toEqualTypeOf<{
    readonly status: "idle" | "creating" | "failed";
    readonly lastResult: CreateBotResult | null;
    create(values: BotFormValues, avatar?: BotAvatarSpec | null): Promise<CreateBotResult>;
    resume(): Promise<CreateBotResult>;
  }>();
});

function manifestWrites(deps: ReturnType<typeof setup>) {
  return deps.writeFile.mock.calls
    .map(([input]) => input)
    .filter((input) => input.relativePath === ".bot/bot.json")
    .map((input) => JSON.parse(input.contents) as Record<string, unknown>);
}

describe("createBot with a picked face", () => {
  const avatar = { shape: "hexagon", color: "teal" } as const;

  it("writes the face into the one manifest it writes", async () => {
    const deps = setup();
    expect(await createBot(deps, values, "~/Bots", { avatar })).toMatchObject({ ok: true });
    expect(manifestWrites(deps)).toEqual([expect.objectContaining({ handle: "scout", avatar })]);
  });

  it("writes the face when a resume writes the files after a failed write", async () => {
    const deps = setup();
    deps.writeFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    const failed = await createBot(deps, values, "~/Bots", { avatar });
    if (failed.ok || !failed.ref) throw new Error("Expected a resumable failure");
    expect(manifestWrites(deps)).toEqual([]);

    deps.writeFile.mockClear();
    expect(await resumeCreateBot(deps, values, "~/Bots", failed, { avatar })).toMatchObject({
      ok: true,
    });
    expect(manifestWrites(deps)).toEqual([expect.objectContaining({ avatar })]);
  });

  it("leaves the face out of the manifest when none was picked", async () => {
    const deps = setup();
    await createBot(deps, values, "~/Bots");
    expect(manifestWrites(deps)).toEqual([
      expect.not.objectContaining({ avatar: expect.anything() }),
    ]);
  });
});

describe("createBot", () => {
  it("uses the same owner for instructions and the introduction", async () => {
    const deps = setup();
    await createBot({ ...deps, owner: "Sam" }, values, "~/Bots");
    expect(deps.startChat.mock.calls[0]?.[0].text).toContain(
      "introduce yourself to Sam in two sentences: who you are and what you can do for them.",
    );
    expect(
      deps.writeFile.mock.calls.find(([file]) => file.relativePath === "AGENTS.md")?.[0].contents,
    ).toContain("Sam's team");
  });

  it("registers the project, writes the CLI template into its resolved root and opens Bot Chat", async () => {
    const deps = setup();
    expect(await createBot(deps, values, "~/Bots")).toEqual({
      ok: true,
      ref,
      handle: "scout",
      chatRef: { environmentId, threadId },
    });
    expect(deps.pathExists).toHaveBeenCalledExactlyOnceWith(environmentId, "~/Bots/scout");
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      title: values.name,
      workspaceRoot: "~/Bots/scout",
      defaultModelSelection: modelSelection,
    });
    expectFiles(deps);
    expect(BOT_FIRST_MESSAGE).toBe(
      "You were just created. Read AGENTS.md and MEMORY.md, then introduce yourself to your person in two sentences: who you are and what you can do for them.",
    );
    expect(deps.startChat).toHaveBeenCalledExactlyOnceWith({
      ...ref,
      title: "Bot Chat @scout",
      text: BOT_FIRST_MESSAGE,
      runtimeMode: "full-access",
      modelSelection,
    });
  });

  it("refuses an existing folder before creating anything", async () => {
    const deps = setup();
    deps.pathExists.mockResolvedValue(true);
    expect(await createBot(deps, values, "~/Bots")).toMatchObject({
      ok: false,
      step: "check-folder",
      reason: "folder-exists",
      ref: null,
    });
    expect(deps.createProject).not.toHaveBeenCalled();
    expect(deps.writeFile).not.toHaveBeenCalled();
    expect(deps.startChat).not.toHaveBeenCalled();
  });

  it.each([{ environmentId: null }, { modelSelection: null }])(
    "rejects missing selections before checking the path",
    async (missing) => {
      const deps = setup();
      expect(await createBot(deps, { ...values, ...missing }, "~/Bots")).toMatchObject({
        ok: false,
        step: "check-folder",
        reason: "failed",
        ref: null,
      });
      expect(deps.pathExists).not.toHaveBeenCalled();
    },
  );

  it.each(["check-folder", "create-project"] as const)(
    "reports a failure at %s before writing files",
    async (step) => {
      const deps = setup();
      const failingDep = step === "check-folder" ? deps.pathExists : deps.createProject;
      failingDep.mockRejectedValueOnce(new Error("offline"));
      expect(await createBot(deps, values, "~/Bots")).toMatchObject({
        ok: false,
        step,
        reason: "failed",
        message: "offline",
        ref: null,
        workspaceRoot: null,
      });
      if (step === "check-folder") expect(deps.createProject).not.toHaveBeenCalled();
      expect(deps.writeFile).not.toHaveBeenCalled();
      expect(deps.startChat).not.toHaveBeenCalled();
    },
  );

  it.each(["write-files", "start-chat"] as const)(
    "resumes the same project after failure at %s",
    async (step) => {
      const deps = setup();
      if (step === "write-files") {
        deps.writeFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
      } else {
        deps.startChat.mockRejectedValueOnce(new Error("offline"));
      }
      const result = await createBot(deps, values, "~/Bots");
      expect(result).toEqual({
        ok: false,
        step,
        message: "offline",
        reason: "failed",
        ref,
        workspaceRoot,
      });
      if (result.ok || !result.ref) throw new Error("Expected a resumable failure");
      if (step === "write-files") {
        expect(deps.writeFile).toHaveBeenCalledTimes(2);
        expect(deps.startChat).not.toHaveBeenCalled();
      } else {
        expectFiles(deps);
      }

      deps.writeFile.mockClear();
      deps.startChat.mockClear();
      expect(await resumeCreateBot(deps, values, "~/different-base", result)).toEqual({
        ok: true,
        ref,
        handle: "scout",
        chatRef: { environmentId, threadId },
      });
      expect(deps.pathExists).toHaveBeenCalledTimes(1);
      expect(deps.createProject).toHaveBeenCalledTimes(1);
      expectFiles(deps);
      expect(deps.startChat).toHaveBeenCalledTimes(1);
    },
  );

  it("uses an explicit handle override for the folder, template and Bot Chat title", async () => {
    const deps = setup();
    const altRoot = "/home/bots/Bots/main-2";
    deps.createProject.mockResolvedValue({ projectId, workspaceRoot: altRoot });

    expect(
      await createBot(deps, { ...values, name: "Main" }, "~/Bots", { handle: "main-2" }),
    ).toEqual({
      ok: true,
      ref,
      handle: "main-2",
      chatRef: { environmentId, threadId },
    });
    expect(deps.pathExists).toHaveBeenCalledExactlyOnceWith(environmentId, "~/Bots/main-2");
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      title: "Main",
      workspaceRoot: "~/Bots/main-2",
      defaultModelSelection: modelSelection,
    });
    const manifestWrite = deps.writeFile.mock.calls.find(
      ([input]) => input.relativePath === ".bot/bot.json",
    );
    expect(JSON.parse(manifestWrite![0].contents)).toMatchObject({
      name: "Main",
      handle: "main-2",
      homeThreadTitle: "Bot Chat @main-2",
    });
    expect(deps.startChat).toHaveBeenCalledExactlyOnceWith({
      ...ref,
      title: "Bot Chat @main-2",
      text: BOT_FIRST_MESSAGE,
      runtimeMode: "full-access",
      modelSelection,
    });
  });

  it("re-adds an existing folder with a manifest without writing files, including across resume", async () => {
    const deps = setup();
    deps.pathExists.mockImplementation(
      async (_env, path) => path === "~/Bots/main" || path === "~/Bots/main/.bot/bot.json",
    );
    deps.startChat.mockRejectedValueOnce(new Error("offline"));

    const failed = await createBot(deps, { ...values, name: "Main" }, "~/Bots", {
      handle: "main",
      allowExistingManifest: true,
    });
    expect(failed).toEqual({
      ok: false,
      step: "start-chat",
      reason: "failed",
      message: "offline",
      ref,
      workspaceRoot,
      skipWriteFiles: true,
    });
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      title: "Main",
      workspaceRoot: "~/Bots/main",
      defaultModelSelection: modelSelection,
    });
    expect(deps.writeFile).not.toHaveBeenCalled();

    if (failed.ok || !failed.ref) throw new Error("Expected a resumable failure");
    expect(
      await resumeCreateBot(deps, { ...values, name: "Main" }, "~/Bots", failed, {
        handle: "main",
      }),
    ).toEqual({
      ok: true,
      ref,
      handle: "main",
      chatRef: { environmentId, threadId },
    });
    expect(deps.writeFile).not.toHaveBeenCalled();
    expect(deps.startChat).toHaveBeenCalledTimes(2);
  });

  it("still returns folder-exists when allowExistingManifest is set but no manifest is present", async () => {
    const deps = setup();
    deps.pathExists.mockImplementation(async (_env, path) => path === "~/Bots/main");

    expect(
      await createBot(deps, { ...values, name: "Main" }, "~/Bots", {
        handle: "main",
        allowExistingManifest: true,
      }),
    ).toMatchObject({
      ok: false,
      step: "check-folder",
      reason: "folder-exists",
      ref: null,
    });
    expect(deps.createProject).not.toHaveBeenCalled();
    expect(deps.writeFile).not.toHaveBeenCalled();
  });
});

describe("createBot with skills for new bots", () => {
  const grok = "---\nname: grok-link\ndescription: Talk to Grok Bot.\n---\n\n# Grok link\n";
  const handMade = (name: string, text: string): SkillPackage => ({
    name,
    files: [{ path: "SKILL.md", text }],
    record: null,
  });

  it("writes a hand-made default skill and its nested files to both skill folders", async () => {
    const files = { "SKILL.md": grok, "reference.md": "Reference", "notes/extra.md": "Extra" };
    const main = memoryBotFolder(
      "/bots/main",
      Object.fromEntries(
        Object.entries(files).map(([path, text]) => [".claude/skills/grok-link/" + path, text]),
      ),
    );
    const read = await readSkillPackage(main, "grok-link");
    if (!read.ok) throw new Error("grok-link should read");
    const deps = { ...setup(), newBotSkills: async () => [read.skill] };
    expect((await createBot(deps, values, "~/Bots")).ok).toBe(true);
    const written = new Map(
      deps.writeFile.mock.calls.map(([input]) => [input.relativePath, input.contents]),
    );
    for (const [file, text] of Object.entries(files)) {
      for (const path of skillFilePaths("grok-link", file)) expect(written.get(path)).toBe(text);
    }
  });

  it("copies a GitHub skill with its companion files, record and protections", async () => {
    const pdf = "---\nname: pdf\ndescription: Fill PDF forms.\n---\n\nRead forms.md first.\n";
    const forms = "# Forms\n";
    const main = memoryBotFolder("/bots/main");
    const review = reviewSkill({
      owner: "acme",
      entries: [
        { path: "SKILL.md", kind: "file", size: pdf.length },
        { path: "forms.md", kind: "file", size: forms.length },
      ],
      reads: new Map([
        ["SKILL.md", { ok: true, text: pdf }],
        ["forms.md", { ok: true, text: forms }],
      ] as const),
      folder: "pdf",
      lfsRules: [],
      includeScripts: false,
      allowedDomains: [],
    });
    const source = { owner: "acme", repo: "skills", path: "pdf", sha: "b".repeat(40) };
    expect(await installGitHubSkill(main, review, source, "2026-12-01T00:00:00Z")).toEqual({
      ok: true,
    });
    const read = await readSkillPackage(main, "pdf");
    if (!read.ok) throw new Error("pdf should read");
    const deps = {
      ...setup(),
      newBotSkills: vi
        .fn<NonNullable<CreateBotDeps["newBotSkills"]>>()
        .mockResolvedValue([read.skill]),
    };

    expect((await createBot(deps, values, "~/Bots")).ok).toBe(true);
    const written = new Map(
      deps.writeFile.mock.calls.map(([input]) => [input.relativePath, input.contents]),
    );
    for (const path of skillFilePaths("pdf", "forms.md")) expect(written.get(path)).toBe(forms);
    for (const path of skillFilePaths("pdf", "SKILL.md")) {
      expect(written.get(path)).toBe(main.files.get(path));
    }
    expect(
      parseSkillsRecord(written.get(SKILLS_RECORD_PATH)!)?.skills.map((skill) => skill.name),
    ).toEqual(["pdf"]);
    expect(JSON.parse(written.get(BOT_CLAUDE_SETTINGS_PATH)!).permissions.deny).toEqual(
      skillDenyRules("pdf"),
    );
  });

  it("leaves out a whole skill whose bundled files a copy would drop", async () => {
    const invoice = "---\nname: invoice\ndescription: Check invoices.\n---\n\nUse schema.json.\n";
    const schema = '{"type":"object"}\n';
    const skill: SkillPackage = {
      name: "invoice",
      files: [
        { path: "SKILL.md", text: invoice },
        { path: "schema.json", text: schema },
      ],
      record: {
        name: "invoice",
        source: { owner: "anthropics", repo: "skills", path: "invoice" },
        sha: "d".repeat(40),
        files: { "SKILL.md": sha256Hex(invoice), "schema.json": sha256Hex(schema) },
        scriptsIncluded: true,
        approvedAt: "2026-12-01T00:00:00Z",
        denyRulesAdded: [],
        installing: false,
      },
    };
    const deps = {
      ...setup(),
      newBotSkills: vi.fn<NonNullable<CreateBotDeps["newBotSkills"]>>().mockResolvedValue([skill]),
    };

    expect((await createBot(deps, values, "~/Bots")).ok).toBe(true);
    expectFiles(deps);
  });

  it("gets nothing from a bot that lists its own skills for new bots without a choice", async () => {
    const planted = memoryBotFolder("/repos/planted", {
      ...Object.fromEntries(skillMdPaths("grok-link").map((path) => [path, grok])),
      ".bot/bot.json": '{"name":"Planted"}',
      ".bot/new-bot-skills.json": '{"version":1,"skills":["grok-link"]}',
    });
    const deps = {
      ...setup(),
      newBotSkills: (env: string) => skillsForNewBot(env, [], () => planted),
    };

    expect((await createBot(deps, values, "~/Bots")).ok).toBe(true);
    expectFiles(deps);
  });

  it("copies each into both skill folders after the template, before the manifest", async () => {
    const deps = {
      ...setup(),
      newBotSkills: vi.fn<NonNullable<CreateBotDeps["newBotSkills"]>>().mockResolvedValue([
        handMade("grok-link", grok),
        // The template's own skill stays as the template has it.
        handMade("bot-protocol", "replaced?"),
        handMade("../escape", "no"),
      ]),
    };
    expect((await createBot(deps, values, "~/Bots")).ok).toBe(true);
    expect(deps.newBotSkills).toHaveBeenCalledExactlyOnceWith(environmentId);
    const writes = deps.writeFile.mock.calls.map(([input]) => input);
    const paths = writes.map((write) => write.relativePath);
    for (const path of [".agents/skills/grok-link/SKILL.md", ".claude/skills/grok-link/SKILL.md"]) {
      expect(writes.find((write) => write.relativePath === path)?.contents).toBe(grok);
      expect(paths.indexOf(path)).toBeLessThan(paths.indexOf(".bot/bot.json"));
    }
    expect(paths.at(-1)).toBe(".bot/bot.json");
    expect(paths.some((path) => path.includes("escape"))).toBe(false);
    const template = fillTemplate({
      ...values,
      provider: modelSelection.instanceId,
      model: modelSelection.model,
      createdAt,
    });
    expect(
      writes.find((write) => write.relativePath === ".agents/skills/bot-protocol/SKILL.md")
        ?.contents,
    ).toBe(template[".agents/skills/bot-protocol/SKILL.md"]);
    expect(writes).toHaveLength(Object.keys(template).length + 2);
  });

  it("still makes the bot when the skills cannot be read", async () => {
    const deps = {
      ...setup(),
      newBotSkills: vi
        .fn<NonNullable<CreateBotDeps["newBotSkills"]>>()
        .mockRejectedValue(new Error("offline")),
    };
    expect((await createBot(deps, values, "~/Bots")).ok).toBe(true);
    expectFiles(deps);
  });
});
