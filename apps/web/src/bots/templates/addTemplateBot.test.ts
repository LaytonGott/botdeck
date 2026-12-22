import { EnvironmentId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it, vi } from "vite-plus/test";

import type { CreateBotDeps } from "../newBot/createBot";
import { addTemplateBot, freeHandle } from "./addTemplateBot";
import { FIXTURE_GIST_ID, fixtureFetch } from "./templateFixture";
import { loadTemplate } from "./templateSource";

const environmentId = EnvironmentId.make("env-1");
const modelSelection = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");

function fakeDeps(existingFolders: string[] = []) {
  const written = new Map<string, Map<string, string>>();
  const deps = {
    owner: "",
    pathExists: vi.fn(async (_env, path: string) => existingFolders.includes(path)),
    createProject: vi.fn<CreateBotDeps["createProject"]>(async ({ workspaceRoot }) => ({
      projectId: ProjectId.make("project-" + workspaceRoot),
      workspaceRoot,
    })),
    writeFile: vi.fn<CreateBotDeps["writeFile"]>(async ({ cwd, relativePath, contents }) => {
      const files = written.get(cwd) ?? new Map<string, string>();
      files.set(relativePath, contents);
      written.set(cwd, files);
    }),
    startChat: vi.fn<CreateBotDeps["startChat"]>(async () => ({
      threadId: ThreadId.make("first-chat"),
    })),
    now: () => "2026-12-20T09:00:00.000Z",
  } satisfies CreateBotDeps;
  return { deps, written };
}

async function fixture() {
  const loaded = await loadTemplate(FIXTURE_GIST_ID, fixtureFetch());
  if (loaded.status !== "ready") throw new Error(loaded.status);
  return loaded.shared;
}

describe("addTemplateBot", () => {
  it("creates an independent bot from the template, filtered, that asks its new owner's name", async () => {
    const shared = await fixture();
    const { deps, written } = fakeDeps();
    const result = await addTemplateBot(
      deps,
      shared,
      { environmentId, modelSelection },
      "/home/sam/Bots",
      [],
    );
    expect(result.ok).toBe(true);
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: "X Writer", workspaceRoot: "/home/sam/Bots/x-writer" }),
    );
    const files = written.get("/home/sam/Bots/x-writer")!;
    const manifest = JSON.parse(files.get(".bot/bot.json")!);
    expect(manifest).toMatchObject({
      name: "X Writer",
      handle: "x-writer",
      avatar: { shape: "squircle", color: "violet" },
    });
    // Its own copy of the template's documents, in the bot's own folder.
    const agents = files.get("AGENTS.md")!;
    expect(agents).toContain("Draft X posts in the user's voice.");
    expect(agents).toContain("**Morning drafts** (weekdays 8am): Draft three posts.");
    expect(agents).toContain("- X");
    expect(files.get("GEMINI.md")).toBe(agents);
    expect(files.get("MEMORY.md")).toContain("- Short posts do better than threads.");
    for (const root of [".agents", ".claude"]) {
      expect(files.get(`${root}/skills/voice/SKILL.md`)).toContain("Match the user's tone.");
      expect(files.get(`${root}/skills/voice/examples.md`)).toBe("Keep it under 200 characters.");
      // The template cannot replace the built-in protocol skill.
      expect(files.get(`${root}/skills/bot-protocol/SKILL.md`)).not.toBe("Replaced protocol");
    }
    // The secret filter ran again on the download.
    const everything = [...files.values()].join("\n");
    expect(everything).not.toMatch(/sk-live|layton@example\.com|ghp_|Birthday|curl https/);
    expect([...files.keys()].some((path) => path.includes("scripts") || path === ".env")).toBe(
      false,
    );
    // The manifest is written last, so a half-written bot stays out of the roster.
    expect(deps.writeFile.mock.calls.at(-1)?.[0].relativePath).toBe(".bot/bot.json");
    const [chat] = deps.startChat.mock.calls[0]!;
    expect(chat.title).toBe("Bot Chat @x-writer");
    expect(chat.text).toContain("meeting your new owner for the first time");
    expect(chat.text).toContain("ask what to call them");
    expect(chat.text).toContain("Don't run commands, change files or use apps in this chat");
  });

  it("leaves out a template skill whose name one of the user's own skills already has", async () => {
    const shared = await fixture();
    const { deps, written } = fakeDeps();
    const own = "---\nname: voice\ndescription: Mine\n---\nMy own voice rules.";
    const result = await addTemplateBot(
      {
        ...deps,
        newBotSkills: async () => [
          { name: "voice", files: [{ path: "SKILL.md", text: own }], record: null },
        ],
      },
      shared,
      { environmentId, modelSelection },
      "/home/sam/Bots",
      [],
    );
    expect(result.ok).toBe(true);
    const files = written.get("/home/sam/Bots/x-writer")!;
    expect(files.get(".agents/skills/voice/SKILL.md")).toBe(own);
    expect(files.has(".agents/skills/voice/examples.md")).toBe(false);
    expect(files.get("AGENTS.md")).toContain("Draft X posts");
  });

  it("takes a new handle when the name is already used", async () => {
    const shared = await fixture();
    const { deps } = fakeDeps(["/home/sam/Bots/x-writer-2"]);
    const result = await addTemplateBot(
      deps,
      shared,
      { environmentId, modelSelection },
      "/home/sam/Bots",
      ["x-writer"],
    );
    expect(result.ok && result.handle).toBe("x-writer-3");
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ workspaceRoot: "/home/sam/Bots/x-writer-3" }),
    );
  });
});

