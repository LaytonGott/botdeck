import { DEFAULT_UNIFIED_SETTINGS, type ServerProvider } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";

import { render } from "../../../../test/render";
import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { settleThemeForScreenshot } from "../../screen/settleThemeForScreenshot";
import { makeBot } from "../../testing/fixtures";
import { useBotsScreenStore } from "../../screen/botsScreenStore";
import { BotDetailsBody } from "../BotDetailsPanel";

const SCREENSHOTS = "../../../../../../.t3/screenshots/env";

// The bot's folder, by path; the walk, the file pages and the Settings card read it through these mocks.
const files = new Map<string, string>();
// Files on disk that a cut-off listing does not show; reads still find them.
const unlisted = new Set<string>();
const { command, providers } = vi.hoisted(() => ({
  command: vi.fn(async (_input: unknown) => ({ _tag: "Success" as const })),
  providers: { atom: null as unknown },
}));

// The Settings tab's own cards are tested on their own; here they only take up room.
vi.mock(import("../../routines/RoutinesCard"), () => ({ RoutinesCard: () => null }));
vi.mock(import("../BotUsageCard"), () => ({ BotUsageCard: () => null }));
// The Knowledge tab's skills, rules and references cards have their own tests.
vi.mock(import("../knowledge/useBotFolder"), async () => {
  const { memoryBotFolderModule } = await import("../knowledge/memoryBotFolder");
  return memoryBotFolderModule() as never;
});

type Target = { input?: { relativePath?: unknown; directoryPath?: unknown } } | null;

/** One level of `files` under `directoryPath`, folders implied by the files in them. */
function listing(directoryPath: string) {
  const prefix = directoryPath === "" ? "" : `${directoryPath}/`;
  const children = new Map<string, "file" | "directory">();
  for (const path of files.keys()) {
    if (!path.startsWith(prefix) || unlisted.has(path)) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf("/");
    children.set(
      slash === -1 ? path : prefix + rest.slice(0, slash),
      slash === -1 ? "file" : "directory",
    );
  }
  return { entries: [...children].map(([path, kind]) => ({ path, kind })), truncated: false };
}

vi.mock(import("~/state/projects"), async (original) => ({
  ...(await original()),
  projectEnvironment: {
    ...(await original()).projectEnvironment,
    readFile: (target: unknown) => target as never,
    listEntries: (target: unknown) => target as never,
  },
}));
vi.mock(import("@t3tools/client-runtime/state/runtime"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    executeAtomQuery: ((registry: unknown, atom: Target, ...rest: unknown[]) => {
      const directoryPath = atom?.input?.directoryPath;
      const relativePath = atom?.input?.relativePath;
      if (typeof relativePath === "string") {
        const contents = files.get(relativePath);
        return Promise.resolve({
          _tag: "Success",
          value: { exists: contents !== undefined, contents: contents ?? "", truncated: false },
        });
      }
      if (typeof directoryPath !== "string") {
        return (actual.executeAtomQuery as (...args: unknown[]) => unknown)(
          registry,
          atom,
          ...rest,
        );
      }
      return Promise.resolve({ _tag: "Success", value: listing(directoryPath) });
    }) as never,
  };
});
vi.mock(import("~/state/query"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentQuery: ((target: Target) => {
      const path = target?.input?.relativePath;
      const directoryPath = target?.input?.directoryPath;
      const view = (data: unknown) => ({
        isSuccess: true,
        isPending: false,
        error: null,
        data,
        refresh: () => undefined,
      });
      if (typeof directoryPath === "string") return view(listing(directoryPath));
      if (typeof path !== "string") return actual.useEnvironmentQuery(target as never);
      const contents = files.get(path);
      return view({ exists: contents !== undefined, contents: contents ?? "", truncated: false });
    }) as never,
  };
});
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => command }));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => providers.atom) as never,
    },
  };
});
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
}));
vi.mock(import("../../newBot/useBotMemory"), () => ({
  useBotMemory: () => ({ text: "# Memory\n\n- one note", isPending: false, error: null }) as never,
}));
vi.mock(import("../../chat/useBotModel"), () => ({
  useBotModel: () => null,
  useBotDefaultModel: () => null,
}));

