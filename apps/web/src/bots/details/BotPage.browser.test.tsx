import {
  DEFAULT_SERVER_SETTINGS,
  DEFAULT_UNIFIED_SETTINGS,
  ProviderDriverKind,
  ProviderInstanceId,
  ScheduledTaskId,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { Atom } from "effect/reactivity";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { TemplateReply } from "../templates/TemplateCard";
import { draftPath, requestId, readTemplate, root as templateRoot } from "../templates/template";
import { fillTemplate } from "../botTemplate";
import type { Bot } from "../botRoster";
import type { BotRoutinesState } from "../routines/useBotRoutines";
import { BotPageWindow } from "../screen/BotPageWindow";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { makeBot } from "../testing/fixtures";
import { withRuleAdded } from "./knowledge/agentsLists";
import { skillMdPaths } from "./knowledge/botSkills";
import { memoryFolderAt, resetMemoryFolders } from "./knowledge/memoryBotFolder";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-82j3/page";

const state = vi.hoisted(() => ({
  version: 0,
  start: vi.fn(async (_input: { input: { message: { text: string } } }) => ({ _tag: "Success" })),
  listeners: new Set<() => void>(),
  settings: null as unknown,
  routines: null as unknown,
}));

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
// The bot's files come from the same in-memory folder the cards write to.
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
    const text = memoryFolderAt(target?.input?.cwd ?? "").files.get(
      target?.input?.relativePath ?? "",
    );
    return {
      data: { contents: text ?? "", exists: text !== undefined, truncated: false },
      isPending: false,
      isSuccess: true,
      error: null,
      refresh: () => {},
    };
  }) as never,
}));
vi.mock(import("./knowledge/useBotFolder"), async () => {
  const { memoryBotFolderModule } = await import("./knowledge/memoryBotFolder");
  return memoryBotFolderModule() as never;
});
vi.mock(import("../useBots"), () => ({
  useBots: () => ({ bots: [], isPending: false, hasFailedReads: false }),
  useRetryBotChatLookup: () => () => {},
}));
vi.mock(import("./skills/GitHubSkillsSection"), () => ({
  useGitHubSkills: () => ({ skills: [], refresh: () => {} }),
}));
vi.mock(import("./environment/useBotEnvironment"), () => ({
  useBotEnvironment: () => ({ environment: null, reload: () => {} }) as never,
}));
vi.mock(import("../newBot/useBotMemory"), () => ({
  useBotMemory: () =>
    ({
      text: ["# Memory", ...Array.from({ length: 12 }, (_, index) => `- Note ${index + 1}`)].join(
        "\n",
      ),
      isPending: false,
      error: null,
    }) as never,
}));
vi.mock(import("../routines/useBotRoutines"), () => ({
  useBotRoutines: () => state.routines as never,
}));
vi.mock(import("../newBot/useEditBot"), () => ({
  useEditBot: () => ({
    initialValues: {
      name: "Scout",
      title: "Tracks down sources",
      description: "Finds sources.",
      rules: "",
      modelSelection: null,
      environmentId: "env" as never,
    },
    initialAvatar: null,
    isPending: false,
    error: null,
    save: async () => ({ ok: true as const }),
  }),
}));
vi.mock(import("../chat/useBotModel"), () => ({
  useBotModel: () => createModelSelection(ProviderInstanceId.make("claude"), "claude-sonnet-5-5"),
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      settingsValueAtom: (() => Atom.make(state.settings)) as never,
      providersValueAtom: (() => Atom.make([CLAUDE])) as never,
      runScheduledTaskNow: {
        ...actual.serverEnvironment.runScheduledTaskNow,
        permissionAtom: (() => Atom.make(true)) as never,
      },
    },
  };
});
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: (() => ({
    serverConfig: { environment: { capabilities: { projectSettingsOverrides: true } } },
  })) as never,
  useEnvironments: (() => ({ environments: [] })) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
}));
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => state.start) as never,
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: () => vi.fn(),
}));

const CLAUDE: ServerProvider = {
  instanceId: ProviderInstanceId.make("claude"),
  driver: ProviderDriverKind.make("claudeAgent"),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-18T00:00:00.000Z",
  models: [
    { slug: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", isCustom: false, capabilities: null },
  ],
  skills: [],
  slashCommands: [],
};

const SETTINGS: ServerSettings = {
  ...DEFAULT_SERVER_SETTINGS,
  mcpServers: {
    github: {
      enabled: true,
      transport: { type: "http", url: "https://api.githubcopilot.com/mcp/", headers: [] },
    },
    notion: {
      enabled: true,
      transport: { type: "http", url: "https://mcp.notion.com/mcp", headers: [] },
    },
    "files-on-this-computer": {
      enabled: false,
      transport: {
        type: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "C:/notes"],
        env: [],
      },
    },
  },
} as ServerSettings;

