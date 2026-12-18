import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { useSyncExternalStore } from "react";

import "~/index.css";

import { removeLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

import { render } from "../../../../test/render";
import { EMPTY_RULES_BULLET, fillTemplate } from "../../botTemplate";
import type { Bot } from "../../botRoster";
import { useBotsScreenStore } from "../../screen/botsScreenStore";
import { BotPageWindow } from "../../screen/BotPageWindow";
import { makeBot } from "../../testing/fixtures";
import { skillMdPaths } from "./botSkills";
import { memoryFolderAt, resetMemoryFolders } from "./memoryBotFolder";
import {
  NEW_BOT_SKILLS_STORAGE_KEY,
  NewBotSkillChoices,
  readNewBotSkillChoices,
} from "./newBotSkills";
import { readSkillPackage, skillPackageDigest } from "./skillPackages";
import { installGitHubSkill } from "../skills/githubSkillActions";
import { reviewSkill } from "../skills/skillChecks";

const SCREENSHOTS = "../../../../../../.t3/screenshots/bot-p7gk";

const state = vi.hoisted(() => ({
  version: 0,
  listeners: new Set<() => void>(),
  bots: [] as Bot[],
}));

function changed() {
  state.version += 1;
  for (const listener of state.listeners) listener();
}

// AGENTS.md and the rest are read from the same in-memory folders the cards write to.
vi.mock(import("~/state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectEnvironment: {
      ...actual.projectEnvironment,
      readFile: ((target: unknown) => target) as never,
    },
  };
});
vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((target: { input?: { cwd?: string; relativePath?: string } } | null) => {
    useSyncExternalStore(
      (listener) => {
        state.listeners.add(listener);
        return () => state.listeners.delete(listener);
      },
      () => state.version,
    );
    const cwd = target?.input?.cwd ?? "";
    const text = memoryFolderAt(cwd).files.get(target?.input?.relativePath ?? "");
    return {
      data: { contents: text ?? "", exists: text !== undefined, truncated: false },
      isPending: false,
      isSuccess: true,
      error: null,
      refresh: () => {},
    };
  }) as never,
}));
vi.mock(import("./useBotFolder"), async () => {
  const { memoryBotFolderModule } = await import("./memoryBotFolder");
  return { ...memoryBotFolderModule(), refreshAgentsFile: () => changed() } as never;
});
vi.mock(import("../../useBots"), () => ({
  useBots: () => ({ bots: state.bots, isPending: false, hasFailedReads: false }),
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

const GROK = [
  "---",
  "name: grok-link",
  "description: How to message Grok Bot and how to answer it.",
  "---",
  "",
  "# Grok link",
  "",
].join("\n");
const WEEKLY =
  "---\nname: weekly-report\ndescription: When someone asks for the weekly report.\n---\n\nSend it.\n";

function setup(options: { description?: string } = {}) {
  resetMemoryFolders();
  removeLocalStorageItem(NEW_BOT_SKILLS_STORAGE_KEY);
  const scout = makeBot({
    handle: "scout",
    name: "Scout",
    title: "Tracks down sources",
    manifest: {
      description: options.description ?? "",
      avatar: { shape: "circle", color: "cyan" },
    },
  });
  const main = makeBot({ handle: "main", name: "Main", title: "Your main bot" });
  const template = (name: string) =>
    fillTemplate({ name, title: "Helper", createdAt: "2026-12-18T00:00:00Z" });
  const folder = memoryFolderAt(scout.project.workspaceRoot, template("Scout"));
  const mainFolder = memoryFolderAt(main.project.workspaceRoot, {
    ...template("Main"),
    ...Object.fromEntries(skillMdPaths("grok-link").map((path) => [path, GROK])),
  });
  state.bots = [scout, main];
  useBotsScreenStore.getState().setDetailsTab("knowledge");
  const initial = useBotsScreenStore.getInitialState();
  return {
    scout,
    folder,
    mainFolder,
    [Symbol.dispose]: () => {
      useBotsScreenStore.setState(initial, true);
      resetMemoryFolders();
      removeLocalStorageItem(NEW_BOT_SKILLS_STORAGE_KEY);
      state.bots = [];
    },
  };
}

function placed(bot: Bot) {
  useBotsScreenStore.setState({ detailsOpen: true });
  return <BotPageWindow bot={bot} />;
}

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

function text(testId: string): string {
  return document.querySelector(`[data-testid='${testId}']`)?.textContent ?? "";
}

function rows(testId: string): string[] {
  return [...document.querySelectorAll(`[data-testid='${testId}']`)].map(
    (row) => row.textContent ?? "",
  );
}

describe("Knowledge cards", () => {
  it("shows the empty states", async () => {
    using ctx = setup();
    await page.viewport(1277, 736);
    await using _screen = await render(placed(ctx.scout));

    // The skill every bot has is a note, not a row.
    await expect.element(page.getByText("Plus 1 built-in skill every bot has.")).toBeVisible();
    await expect.element(page.getByTestId("bot-skill-bot-protocol")).not.toBeInTheDocument();
    await expect.element(page.getByText("No skills yet")).toBeVisible();
    expect(rows("bot-rule")).toEqual([]);
    await expect.element(page.getByRole("button", { name: "+ Add rule" })).toBeVisible();
    await expect.element(page.getByText("No references yet")).toBeVisible();
    await screenshotBothThemes("knowledge-empty");
    await page.getByTestId("bot-details-scroll").element().scrollTo({ top: 10_000 });
    await screenshotBothThemes("knowledge-empty-bottom");
  });

  it("adds a rule and removes it, writing AGENTS.md and GEMINI.md", async () => {
    using ctx = setup();
    const before = ctx.folder.files.get("AGENTS.md")!;
    await using _screen = await render(placed(ctx.scout));

    await page.getByRole("button", { name: "+ Add rule" }).click();
    await page.getByRole("textbox", { name: "New rule" }).fill("Ask before posting anything.");
    await page.getByRole("button", { name: "Add rule", exact: true }).click();

    await expect.poll(() => rows("bot-rule")).toEqual(["Ask before posting anything."]);
    const agents = ctx.folder.files.get("AGENTS.md")!;
    expect(agents).toContain("## Your rules\n\n- Ask before posting anything.\n");
    expect(agents).not.toContain(EMPTY_RULES_BULLET);
    expect(ctx.folder.files.get("GEMINI.md")).toBe(agents);
    // Adding puts the field away, back to the quiet add row.
    await expect.element(page.getByRole("button", { name: "+ Add rule" })).toBeVisible();

    await page.getByRole("button", { name: "More for rule: Ask before posting anything." }).click();
    await page.getByRole("menuitem", { name: "Remove rule" }).click();
    await expect.poll(() => rows("bot-rule")).toEqual([]);
    expect(ctx.folder.files.get("AGENTS.md")).toBe(before);
  });

  it("gives the new rule field its own row at phone width in a long language", async () => {
    using ctx = setup();
    await page.viewport(390, 736);
    await using _screen = await render(placed(ctx.scout), { locale: "de" });

    await page.getByRole("button", { name: "+ Regel hinzufügen" }).click();
    const field = page.getByRole("textbox", { name: "Neue Regel" }).element();
    const add = page.getByRole("button", { name: "Regel hinzufügen", exact: true }).element();
    const editAll = page.getByRole("button", { name: "Alle Regeln bearbeiten" }).element();
    const box = field.getBoundingClientRect();
    const row = field.closest("form")!.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(row.width * 0.8);
    for (const button of [add, editAll]) {
      const rect = button.getBoundingClientRect();
      expect(rect.top).toBeGreaterThanOrEqual(box.bottom);
      expect(rect.right).toBeLessThanOrEqual(row.right);
    }
  });

  it("adds a new skill and one from another bot, under friendly names", async () => {
    using ctx = setup();
    await page.viewport(1277, 736);
    await using _screen = await render(placed(ctx.scout));
    await expect.element(page.getByText("No skills yet")).toBeVisible();

    await page.getByRole("button", { name: "Add a skill" }).click();
    await page.getByRole("menuitem", { name: "New skill" }).click();
    await page.getByLabelText("Name").fill("Weekly Report");
    await expect.element(page.getByText("Saved as weekly-report")).toBeVisible();
    await page.getByLabelText("When to use it").fill("When someone asks for the weekly report.");
    await page.getByLabelText("What to do").fill("1. Collect what got done.\n2. Send it.");
    await screenshotBothThemes("new-skill-dialog");
    await page.getByRole("button", { name: "Add skill" }).click();

    await expect.element(page.getByTestId("bot-skill-weekly-report")).toBeVisible();
    const written = [
      "---",
      "name: weekly-report",
      "description: When someone asks for the weekly report.",
      "---",
      "",
      "1. Collect what got done.",
      "2. Send it.",
      "",
    ].join("\n");
    for (const path of skillMdPaths("weekly-report")) {
      expect(ctx.folder.files.get(path)).toBe(written);
    }

    await page.getByRole("button", { name: "Add a skill" }).click();
    await page.getByRole("menuitem", { name: "Add from your skills" }).click();
    await expect.poll(() => text("your-skill-grok-link")).toContain("In Main");
    await screenshotBothThemes("your-skills-dialog");
    await page.getByRole("button", { name: "Add grok-link" }).click();
    await expect.element(page.getByTestId("your-skill-grok-link")).not.toBeInTheDocument();
    for (const path of skillMdPaths("grok-link")) expect(ctx.folder.files.get(path)).toBe(GROK);
    await page.getByRole("button", { name: "Done" }).click();
    await expect.element(page.getByTestId("bot-skill-grok-link")).toBeVisible();
    expect(rows("bot-skill-weekly-report")).toEqual(["Weekly report"]);
    expect(rows("bot-skill-grok-link")).toEqual(["Grok link"]);
  });

  it("gives a skill to new bots and removes another, from each skill's own page", async () => {
    using ctx = setup();
    for (const path of skillMdPaths("grok-link")) ctx.folder.files.set(path, GROK);
    for (const path of skillMdPaths("weekly-report")) ctx.folder.files.set(path, WEEKLY);
    await using _screen = await render(placed(ctx.scout));

    await page.getByTestId("bot-skill-grok-link").click();
    await page.getByRole("switch", { name: "Give new bots this skill" }).click();
    // The choice lives in the app, tied to this bot and the skill as it is now.
    await expect
      .poll(() => readNewBotSkillChoices())
      .toEqual([
        {
          environmentId: ctx.scout.project.environmentId,
          source: ctx.scout.project.workspaceRoot,
          name: "grok-link",
          digest: expect.any(String),
        },
      ]);
    expect([...ctx.folder.files.keys()].some((path) => path.includes("new-bot"))).toBe(false);
    await expect
      .element(page.getByRole("switch", { name: "Give new bots this skill" }))
      .toBeChecked();
    await page.getByRole("button", { name: "Back" }).click();

    await page.getByTestId("bot-skill-weekly-report").click();
    await page.getByTestId("bot-skill-remove").click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect.element(page.getByTestId("bot-skill-grok-link")).toBeVisible();
    await expect.element(page.getByTestId("bot-skill-weekly-report")).not.toBeInTheDocument();
    for (const path of skillMdPaths("weekly-report")) expect(ctx.folder.files.get(path)).toBe("");
  });

  it("opens the built-in skill read-only from the note under Skills", async () => {
    using ctx = setup();
    await using _screen = await render(placed(ctx.scout));

    await page.getByRole("button", { name: "Plus 1 built-in skill every bot has." }).click();
    const detail = page.getByTestId("bot-skill-detail");
    await expect.element(detail.getByText("Built in")).toBeVisible();
    await expect.element(page.getByTestId("bot-skill-remove")).not.toBeInTheDocument();
    await expect.element(page.getByRole("switch")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Back" }).click();
    await expect.element(page.getByTestId("bot-skills-built-in")).toBeVisible();
    await expect.element(page.getByTestId("bot-skill-bot-protocol")).not.toBeInTheDocument();
  });

  it("refuses to copy a skill that would lose files, naming them", async () => {
    using ctx = setup();
    const invoice = "---\nname: invoice\ndescription: Check invoices.\n---\n\nUse schema.json.\n";
    const files = [
      { path: "SKILL.md", text: invoice },
      { path: "schema.json", text: '{"type":"object"}\n' },
    ];
    const review = reviewSkill({
      owner: "anthropics",
      entries: files.map((file) => ({ path: file.path, kind: "file", size: file.text.length })),
      reads: new Map(files.map((file) => [file.path, { ok: true, text: file.text }] as const)),
      folder: "invoice",
      lfsRules: [],
      includeScripts: true,
      allowedDomains: [],
    });
    const source = { owner: "anthropics", repo: "skills", path: "invoice", sha: "e".repeat(40) };
    expect(
      await installGitHubSkill(ctx.mainFolder, review, source, "2026-12-01T00:00:00Z"),
    ).toEqual({ ok: true });
    const before = new Map(ctx.folder.files);
    await using _screen = await render(placed(ctx.scout));

    await page.getByRole("button", { name: "Add a skill" }).click();
    await page.getByRole("menuitem", { name: "Add from your skills" }).click();
    await page.getByRole("button", { name: "Add invoice" }).click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Copies of this skill would leave out schema.json, which need a fresh GitHub review. Add it from GitHub on each bot instead.",
      );
    expect(ctx.folder.files).toEqual(before);
  });

  it("adds a link and a file as references and removes one", async () => {
    using ctx = setup();
    await using _screen = await render(placed(ctx.scout));

    await page.getByRole("button", { name: "Add a reference" }).click();
    await page.getByRole("menuitem", { name: "Link" }).click();
    await page.getByLabelText("Link").fill("example.com/style");
    await page.getByLabelText("Short label").fill("Style guide");
    await page.getByRole("button", { name: "Add link" }).click();
    await expect.poll(() => rows("bot-reference")).toEqual(["Style guideexample.com"]);

    const input = page.getByTestId("bot-reference-file-input");
    await input.upload(new File(["# Brand\n"], "Brand Guide.md", { type: "text/markdown" }));
    await expect.poll(() => rows("bot-reference").length).toBe(2);
    expect(ctx.folder.files.get("references/Brand-Guide.md")).toBe("# Brand\n");
    expect(ctx.folder.files.get("AGENTS.md")).toContain(
      "## References\n\nFiles and links to know about. Open one when the work needs it.\n\n- [Style guide](https://example.com/style)\n- [Brand Guide.md](references/Brand-Guide.md)\n",
    );

    await page.getByRole("button", { name: "More for reference: Style guide" }).click();
    await page.getByRole("menuitem", { name: "Remove reference" }).click();
    await expect
      .poll(() => rows("bot-reference"))
      .toEqual(["Brand Guide.mdreferences/Brand-Guide.md"]);
    expect(ctx.folder.files.get("AGENTS.md")).not.toContain("Style guide");
  });

  it("screenshots a bot with skills, rules and references", async () => {
    using ctx = setup({ description: "Finds primary sources and checks every number twice." });
    const agents = [
      ctx.folder.files
        .get("AGENTS.md")!
        .replace(
          EMPTY_RULES_BULLET,
          "- Ask before posting anything in public.\n- Link the source under every claim.",
        ),
      "## References",
      "",
      "Files and links to know about. Open one when the work needs it.",
      "",
      "- [Style guide](https://example.com/style)",
      "- [Brand voice](references/brand-voice.md)",
      "",
    ].join("\n");
    ctx.folder.files.set("AGENTS.md", agents);
    for (const path of skillMdPaths("grok-link")) ctx.folder.files.set(path, GROK);
    const grok = await readSkillPackage(ctx.folder, "grok-link");
    if (!grok.ok) throw new Error("grok-link should read");
    setLocalStorageItem(
      NEW_BOT_SKILLS_STORAGE_KEY,
      [
        {
          environmentId: ctx.scout.project.environmentId,
          source: ctx.scout.project.workspaceRoot,
          name: "grok-link",
          digest: skillPackageDigest(grok.skill),
        },
      ],
      NewBotSkillChoices,
    );
    await page.viewport(1277, 736);
    await using _screen = await render(placed(ctx.scout));

    await expect.poll(() => text("bot-skill-grok-link")).toBe("Grok link");
    await expect.poll(() => rows("bot-rule").length).toBe(2);
    await expect.poll(() => rows("bot-reference").length).toBe(2);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1277);
    await screenshotBothThemes("knowledge-filled");
    page.getByTestId("bot-references-card").element().scrollIntoView({ block: "center" });
    await screenshotBothThemes("knowledge-filled-references");
  });
});