const AGENTS = ["# Writer", "", "## Your rules", "", "- Write in the account's voice.", ""].join(
  "\n",
);
const PLAIN_FILES: Record<string, string> = {
  ".agents/skills/bot-protocol/SKILL.md": "# Bot protocol",
  ".claude/skills/bot-protocol/SKILL.md": "# Bot protocol",
  ".bot/bot.json": "{}",
  "AGENTS.md": AGENTS,
  "CLAUDE.md": "@AGENTS.md",
  "GEMINI.md": "@AGENTS.md",
  "MEMORY.md": "# Memory",
  "t3.json": "{}",
};
const POSTS = [
  { text: "ran a 7B model on my 3090 tonight.\nit just works.", added: "2026-12-12T12:29:29" },
  { text: "the best agent setup is the one you actually use", added: "2026-12-12T12:31:02" },
  { text: "shipped a writer bot that reads my old posts first", added: "2026-12-12T12:40:11" },
];
const WRITER_FILES: Record<string, string> = {
  ...PLAIN_FILES,
  ...Object.fromEntries(
    ["alpha", "beta"].flatMap((account) => [
      [`accounts/${account}/account.json`, JSON.stringify({ key: account, handle: `@${account}` })],
      [
        `accounts/${account}/exemplars.json`,
        JSON.stringify({ note: "Reference posts.", posts: [{ id: "1", post: "hello" }] }),
      ],
      [`accounts/${account}/feedback.jsonl`, ""],
      [`accounts/${account}/never_write.md`, "## Never\n\n- metaphors\n"],
      [
        `accounts/${account}/recent_posts.jsonl`,
        POSTS.map((post) => JSON.stringify(post)).join("\n") + "\n",
      ],
      [`accounts/${account}/distill/proposal.md`, "old proposal"],
    ]),
  ),
  "tool/main.py": "print('hi')\n",
  "tool/clean.py": "def clean():\n    pass\n",
  "tool/learn.py": "import json\n",
  "tool/config.json": '{"model": "test"}',
  "tool/__pycache__/main.cpython-312.pyc": "",
  "runs/LAST": "alpha/2026-12-12_1",
  "runs/alpha/2026-12-12_1/sent_request.json": '{"model": "test", "messages": []}',
  "inbox/brief.txt": "a brief",
};

/** Fresh bot files and writes for one test, cleared again when it ends. */
function freshMocks(contents: Record<string, string>): Disposable {
  const clear = () => {
    files.clear();
    unlisted.clear();
    command.mockClear();
  };
  clear();
  for (const [path, text] of Object.entries(contents)) files.set(path, text);
  providers.atom = Atom.make<ReadonlyArray<ServerProvider>>([]);
  return { [Symbol.dispose]: clear };
}

/** The files card lives on the Advanced page, behind the last row of the Settings tab. */
async function openAdvanced(screen: Awaited<ReturnType<typeof render>>) {
  await screen.getByRole("tab", { name: "Settings" }).click();
  await screen.getByTestId("bot-row-advanced").click();
  await expect.element(screen.getByRole("region", { name: "Developer" })).toBeVisible();
}

async function show(bot: Bot) {
  useBotsScreenStore.setState(useBotsScreenStore.getInitialState(), true);
  await page.viewport(900, 900);
  const screen = await render(
    <div data-testid="drawer" className={cn(BOTS_THEME.detailsColumn, "h-auto px-4 py-4")}>
      <BotDetailsBody bot={bot} />
    </div>,
  );
  await openAdvanced(screen);
  return screen;
}

/** Developer sits under the files card on the same Advanced page. */
async function openDeveloper(screen: Awaited<ReturnType<typeof show>>) {
  await expect.element(screen.getByRole("region", { name: "Developer" })).toBeVisible();
}

const WRITER = makeBot({ handle: "writer", name: "Writer", title: "Writes X posts" });

function writes() {
  return command.mock.calls
    .map(([input]) => (input as { input?: { relativePath?: string; contents?: string } }).input)
    .filter((input) => input?.relativePath !== undefined);
}