const ROUTINES: BotRoutinesState = {
  routines: [
    {
      taskId: ScheduledTaskId.make("morning"),
      name: "Morning source check",
      enabled: true,
      nextRunAt: null,
      schedule: { type: "fixed_time", timeOfDay: "08:00", weekdays: [1, 2, 3, 4, 5] },
      lastRunStatus: "succeeded",
      lastRunError: null,
      blockedByPolicy: null,
    },
    {
      taskId: ScheduledTaskId.make("wrap-up"),
      name: "Friday wrap-up",
      enabled: true,
      nextRunAt: null,
      schedule: { type: "fixed_time", timeOfDay: "17:00", weekdays: [5] },
      lastRunStatus: "failed",
      lastRunError: "The chat was archived.",
      blockedByPolicy: null,
    },
  ] as BotRoutinesState["routines"],
  enabledCount: 2,
  timeZone: undefined,
  isPending: false,
  error: null,
  refresh: () => {},
};

const skill = (name: string, description: string) =>
  ["---", `name: ${name}`, `description: ${description}`, "---", "", `# ${name}`, ""].join("\n");

function setup(): Disposable & { bot: Bot } {
  resetMemoryFolders();
  state.settings = SETTINGS;
  state.routines = ROUTINES;
  const bot = makeBot({
    handle: "scout",
    name: "Scout",
    title: "Tracks down sources",
    manifest: { avatar: { shape: "circle", color: "cyan" } },
  });
  const template = fillTemplate({
    name: "Scout",
    title: "Tracks down sources",
    createdAt: "2026-12-18T00:00:00Z",
  });
  const files: Record<string, string> = { ...template };
  for (const [name, description] of [
    ["github-pull-requests", "Reviews and opens pull requests."],
    ["grok-link", "How to message Grok Bot and how to answer it."],
  ] as const) {
    for (const path of skillMdPaths(name)) files[path] = skill(name, description);
  }
  files["AGENTS.md"] = [
    "Ask before posting anything in public.",
    "Link the source under every claim.",
  ].reduce((agents, rule) => withRuleAdded(agents, rule) ?? agents, files["AGENTS.md"] ?? "");
  memoryFolderAt(bot.project.workspaceRoot, files);
  const initial = useBotsScreenStore.getInitialState();
  useBotsScreenStore.setState({ detailsOpen: true });
  return {
    bot,
    [Symbol.dispose]: () => {
      useBotsScreenStore.setState(initial, true);
      resetMemoryFolders();
    },
  };
}

function Stage({ bot }: { bot: Bot }) {
  return (
    <div className="h-dvh w-full bg-background">
      <BotPageWindow bot={bot} />
    </div>
  );
}

