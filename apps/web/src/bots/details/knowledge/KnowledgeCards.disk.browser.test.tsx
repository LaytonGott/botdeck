import { describe, expect, it, vi } from "vite-plus/test";
import { commands, page } from "vite-plus/test/browser";
import { useSyncExternalStore } from "react";

import "~/index.css";

import { render } from "../../../../test/render";
import { EMPTY_RULES_BULLET, fillTemplate } from "../../botTemplate";
import type { Bot } from "../../botRoster";
import { useBotsScreenStore } from "../../screen/botsScreenStore";
import { makeBot, makeBotProject } from "../../testing/fixtures";
import { BotDetailsPanel } from "../BotDetailsPanel";
import { skillMdPaths } from "./botSkills";

/**
 * The cards with the real folder adapter: its reads, writes and listings go to files in an
 * isolated folder on disk (paths are from apps/web), and the test reads those files back itself.
 */
const disk = vi.hoisted(() => ({
  root: "../../.t3/test-bot-p7gk/disk",
  version: 0,
  listeners: new Set<() => void>(),
  /** Cached reads for the instructions query: undefined while loading, null when missing. */
  cache: new Map<string, string | null | undefined>(),
  folders: new Map<string, Set<string>>(),
  written: new Set<string>(),
  bots: [] as Bot[],
}));

function bump() {
  disk.version += 1;
  for (const listener of disk.listeners) listener();
}

async function readDisk(path: string): Promise<string | null> {
  try {
    return await commands.readFile(path);
  } catch {
    return null;
  }
}

async function writeDisk(path: string, text: string): Promise<void> {
  await commands.writeFile(path, text);
  disk.written.add(path);
  const parts = path.split("/");
  for (let index = 1; index < parts.length; index += 1) {
    const parent = parts.slice(0, index).join("/");
    const children = disk.folders.get(parent) ?? new Set<string>();
    children.add(parts[index]!);
    disk.folders.set(parent, children);
  }
}

type FileInput = { cwd: string; relativePath: string; contents?: string };
type ListInput = { cwd: string; directoryPath: string };

const onDisk = (cwd: unknown) => typeof cwd === "string" && cwd.startsWith(disk.root);