async function screenshots(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await settleThemeForScreenshot();
      await page.screenshot({
        path: `${SCREENSHOTS}/${name}-${theme}.png`,
        element: page.getByTestId("drawer"),
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("Environment card", () => {
  it("shows a writer bot's rules, data and scripts, and always Skill and mode files", async () => {
    using _mocks = freshMocks(WRITER_FILES);
    await using screen = await show(WRITER);

    await expect.element(screen.getByTestId("bot-environment-card")).toBeVisible();
    await expect
      .poll(() => screen.getByTestId("bot-env-row-rules").element().textContent)
      .toContain("10 files");
    await expect
      .poll(() => screen.getByTestId("bot-env-row-tools").element().textContent)
      .toContain("3 files");
    await expect
      .poll(() => screen.getByTestId("bot-env-row-skills").element().textContent)
      .toContain("None yet");
    // The card sits above Developer on the Advanced page.
    const environment = screen.getByTestId("bot-environment-card").element();
    const developer = screen.getByRole("region", { name: "Developer" }).element();
    expect(
      environment.compareDocumentPosition(developer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await screenshots("settings");

    await screen.getByTestId("bot-env-row-rules").click();
    await expect.element(screen.getByRole("heading", { name: "Rules and data" })).toBeVisible();
    const listed = [...screen.container.querySelectorAll("[data-testid^='bot-env-file-']")].map(
      (row) => row.getAttribute("data-testid")!.replace("bot-env-file-", ""),
    );
    expect(listed).toEqual(
      ["alpha", "beta"].flatMap((account) =>
        [
          "account.json",
          "exemplars.json",
          "feedback.jsonl",
          "never_write.md",
          "recent_posts.jsonl",
        ].map((name) => `accounts/${account}/${name}`),
      ),
    );
    expect(screen.container.textContent).not.toMatch(/distill|bot-protocol|SKILL\.md/);
    await screenshots("rules-list");

    await screen.getByTestId("bot-env-file-accounts/alpha/recent_posts.jsonl").click();
    await expect.element(screen.getByRole("heading", { name: "recent_posts.jsonl" })).toBeVisible();
    expect(screen.container.querySelectorAll("[data-testid='bot-env-record']")).toHaveLength(3);
    await expect
      .element(screen.getByText("the best agent setup is the one you actually use"))
      .toBeVisible();
    await screenshots("jsonl-readable");

    await screen.getByRole("button", { name: "Back" }).click();
    await screen.getByRole("button", { name: "Back" }).click();
    await expect.element(screen.getByTestId("bot-environment-card")).toBeVisible();
  });

  it("edits a data file as raw text, refusing JSON that no longer parses", async () => {
    using _mocks = freshMocks(WRITER_FILES);
    await using screen = await show(WRITER);
    await screen.getByTestId("bot-env-row-rules").click();
    await screen.getByTestId("bot-env-file-accounts/beta/exemplars.json").click();
    await expect.element(screen.getByText("Reference posts.")).toBeVisible();

    await screen.getByRole("button", { name: "Raw" }).click();
    const field = screen.getByRole("textbox", { name: "Contents of exemplars.json" });
    await expect.element(field).toHaveValue(WRITER_FILES["accounts/beta/exemplars.json"]!);
    const save = screen.getByRole("button", { name: "Save" });
    await expect.element(save).toBeDisabled();

    await userEvent.fill(field, '{"note": ');
    await save.click();
    await expect
      .poll(() => screen.getByRole("alert").element().textContent)
      .toContain("not valid JSON");
    expect(writes()).toEqual([]);

    await userEvent.fill(field, '{"note": "Edited."}');
    await save.click();
    await expect.element(screen.getByText("Saved", { exact: true })).toBeVisible();
    expect(writes()).toEqual([
      {
        cwd: WRITER.project.workspaceRoot,
        relativePath: "accounts/beta/exemplars.json",
        contents: '{"note": "Edited."}',
      },
    ]);
  });

  it("edits notes in place and keeps scripts and Developer files read-only", async () => {
    using _mocks = freshMocks(WRITER_FILES);
    await using screen = await show(WRITER);
    await screen.getByTestId("bot-env-row-rules").click();
    await screen.getByTestId("bot-env-file-accounts/alpha/never_write.md").click();
    const field = screen.getByRole("textbox", { name: "Contents of never_write.md" });
    await userEvent.fill(field, "## Never\n\n- metaphors\n- slogans\n");
    await screen.getByRole("button", { name: "Save" }).click();
    expect(writes()[0]).toMatchObject({
      relativePath: "accounts/alpha/never_write.md",
      contents: "## Never\n\n- metaphors\n- slogans\n",
    });
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Escape}");

    await screen.getByTestId("bot-env-row-tools").click();
    await expect.element(screen.getByText("Read only")).toBeVisible();
    await screen.getByTestId("bot-env-file-tool/main.py").click();
    await expect.element(screen.getByTestId("bot-env-text")).toHaveTextContent("print('hi')");
    await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Back" }).click();
    await screen.getByRole("button", { name: "Back" }).click();

    await openDeveloper(screen);
    for (const id of ["runs", "inbox", "AGENTS.md", "GEMINI.md", "tool/config.json"]) {
      await expect.element(screen.getByTestId(`bot-env-dev-${id}`)).toBeVisible();
    }
    await screen.getByTestId("bot-env-dev-tool/config.json").click();
    await expect.element(screen.getByText('"model"', { exact: false })).not.toBeInTheDocument();
    await expect.element(screen.getByText("test", { exact: true })).toBeVisible();
    await screen.getByRole("button", { name: "Raw" }).click();
    await expect.element(screen.getByTestId("bot-env-text")).toHaveTextContent('{"model": "test"}');
    await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Back" }).click();

    // Back returns to the Advanced page; runs open one level at a time, read-only.
    await screen.getByTestId("bot-env-dev-runs").click();
    await screen.getByTestId("bot-env-file-runs/alpha").click();
    await screen.getByTestId("bot-env-file-runs/alpha/2026-12-12_1").click();
    await screen.getByTestId("bot-env-file-runs/alpha/2026-12-12_1/sent_request.json").click();
    await expect.element(screen.getByRole("heading", { name: "sent_request.json" })).toBeVisible();
    await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows only Skill and mode files for a plain bot, so a skill can be added", async () => {
    using _mocks = freshMocks(PLAIN_FILES);
    await using screen = await show(makeBot({ handle: "main", name: "Main" }));
    await expect.element(screen.getByTestId("bot-environment-card")).toBeVisible();
    await expect
      .poll(() => screen.getByTestId("bot-env-row-skills").element().textContent)
      .toContain("None yet");
    await expect.element(screen.getByTestId("bot-env-row-rules")).not.toBeInTheDocument();
    await expect.element(screen.getByTestId("bot-env-row-tools")).not.toBeInTheDocument();
    expect(screen.getByTestId("bot-environment-card").element().textContent).not.toMatch(
      /bot-protocol|Rules|Tools/,
    );
    await openDeveloper(screen);
    await expect.element(screen.getByTestId("bot-env-dev-AGENTS.md")).toBeVisible();
    await expect.element(screen.getByTestId("bot-env-dev-runs")).not.toBeInTheDocument();
  });

  it("reads the folder again on each visit to Advanced, without a remount", async () => {
    using _mocks = freshMocks(PLAIN_FILES);
    await using screen = await show(makeBot({ handle: "main", name: "Main" }));
    await expect
      .poll(() => screen.getByTestId("bot-env-row-skills").element().textContent)
      .toContain("None yet");
    await expect.element(screen.getByTestId("bot-env-row-rules")).not.toBeInTheDocument();

    // The bot writes its first rule while the tabs are open.
    await screen.getByRole("button", { name: "Back" }).click();
    files.set("rules/example.md", "# Example\n");
    await openAdvanced(screen);
    await expect.element(screen.getByTestId("bot-env-row-rules")).toBeVisible();

    // Its first run lands while the tabs are open again.
    await screen.getByRole("button", { name: "Back" }).click();
    files.set("runs/alpha/2026-12-18_1/sent_request.json", "{}");
    await openAdvanced(screen);
    await expect.element(screen.getByTestId("bot-env-dev-runs")).toBeVisible();
  });

  it("adds a skill from the Skill and mode files page", async () => {
    using _mocks = freshMocks({
      ...PLAIN_FILES,
      "skills/research.md": "# Research\n",
      "modes/quiet.md": "# Quiet\n",
    });
    await using screen = await show(makeBot({ handle: "scout", name: "Scout" }));
    await expect
      .poll(() => screen.getByTestId("bot-env-row-skills").element().textContent)
      .toContain("2 files");
    await screen.getByTestId("bot-env-row-skills").click();
    await screen.getByRole("button", { name: "New" }).click();
    await userEvent.type(screen.getByLabelText("Name"), "Research");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByText("A skill with this name already exists")).toBeVisible();
    expect(writes()).toEqual([]);

    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "Find Sources");
    await userEvent.type(screen.getByLabelText("What the bot should do"), "List three links.");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.poll(writes).toEqual([
      {
        cwd: expect.any(String),
        relativePath: "skills/find-sources.md",
        contents: "# Find Sources\n\nList three links.\n",
      },
    ]);
    await expect
      .element(screen.getByRole("heading", { name: "Skill and mode files" }))
      .toBeVisible();
  });

  it("shows the whole Skill and mode files title beside New and GitHub in the 320px panel", async () => {
    using _mocks = freshMocks({ ...PLAIN_FILES, "skills/research.md": "# Research\n" });
    await using screen = await show(makeBot({ handle: "scout", name: "Scout" }));
    await screen.getByTestId("bot-env-row-skills").click();
    const heading = screen.getByRole("heading", { name: "Skill and mode files" });
    await expect.element(heading).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "New" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Add from GitHub" })).toBeVisible();
    const title = heading.element();
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight);
    await screenshots("skills-title");
  });

  it("refuses a new skill whose file exists even when the listing missed it", async () => {
    using _mocks = freshMocks({ ...PLAIN_FILES, "skills/research.md": "# Research\n" });
    files.set("skills/hidden.md", "# Hidden\n");
    unlisted.add("skills/hidden.md");
    await using screen = await show(makeBot({ handle: "scout", name: "Scout" }));
    await screen.getByTestId("bot-env-row-skills").click();
    await screen.getByRole("button", { name: "New" }).click();
    await userEvent.type(screen.getByLabelText("Name"), "Hidden");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect
      .poll(() => screen.getByRole("alert").element().textContent)
      .toContain("A skill with this name already exists");
    expect(writes()).toEqual([]);
  });

  it("writes a CRLF file back with CRLF and its trailing newline", async () => {
    using _mocks = freshMocks({
      ...WRITER_FILES,
      "accounts/alpha/never_write.md": "## Never\r\n\r\n- metaphors\r\n",
    });
    await using screen = await show(WRITER);
    await screen.getByTestId("bot-env-row-rules").click();
    await screen.getByTestId("bot-env-file-accounts/alpha/never_write.md").click();
    const field = screen.getByRole("textbox", { name: "Contents of never_write.md" });
    await expect.element(field).toHaveValue("## Never\n\n- metaphors\n");
    await userEvent.fill(field, "## Never\n\n- metaphors\n- slogans");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.poll(writes).toEqual([
      {
        cwd: WRITER.project.workspaceRoot,
        relativePath: "accounts/alpha/never_write.md",
        contents: "## Never\r\n\r\n- metaphors\r\n- slogans\r\n",
      },
    ]);
  });

  it("stays in Raw while broken JSON is being fixed", async () => {
    using _mocks = freshMocks({ ...WRITER_FILES, "accounts/alpha/account.json": '{"key": ' });
    await using screen = await show(WRITER);
    await screen.getByTestId("bot-env-row-rules").click();
    await screen.getByTestId("bot-env-file-accounts/alpha/account.json").click();
    const field = screen.getByRole("textbox", { name: "Contents of account.json" });
    await userEvent.fill(field, '{"key": "alpha"}');
    await expect.element(field).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    await expect
      .element(screen.getByRole("button", { name: "Raw" }))
      .toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect.poll(writes).toEqual([
      {
        cwd: WRITER.project.workspaceRoot,
        relativePath: "accounts/alpha/account.json",
        contents: '{"key": "alpha"}',
      },
    ]);
  });
});