it("creates a private copy from Share, reviews it in chat and switches to the published menu", async () => {
  using ctx = setup();
  const { bot } = ctx;
  const folder = memoryFolderAt(bot.project.workspaceRoot);
  await page.viewport(760, 680);
  await using screen = await render(<Stage bot={bot} />);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("menuitem", { name: "Create a copy" }).click();
  await expect.element(page.getByTestId("bot-details-header")).not.toBeInTheDocument();
  const id = requestId(state.start.mock.calls.at(-1)![0].input.message.text)!;
  folder.files.set(
    draftPath(id),
    JSON.stringify({
      instructions: "Verify claims and cite the original source.",
      memories: ["Prefer primary sources."],
      skills: { "research/SKILL.md": "Check the publication date." },
      routines: [{ name: "Daily brief", schedule: "Daily", prompt: "Summarize new research." }],
      apps: ["Calendar"],
    }),
  );
  await screen.rerender(
    <div className="flex h-dvh flex-col items-center justify-center bg-background p-6">
      <div className="w-full max-w-xl">
        <div className="w-fit rounded-2xl bg-card px-4 py-3 text-sm ring-1 ring-border">
          I made a copy and left out your private notes, accounts and chat history.
        </div>
        <TemplateReply bot={bot} id={id} />
      </div>
    </div>,
  );
  await expect.element(page.getByRole("button", { name: "Copy link" })).toBeDisabled();
  await screenshotBothThemes("template-card");
  await page.getByRole("button", { name: "View details" }).click();
  await expect.element(page.getByText("Left out")).toBeVisible();
  await screenshotBothThemes("template-details");
  await page.getByRole("button", { name: "Instructions" }).click();
  await expect.element(page.getByText(/Verify claims/)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  const template = await readTemplate(folder);
  folder.files.set(
    templateRoot + "template.json",
    JSON.stringify({
      ...template,
      published: {
        gistId: "aa11bb22cc33dd44ee55",
        url: "https://laytongott.github.io/botdeck/t/#aa11bb22cc33dd44ee55",
        audience: "link",
        version: 1,
      },
    }),
  );
  useBotsScreenStore.setState({ detailsOpen: true });
  await screen.rerender(<Stage bot={bot} />);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  for (const name of ["View template details", "Update template", "Delete template"])
    await expect.element(page.getByRole("menuitem", { name })).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Create a copy" }))
    .not.toBeInTheDocument();
});

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({
        path: `${name.startsWith("template-") ? "../../../../../.t3/screenshots/bot-hvf0" : SCREENSHOTS}/${name}-${theme}.png`,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

function text(testId: string): string {
  return document.querySelector(`[data-testid='${testId}']`)?.textContent ?? "";
}

function rowTexts(card: string): string[] {
  const section = document.querySelector(`[data-testid='${card}']`);
  return [...(section?.children ?? [])].map((row) => row.textContent?.trim() ?? "");
}

describe("Bot page window", () => {
  it("lays out Settings as the mockup: Model and Runs on, connectors, routines, Advanced", async () => {
    using ctx = setup();
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().getBoundingClientRect().width).toBe(720);
    await expect.element(page.getByRole("heading", { name: "Scout" })).toBeVisible();
    await expect.element(page.getByText("Tracks down sources")).toBeVisible();
    await expect.element(page.getByText("@scout")).not.toBeInTheDocument();
    await expect.element(page.getByText("Edit profile")).not.toBeInTheDocument();

    await expect.poll(() => text("bot-row-model")).toBe("ModelClaude Sonnet 5.5");
    expect(text("bot-row-runs-on")).toBe("Runs onThis computer");
    await expect.element(page.getByTestId("bot-devices-card")).not.toBeInTheDocument();

    expect(rowTexts("bot-connectors-card")).toEqual([
      "Files on this computerRuns on this computer",
      "GitHubOnline app",
      "NotionOnline app",
    ]);
    const tiles = [
      ...document.querySelectorAll("[data-testid='bot-connectors-card'] [data-slot=logo-tile]"),
    ];
    expect(tiles.map((tile) => tile.getAttribute("data-icon"))).toEqual([
      "folder",
      "brand",
      "brand",
    ]);
    expect(tiles[1]?.querySelector("svg")?.getAttribute("data-brand")).toBe("github");
    expect(tiles[2]?.querySelector("svg")?.getAttribute("data-brand")).toBe("notion");
    await expect
      .element(page.getByText("Your own connectors are also used by this bot."))
      .toBeVisible();
    await expect
      .element(page.getByRole("switch", { name: "Use Files on this computer" }))
      .not.toBeChecked();

    const routines = [...document.querySelectorAll("[data-testid='bot-routine-row']")];
    expect(routines.map((row) => row.textContent?.replace(/\s/g, " "))).toEqual([
      "Morning source checkWeekdays 8 AM",
      "Friday wrap-upFri 5 PM",
    ]);
    await expect.element(page.getByPlaceholder(/Describe a routine/)).not.toBeInTheDocument();
    await expect.element(page.getByTestId("bot-row-advanced")).toBeVisible();
    // The avatar says it opens the picker: a pencil badge on it.
    const avatar = page.getByRole("button", { name: "Change avatar" }).element();
    expect(avatar.querySelector("[data-slot=avatar-edit-badge] svg")).not.toBeNull();
    await userEvent.hover(page.getByRole("button", { name: "Change avatar" }));
    expect(getComputedStyle(avatar).outlineStyle).toBe("solid");
    await screenshotBothThemes("settings");
    await userEvent.unhover(page.getByRole("button", { name: "Change avatar" }));
    page.getByTestId("bot-routines-card").element().scrollIntoView({ block: "center" });
    await screenshotBothThemes("settings-routines");

    await page.getByRole("button", { name: /^Friday wrap-up/ }).click();
    await expect.element(page.getByText("Last run failed: The chat was archived.")).toBeVisible();
    await screenshotBothThemes("routine-menu-failed");
  });

  it("lays out Knowledge as the mockup: skills, rules, references, instructions and memory", async () => {
    using ctx = setup();
    useBotsScreenStore.getState().setDetailsTab("knowledge");
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await expect.element(page.getByTestId("bot-skill-grok-link")).toBeVisible();
    expect(rowTexts("bot-skills-card")).toEqual(["GitHub pull requests", "Grok link"]);
    await expect.element(page.getByTestId("bot-skill-bot-protocol")).not.toBeInTheDocument();
    await expect.element(page.getByText("Plus 2 built-in skills every bot has.")).toBeVisible();
    const github = page.getByTestId("bot-skill-github-pull-requests").element();
    expect(github.querySelector("[data-brand]")?.getAttribute("data-brand")).toBe("github");
    const grok = page.getByTestId("bot-skill-grok-link").element();
    expect(grok.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("initials");
    await expect.element(page.getByText(/How to message Grok Bot/)).not.toBeInTheDocument();

    expect(rowTexts("bot-rules-card")).toEqual([
      "Ask before posting anything in public.",
      "Link the source under every claim.",
      "+ Add rule",
    ]);
    await expect.element(page.getByText("No references yet")).toBeVisible();
    await expect.poll(() => text("bot-row-memory")).toBe("Memory12 notes");
    await screenshotBothThemes("knowledge");
    await page.getByTestId("bot-details-scroll").element().scrollTo({ top: 10_000 });
    await screenshotBothThemes("knowledge-bottom");
  });

  it("opens a skill's detail view and comes back", async () => {
    using ctx = setup();
    useBotsScreenStore.getState().setDetailsTab("knowledge");
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await page.getByTestId("bot-skill-grok-link").click();
    await expect.element(page.getByRole("region", { name: "Grok link" })).toBeVisible();
    await expect.element(page.getByText(/How to message Grok Bot/)).toBeVisible();
    // The name shows once, in the page's title; the card starts with what the skill does.
    expect(text("bot-skill-detail")).toBe("How to message Grok Bot and how to answer it.");
    await expect.element(page.getByRole("heading", { name: "Grok link" })).toBeVisible();
    await expect
      .element(page.getByRole("switch", { name: "Give new bots this skill" }))
      .toBeVisible();
    await expect.element(page.getByTestId("bot-skill-remove")).toBeVisible();
    await screenshotBothThemes("skill-detail");
    await page.getByRole("button", { name: "Back" }).click();
    await expect.element(page.getByTestId("bot-skills-card")).toBeVisible();
  });

  it("removes a rule from its menu, not from a visible X", async () => {
    using ctx = setup();
    useBotsScreenStore.getState().setDetailsTab("knowledge");
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    const first = page.getByTestId("bot-rule").first();
    await expect.element(first).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: /^Remove rule/ }))
      .not.toBeInTheDocument();
    first.element().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    await page.getByRole("menuitem", { name: "Remove rule" }).click();
    await expect
      .poll(() => rowTexts("bot-rules-card"))
      .toEqual(["Link the source under every claim.", "+ Add rule"]);
  });

  it("opens Runs on's machines and Advanced from their rows", async () => {
    using ctx = setup();
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await page.getByTestId("bot-row-runs-on").click();
    await expect.element(page.getByTestId("bot-devices-card")).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByTestId("bot-row-advanced").click();
    await expect.element(page.getByTestId("bot-advanced-handle")).toBeVisible();
    expect(text("bot-advanced-handle")).toBe("@scout");
    await expect.element(page.getByTestId("bot-environment-card")).toBeVisible();
  });

  it("closes with Escape and with the X", async () => {
    using ctx = setup();
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await expect.element(page.getByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => useBotsScreenStore.getState().detailsOpen).toBe(false);
    useBotsScreenStore.getState().setDetailsOpen(true);
    await page.getByRole("button", { name: "Close details" }).click();
    await expect.poll(() => useBotsScreenStore.getState().detailsOpen).toBe(false);
  });

  it("lets Escape step back inside the page, and closes the window only from the page itself", async () => {
    using ctx = setup();
    await page.viewport(1277, 736);
    await using _screen = await render(<Stage bot={ctx.bot} />);
    const dialog = page.getByRole("dialog", { name: "Bot details" });
    const stillOpen = async () => {
      await expect.element(dialog).toBeVisible();
      expect(useBotsScreenStore.getState().detailsOpen).toBe(true);
    };

    // An editor: Escape leaves it with the draft unsaved.
    await page.getByTestId("bot-edit-profile").click();
    const name = page.getByLabelText("Name");
    await name.click();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("region", { name: "Profile" })).not.toBeInTheDocument();
    await stillOpen();

    // A detail page: Escape returns to the tabs.
    await page.getByTestId("bot-row-runs-on").click();
    await expect.element(page.getByTestId("bot-devices-card")).toBeVisible();
    (page.getByRole("button", { name: "Back" }).element() as HTMLElement).focus();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByTestId("bot-devices-card")).not.toBeInTheDocument();
    await stillOpen();

    // The new rule field: Escape puts it away.
    await page.getByRole("tab", { name: "Knowledge" }).click();
    await page.getByRole("button", { name: "+ Add rule" }).click();
    await expect.element(page.getByRole("textbox", { name: "New rule" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("textbox", { name: "New rule" })).not.toBeInTheDocument();
    await stillOpen();

    // On the tabs, Escape closes the window.
    (page.getByRole("tab", { name: "Knowledge" }).element() as HTMLElement).focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => useBotsScreenStore.getState().detailsOpen).toBe(false);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it("fills a phone-width screen", async () => {
    using ctx = setup();
    await page.viewport(390, 844);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    const box = page.getByRole("dialog").element().getBoundingClientRect();
    expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, 390, 844]);
    await screenshotBothThemes("settings-390");
  });
});