describe("addTemplateBot failures", () => {
  it("finishes a half-written bot in its own folder instead of making a second one", async () => {
    const shared = await fixture();
    const { deps, written } = fakeDeps();
    const target = { environmentId, modelSelection };
    deps.writeFile.mockRejectedValueOnce(new Error("disk full"));
    const first = await addTemplateBot(deps, shared, target, "/home/sam/Bots", ["x-writer"]);
    expect(first).toMatchObject({ ok: false, step: "write-files", handle: "x-writer-2" });
    expect(deps.startChat).not.toHaveBeenCalled();

    const second = await addTemplateBot(
      deps,
      shared,
      target,
      "/home/sam/Bots",
      ["x-writer"],
      first,
    );
    expect(second).toMatchObject({ ok: true, handle: "x-writer-2" });
    expect(deps.createProject).toHaveBeenCalledOnce();
    expect(written.get("/home/sam/Bots/x-writer-2")!.get("AGENTS.md")).toContain("Draft X posts");
    expect(deps.startChat).toHaveBeenCalledOnce();
  });

  it("goes on under the same name when registering the project failed", async () => {
    const shared = await fixture();
    const { deps } = fakeDeps(["/home/sam/Bots/x-writer"]);
    const target = { environmentId, modelSelection };
    deps.createProject.mockRejectedValueOnce(new Error("timed out"));
    const first = await addTemplateBot(deps, shared, target, "/home/sam/Bots", []);
    expect(first).toMatchObject({ ok: false, step: "create-project", handle: "x-writer-2" });
    // The real deps report their own registered folder as free.
    deps.pathExists.mockResolvedValue(false);
    const second = await addTemplateBot(deps, shared, target, "/home/sam/Bots", [], first);
    expect(second).toMatchObject({ ok: true, handle: "x-writer-2" });
  });

  it("steps past a taken folder however many bots there already are", async () => {
    const shared = await fixture();
    const { deps } = fakeDeps(["/home/sam/Bots/x-writer"]);
    const others = Array.from({ length: 80 }, (_, index) => `bot-${index}`);
    const result = await addTemplateBot(
      deps,
      shared,
      { environmentId, modelSelection },
      "/home/sam/Bots",
      others,
    );
    expect(result).toMatchObject({ ok: true, handle: "x-writer-2" });
  });
});

it("picks a free handle", () => {
  expect(freeHandle("X Writer", [])).toBe("x-writer");
  expect(freeHandle("X Writer", ["x-writer", "x-writer-2"])).toBe("x-writer-3");
  expect(freeHandle("😀", [])).toBe("bot");
});