// The project RPCs answer from disk for this test's folder; everything else goes on as usual.
vi.mock(import("@t3tools/client-runtime/state/runtime"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    runAtomCommand: (async (...args: Parameters<typeof actual.runAtomCommand>) => {
      const request = args[2] as { input?: FileInput } | undefined;
      const input = request?.input;
      if (!input || !onDisk(input.cwd)) return actual.runAtomCommand(...args);
      const path = `${input.cwd}/${input.relativePath}`;
      if (typeof input.contents === "string") {
        await writeDisk(path, input.contents);
        return { _tag: "Success", value: { relativePath: input.relativePath } };
      }
      const text = await readDisk(path);
      return {
        _tag: "Success",
        value: { contents: text ?? "", exists: text !== null, truncated: false },
      };
    }) as never,
    executeAtomQuery: (async (...args: Parameters<typeof actual.executeAtomQuery>) => {
      const target = args[1] as unknown as { input?: ListInput } | undefined;
      const input = target?.input;
      if (!input || !onDisk(input.cwd) || typeof input.directoryPath !== "string") {
        return actual.executeAtomQuery(...args);
      }
      const names = disk.folders.get(`${input.cwd}/${input.directoryPath}`);
      if (!names) return { _tag: "Failure", cause: new Error("missing") };
      return {
        _tag: "Success",
        value: {
          entries: [...names]
            .filter((name) => disk.folders.has(`${input.cwd}/${input.directoryPath}/${name}`))
            .map((name) => ({ path: `${input.directoryPath}/${name}`, kind: "directory" })),
        },
      };
    }) as never,
  };
});
vi.mock(import("~/state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectEnvironment: {
      ...actual.projectEnvironment,
      readFile: ((target: unknown) => target) as never,
      listEntries: ((target: unknown) => target) as never,
    },
  };
});
vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((target: { input?: FileInput } | null) => {
    useSyncExternalStore(
      (listener) => {
        disk.listeners.add(listener);
        return () => disk.listeners.delete(listener);
      },
      () => disk.version,
    );
    const path = `${target?.input?.cwd ?? ""}/${target?.input?.relativePath ?? ""}`;
    if (!disk.cache.has(path)) {
      disk.cache.set(path, undefined);
      void readDisk(path).then((text) => {
        disk.cache.set(path, text);
        bump();
      });
    }
    const text = disk.cache.get(path);
    return {
      data: text === undefined ? null : { contents: text ?? "", exists: text !== null },
      isPending: text === undefined,
      isSuccess: text !== undefined,
      error: null,
      refresh: () => {},
    };
  }) as never,
}));
// The real adapter; only the cached instructions read is told to read again, as the app's is.
vi.mock(import("./useBotFolder"), async (original) => ({
  ...(await original()),
  refreshAgentsFile: (place: { workspaceRoot: string }) => {
    disk.cache.delete(`${place.workspaceRoot}/AGENTS.md`);
    bump();
  },
}));
vi.mock(import("../../useBots"), () => ({
  useBots: () => ({ bots: disk.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock(import("../skills/GitHubSkillsSection"), () => ({
  useGitHubSkills: () => ({ skills: [], refresh: () => {} }),
}));
vi.mock(import("../environment/useBotEnvironment"), () => ({
  useBotEnvironment: () => ({ environment: null, reload: () => {} }) as never,
}));
vi.mock(import("../../newBot/useBotMemory"), () => ({
  useBotMemory: () => ({ text: "# Memory\n", isPending: false, error: null }) as never,
}));
vi.mock(import("../../routines/RoutinesCard"), () => ({ RoutinesCard: () => null }));
vi.mock(import("../BotUsageCard"), () => ({ BotUsageCard: () => null }));

async function setup() {
  const workspaceRoot = `${disk.root}/scout`;
  const base = makeBot({ handle: "scout", name: "Scout", title: "Tracks down sources" });
  const scout: Bot = {
    ...base,
    project: makeBotProject({ ...base.project, workspaceRoot }),
  };
  const files = fillTemplate({ name: "Scout", title: "Helper", createdAt: "2026-12-18T00:00:00Z" });
  for (const [path, text] of Object.entries(files))
    await writeDisk(`${workspaceRoot}/${path}`, text);
  disk.bots = [scout];
  useBotsScreenStore.getState().setDetailsTab("knowledge");
  const initial = useBotsScreenStore.getInitialState();
  return {
    scout,
    workspaceRoot,
    template: files["AGENTS.md"]!,
    [Symbol.asyncDispose]: async () => {
      useBotsScreenStore.setState(initial, true);
      disk.bots = [];
      disk.cache.clear();
      disk.folders.clear();
      for (const path of disk.written) await commands.removeFile(path).catch(() => undefined);
      disk.written.clear();
    },
  };
}

describe("Knowledge cards on disk", () => {
  it("writes a rule and a new skill to the bot's files", async () => {
    await using ctx = await setup();
    await using _screen = await render(<BotDetailsPanel bot={ctx.scout} onClose={() => {}} />);

    await expect.element(page.getByText("Plus 2 built-in skills every bot has.")).toBeVisible();
    await page.getByRole("button", { name: "+ Add rule" }).click();
    await page.getByRole("textbox", { name: "New rule" }).fill("Ask before posting anything.");
    await page.getByRole("button", { name: "Add rule", exact: true }).click();
    await expect
      .poll(() => page.getByTestId("bot-rule").element().textContent)
      .toBe("Ask before posting anything.");

    const agents = await commands.readFile(`${ctx.workspaceRoot}/AGENTS.md`);
    expect(agents).toBe(ctx.template.replace(EMPTY_RULES_BULLET, "- Ask before posting anything."));
    expect(agents).not.toBe(ctx.template);
    expect(await commands.readFile(`${ctx.workspaceRoot}/GEMINI.md`)).toBe(agents);

    await page.getByRole("button", { name: "Add a skill" }).click();
    await page.getByRole("menuitem", { name: "New skill" }).click();
    await page.getByLabelText("Name").fill("Weekly Report");
    await page.getByLabelText("When to use it").fill("When someone asks for the weekly report.");
    await page.getByLabelText("What to do").fill("1. Collect what got done.");
    await page.getByRole("button", { name: "Add skill" }).click();
    await expect.element(page.getByTestId("bot-skill-weekly-report")).toBeVisible();

    const skill = [
      "---",
      "name: weekly-report",
      "description: When someone asks for the weekly report.",
      "---",
      "",
      "1. Collect what got done.",
      "",
    ].join("\n");
    for (const path of skillMdPaths("weekly-report")) {
      expect(await commands.readFile(`${ctx.workspaceRoot}/${path}`)).toBe(skill);
    }
  });
});
