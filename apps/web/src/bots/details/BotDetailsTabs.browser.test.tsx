import {
  DEFAULT_UNIFIED_SETTINGS,
  type ModelSelection,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render, stubGlobal } from "../../../test/render";
import type { BotAvatarColor } from "../botManifest";
import type { Bot } from "../botRoster";
import { fillTemplate } from "../botTemplate";
import type { BotFormValues } from "../newBot/botFormValues";
import { BotMemoryDialog } from "../newBot/BotMemoryDialog";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BotPageWindow } from "../screen/BotPageWindow";
import { makeBot, makeBotProject } from "../testing/fixtures";
import { BotDetailsBody } from "./BotDetailsPanel";
import { memoryFolderAt, resetMemoryFolders } from "./knowledge/memoryBotFolder";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-6a1s";
const EDITOR_SCREENSHOTS = "../../../../../.t3/screenshots/bot-6a1s/editors";
const MODEL = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
const RULES_FILE = [
  "# Scout",
  "",
  "## Your rules",
  "",
  "- Ask before posting anything in public.",
  "- Keep every draft under 280 characters, and show the source link under it.",
  "",
  "## Memory",
].join("\n");
const MEMORY = ["# Memory", "", "- Layton posts at 9 AM", "- Skip crypto news"].join("\n");
const NAMED_CODEX: ServerProvider = {
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-08T00:00:00.000Z",
  models: [
    { slug: "gpt-test", name: "GPT-6.2 Sol", isCustom: false, capabilities: null },
    { slug: "gpt-other", name: "GPT Other", isCustom: false, capabilities: null },
  ],
  skills: [],
  slashCommands: [],
};
const FORBIDDEN = /AGENTS\.md|GEMINI\.md|MEMORY\.md|template|~\/Bots/i;

type SaveResult = { ok: true } | { ok: false; message: string };

const mocks = vi.hoisted(() => ({
  agents: null as { contents: string; exists: boolean } | null,
  memory: { text: null as string | null, isPending: false, error: null as unknown },
  bot: null as Bot | null,
  initialValues: null as BotFormValues | null,
  save: vi.fn<(values: BotFormValues, avatar?: unknown) => Promise<SaveResult>>(),
  openInEditor: vi.fn<(value: unknown) => Promise<unknown>>(),
  botModel: null as ModelSelection | null,
  providers: null as unknown,
  setChatModel: vi.fn<(value: unknown) => Promise<unknown>>(),
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => mocks.providers) as never,
    },
  };
});
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
}));

vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: (() => ({
    data: mocks.agents,
    isPending: mocks.agents === null,
    isSuccess: mocks.agents !== null,
    error: null,
  })) as never,
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => (value: unknown) => mocks.openInEditor(value)) as never,
}));
vi.mock(import("../newBot/useBotMemory"), () => ({ useBotMemory: () => mocks.memory }));
vi.mock(import("../newBot/useEditBot"), () => ({
  useEditBot: () => ({
    initialValues: mocks.initialValues,
    initialAvatar: null,
    isPending: false,
    error: null,
    save: (values: BotFormValues, avatar?: unknown) => mocks.save(values, avatar),
  }),
}));
vi.mock(import("../chat/useBotModel"), () => ({
  useBotModel: () => mocks.botModel,
}));
vi.mock(import("~/state/use-orchestration-command"), () => ({
  useOrchestrationCommand: (() => (value: unknown) => mocks.setChatModel(value)) as never,
}));
vi.mock(import("../useBots"), () => ({
  useBots: () => ({ bots: mocks.bot ? [mocks.bot] : [], isPending: false, hasFailedReads: false }),
}));
vi.mock("~/components/ChatMarkdown", () => ({
  default: (props: { text: string }) => (
    <div data-testid="chat-markdown" className="whitespace-pre-wrap text-sm">
      {props.text}
    </div>
  ),
}));
// Routines and Usage have their own tests; here they only stand in their places.
vi.mock(import("../routines/RoutinesCard"), () => ({
  RoutinesCard: () => <section aria-label="Routines" data-testid="routines-card" />,
}));
vi.mock(import("./BotUsageCard"), () => ({
  BotUsageCard: () => <section aria-label="Usage" data-testid="usage-card" />,
}));
vi.mock(import("./environment/useBotEnvironment"), () => ({
  useBotEnvironment: () => ({ environment: null, reload: () => {} }) as never,
}));
vi.mock(import("./skills/GitHubSkillsSection"), () => ({
  useGitHubSkills: () => ({ skills: [], refresh: () => {} }),
}));
// The Knowledge cards read and write the bot's folder; here it lives in memory.
vi.mock(import("./knowledge/useBotFolder"), async () => {
  const { memoryBotFolderModule } = await import("./knowledge/memoryBotFolder");
  return memoryBotFolderModule() as never;
});
vi.mock(import("../newBot/BotModelField"), async () => {
  const [{ createModelSelection }, { ProviderInstanceId }, { Button }] = await Promise.all([
    import("@t3tools/shared/model"),
    import("@t3tools/contracts"),
    import("~/components/ui/button"),
  ]);
  return {
    BotModelField: (props: {
      value: { model: string } | null;
      onChange: (next: never) => void;
      disabled?: boolean;
    }) => (
      <Button
        variant="outline"
        size="sm"
        disabled={props.disabled}
        onClick={() =>
          props.onChange(
            createModelSelection(ProviderInstanceId.make("claude"), "claude-test") as never,
          )
        }
      >
        {/* With no value the real picker previews its first listed model. */}
        {`Model ${props.value?.model ?? "first-listed"}`}
      </Button>
    ),
  };
});

function setup(
  options: {
    chat?: "idle" | "none";
    chatModel?: ModelSelection;
    rules?: string | null;
    description?: string;
    memory?: string | null;
    folder?: string;
    color?: BotAvatarColor;
  } = {},
) {
  const base = makeBot({
    handle: "scout",
    name: "Scout",
    title: "Tracks down sources",
    chat: options.chat ?? "idle",
    shell: { modelSelection: options.chatModel ?? MODEL },
    manifest: {
      description: options.description ?? "Reads the feeds and drafts posts.",
      ...(options.color ? { avatar: { shape: "circle", color: options.color } } : {}),
    },
  });
  resetMemoryFolders();
  const bot: Bot =
    options.folder === undefined
      ? base
      : { ...base, project: makeBotProject({ ...base.project, workspaceRoot: options.folder }) };
  const rules = options.rules === undefined ? RULES_FILE : options.rules;
  mocks.agents =
    rules === null ? { contents: "", exists: false } : { contents: rules, exists: true };
  mocks.memory = {
    text: options.memory === undefined ? MEMORY : options.memory,
    isPending: false,
    error: null,
  };
  mocks.bot = bot;
  mocks.initialValues = {
    name: "Scout",
    title: "Tracks down sources",
    description: "Reads the feeds.",
    rules: "Ask before posting anything in public.",
    modelSelection: MODEL,
    environmentId: bot.project.environmentId,
  };
  mocks.save.mockReset().mockResolvedValue({ ok: true });
  mocks.botModel = MODEL;
  mocks.setChatModel.mockReset().mockResolvedValue({ _tag: "Success" });
  mocks.providers = Atom.make<ReadonlyArray<ServerProvider>>([]);
  mocks.openInEditor.mockReset().mockResolvedValue({ _tag: "Success" });
  const initial = useBotsScreenStore.getInitialState();
  return {
    bot,
    [Symbol.dispose]: () => {
      useBotsScreenStore.setState(initial, true);
      mocks.agents = null;
      mocks.bot = null;
    },
  };
}

// A narrow column, the bot page's tightest fit short of a phone.
function column(): HTMLElement {
  const container = document.createElement("div");
  container.className = "flex w-80 flex-col bg-background px-4 py-4 text-foreground";
  return container;
}

type Finder = Pick<typeof page, "getByRole" | "getByTestId">;
type Opener = "identity" | "avatar" | "instructions" | "rules" | "memory" | "model";

function tabButton(screen: Finder, tab: "settings" | "knowledge") {
  return screen.getByRole("tab", { name: tab === "settings" ? "Settings" : "Knowledge" });
}

/** The header's name, which opens the profile editor. */
function profileButton(screen: Finder) {
  return screen.getByTestId("bot-edit-profile");
}

/** Where each editor opens from: the header, a row, or a rule's menu. */
async function open(screen: Finder, id: Opener) {
  switch (id) {
    case "identity":
      return profileButton(screen).click();
    case "avatar":
      return screen.getByRole("button", { name: "Change avatar", exact: true }).click();
    case "model":
      await tabButton(screen, "settings").click();
      return screen.getByTestId("bot-row-model").click();
    case "instructions":
      await tabButton(screen, "knowledge").click();
      return screen.getByTestId("bot-row-instructions").click();
    case "memory":
      await tabButton(screen, "knowledge").click();
      return screen.getByTestId("bot-row-memory").click();
    case "rules":
      await tabButton(screen, "knowledge").click();
      await screen
        .getByRole("button", { name: /^More for rule:/ })
        .first()
        .click();
      return page.getByRole("menuitem", { name: "Edit all rules" }).click();
  }
}

async function openDeveloper(screen: Finder) {
  await tabButton(screen, "settings").click();
  await screen.getByTestId("bot-row-advanced").click();
  await expect.element(screen.getByRole("region", { name: "Developer" })).toBeVisible();
}

function modelValue(): string {
  const row = document.querySelector("[data-testid='bot-row-model']");
  return row?.children[1]?.textContent ?? "";
}

function cardLines(testId: string): string[] {
  const card = document.querySelector(`[data-testid='${testId}']`)!;
  return [...card.querySelectorAll("li, p")].map((line) => line.textContent ?? "");
}

function memoryValue(): string {
  const row = document.querySelector("[data-testid='bot-row-memory']");
  return row?.children[1]?.textContent ?? "";
}

function rowTexts(testId: string): string[] {
  return [...document.querySelectorAll(`[data-testid='${testId}']`)].map(
    (row) => row.textContent ?? "",
  );
}

function visibleText(): string {
  return document.body.innerText;
}

describe("BotDetailsBody", () => {
  it("puts Model, Connectors, Routines and a quiet Advanced row on Settings, and Developer behind Advanced", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await expect.element(tabButton(screen, "settings")).toHaveAttribute("aria-selected", "true");
    const order = [
      ...screen.container.querySelectorAll(
        "[data-testid='bot-model-card'], [data-testid='bot-connectors-card'], [data-testid='routines-card'], [data-testid='bot-row-advanced']",
      ),
    ].map((element) => element.getAttribute("data-testid"));
    expect(order).toEqual([
      "bot-model-card",
      "bot-connectors-card",
      "routines-card",
      "bot-row-advanced",
    ]);
    // No provider lists gpt-test here, so the row calls it unlisted instead of naming its ID.
    expect(modelValue()).toBe("Unlisted model");
    expect(screen.getByTestId("bot-row-model").element().tagName).toBe("BUTTON");
    await expect.element(screen.getByTestId("usage-card")).not.toBeInTheDocument();
    await expect.element(screen.getByTestId("bot-advanced-handle")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Folder")).not.toBeInTheDocument();

    await screen.getByTestId("bot-row-advanced").click();
    const advanced = screen.getByRole("region", { name: "Advanced" });
    await expect.element(advanced.getByTestId("usage-card")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Developer" });
    await expect.element(section.getByTestId("bot-advanced-handle")).toHaveTextContent("@scout");
    await expect
      .element(section.getByTestId("bot-advanced-folder"))
      .toHaveTextContent("/home/u/Bots/scout");
    await expect.element(screen.getByRole("tablist")).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Back" }).click();
    await expect.element(screen.getByTestId("bot-row-advanced")).toBeVisible();
    await expect.element(screen.getByRole("region", { name: "Developer" })).not.toBeInTheDocument();
  });

  it("puts Skills, Rules and References, then Instructions and Memory on Knowledge", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await tabButton(screen, "knowledge").click();
    await expect.element(screen.getByTestId("bot-row-instructions")).toBeVisible();
    const order = [...screen.container.querySelectorAll("section[data-testid]")].map((element) =>
      element.getAttribute("data-testid"),
    );
    expect(order).toEqual([
      "bot-skills-card",
      "bot-rules-card",
      "bot-references-card",
      "bot-instructions-memory-card",
    ]);
    expect(rowTexts("bot-rule")).toEqual([
      "Ask before posting anything in public.",
      "Keep every draft under 280 characters, and show the source link under it.",
    ]);
    // The protocol skill every bot has is a note under Skills, not a row.
    await expect.element(screen.getByTestId("bot-skill-bot-protocol")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Plus 2 built-in skills every bot has.")).toBeVisible();
    expect(memoryValue()).toBe("2 notes");
  });

  it("counts the memory notes, leaving out headings and comments", async () => {
    using ctx = setup({
      memory: [
        "# Memory",
        "",
        "<!-- how to write -->",
        "- One",
        "- Two",
        "- Three",
        "- Four",
        "- Five",
      ].join("\n"),
    });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    await tabButton(screen, "knowledge").click();
    await expect.element(screen.getByTestId("bot-row-memory")).toBeVisible();
    expect(memoryValue()).toBe("5 notes");
  });

  it("shows one grey line on empty cards for a new bot", async () => {
    using ctx = setup({
      description: "",
      rules:
        "# Scout\n\n## Your rules\n\n- None yet. Layton will add rules as you work together.\n",
      // The memory file a new bot is created with: a heading and an instruction comment.
      memory: fillTemplate({
        name: "Scout",
        title: "Tracks down sources",
        createdAt: "2026-12-05",
      })["MEMORY.md"]!,
    });
    expect(mocks.memory.text).toContain("<!--");
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    await tabButton(screen, "knowledge").click();

    await expect.element(screen.getByTestId("bot-row-memory")).toBeVisible();
    // A new bot's placeholder rule is no rule: the card holds only the add row.
    expect(rowTexts("bot-rule")).toEqual([]);
    await expect.element(screen.getByRole("button", { name: "+ Add rule" })).toBeVisible();
    expect(cardLines("bot-references-card")).toEqual(["No references yet"]);
    expect(memoryValue()).toBe("Nothing yet");
  });

  it("says the memory is unavailable when it cannot be read, apart from an empty memory", async () => {
    using ctx = setup({ memory: null });
    mocks.memory = { text: null, isPending: false, error: new Error("read failed") };
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    await tabButton(screen, "knowledge").click();

    await vi.waitFor(() => expect(memoryValue()).toBe("Unavailable"));

    mocks.memory = { text: "# Memory\n", isPending: false, error: null };
    await screen.rerender(<BotDetailsBody bot={{ ...ctx.bot }} />);
    await vi.waitFor(() => expect(memoryValue()).toBe("Nothing yet"));
  });

  it("opens a fresh editor after switching A to B and back, and an old save never closes it", async () => {
    using ctx = setup();
    let finish: (result: SaveResult) => void = () => {};
    mocks.save.mockImplementationOnce(
      () => new Promise<SaveResult>((resolve) => (finish = resolve)),
    );
    const other = makeBot({ handle: "ledger", name: "Ledger", title: "Keeps the books" });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "identity");
    await screen.getByRole("button", { name: "Save" }).click();
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));

    await screen.rerender(<BotDetailsBody bot={other} />);
    await expect.element(screen.getByRole("tablist")).toBeVisible();
    await screen.rerender(<BotDetailsBody bot={ctx.bot} />);
    // Back on A, its editor starts over at the tabs instead of resuming the saving draft.
    await expect.element(screen.getByRole("tablist")).toBeVisible();
    await expect.element(screen.getByRole("region", { name: "Profile" })).not.toBeInTheDocument();
    await open(screen, "instructions");
    await expect.element(screen.getByRole("region", { name: "Instructions" })).toBeVisible();
    finish({ ok: true });
    await screen.rerender(<BotDetailsBody bot={ctx.bot} />);
    await expect.element(screen.getByRole("region", { name: "Instructions" })).toBeVisible();
    await expect.element(screen.getByRole("textbox")).toBeVisible();
  });

  it("consumes a roster Edit only for the matching bot, on either tab", async () => {
    using ctx = setup();
    useBotsScreenStore.getState().setDetailsTab("knowledge");
    useBotsScreenStore.getState().openEditBot(ctx.bot.ref);
    expect(useBotsScreenStore.getState().detailsTab).toBe("knowledge");
    const other = makeBot({ handle: "other" });
    await using screen = await render(<BotDetailsBody bot={other} />, { container: column() });
    await expect.element(profileButton(screen)).toBeVisible();
    expect(useBotsScreenStore.getState().editingBot).toEqual(ctx.bot.ref);
    await screen.rerender(<BotDetailsBody bot={ctx.bot} />);
    await expect.element(screen.getByLabelText("Name")).toHaveValue("Scout");
    expect(useBotsScreenStore.getState().editingBot).toBeNull();
  });

  it("edits the name and role inline from the header and saves through useEditBot", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "identity");
    expect(document.querySelector("[role='dialog']")).toBeNull();
    const editor = screen.getByRole("region", { name: "Profile" });
    await expect.element(editor.getByLabelText("Name")).toHaveValue("Scout");
    await expect.element(editor.getByLabelText("Role")).toHaveValue("Tracks down sources");
    await expect.element(screen.getByRole("tablist")).not.toBeInTheDocument();
    // The header stays, without its edit buttons while an editor is open.
    await expect.element(screen.getByRole("heading", { name: "Scout" })).toBeVisible();
    await expect.element(profileButton(screen)).not.toBeInTheDocument();

    await editor.getByLabelText("Role").fill("Finds the best posts");
    await editor.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0]![0]).toEqual({
      ...mocks.initialValues,
      title: "Finds the best posts",
      modelSelection: null,
    });
    await expect.element(screen.getByRole("tablist")).toBeVisible();
  });

  it("disables Save and Cancel until the save finishes", async () => {
    using ctx = setup();
    let finish: (result: SaveResult) => void = () => {};
    mocks.save.mockImplementation(() => new Promise<SaveResult>((resolve) => (finish = resolve)));
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    await open(screen, "identity");

    const save = screen.getByRole("button", { name: "Save" });
    await expect.element(save).toBeEnabled();
    const button = save.element() as HTMLButtonElement;
    await save.click();
    // The spinner joins the label while saving, so keep the element itself.
    await vi.waitFor(() => expect(button.disabled).toBe(true));
    await expect.element(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(getComputedStyle(button).opacity).not.toBe("1");
    expect(button.querySelector("[data-slot='spinner'], svg")).not.toBeNull();
    finish({ ok: true });
    await expect.element(screen.getByRole("tablist")).toBeVisible();
  });

  it("names the model as the model picker's trigger does", async () => {
    using ctx = setup();
    mocks.providers = Atom.make<ReadonlyArray<ServerProvider>>([NAMED_CODEX]);
    const { BotModelField } =
      await vi.importActual<typeof import("../newBot/BotModelField")>("../newBot/BotModelField");
    await using screen = await render(
      <div>
        <BotDetailsBody bot={ctx.bot} />
        <div data-testid="real-picker">
          <BotModelField
            environmentId={ctx.bot.ref.environmentId}
            value={MODEL}
            onChange={() => {}}
          />
        </div>
      </div>,
      { container: column() },
    );

    const trigger = screen
      .getByTestId("real-picker")
      .element()
      .querySelector<HTMLElement>("[data-chat-provider-model-picker-label]");
    await vi.waitFor(() => expect(trigger?.textContent).toBe("GPT-6.2 Sol"));
    await vi.waitFor(() => expect(modelValue()).toBe(trigger!.textContent));
  });

  it("keeps the editor open and says why when saving fails", async () => {
    using ctx = setup();
    mocks.save.mockResolvedValue({ ok: false, message: "Disk full" });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "identity");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect.element(screen.getByRole("alert")).toHaveTextContent("Disk full");
    await expect.element(screen.getByRole("region", { name: "Profile" })).toBeVisible();
  });

  it("refuses an empty name or role without saving", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "identity");
    await screen.getByLabelText("Name").fill("");
    await screen.getByLabelText("Role").fill(" ");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect.element(screen.getByText("Give the bot a name")).toBeVisible();
    await expect.element(screen.getByText("Say what the bot does")).toBeVisible();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("goes Back to the same tab without saving, by button and by Escape", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "identity");
    await screen.getByLabelText("Name").fill("Changed");
    await screen.getByRole("button", { name: "Cancel" }).click();
    await expect.element(tabButton(screen, "settings")).toHaveAttribute("aria-selected", "true");

    await open(screen, "instructions");
    await expect.element(screen.getByRole("textbox")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(tabButton(screen, "knowledge")).toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByTestId("bot-row-instructions")).toBeVisible();

    await open(screen, "identity");
    await expect.element(screen.getByLabelText("Name")).toHaveValue("Scout");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("moves between the tabs with the arrow keys", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    (tabButton(screen, "settings").element() as HTMLElement).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(tabButton(screen, "knowledge")).toHaveAttribute("aria-selected", "true");
    await expect.element(tabButton(screen, "knowledge")).toHaveFocus();
    expect(useBotsScreenStore.getState().detailsTab).toBe("knowledge");
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(tabButton(screen, "settings")).toHaveFocus();
    await expect.element(screen.getByTestId("bot-model-card")).toBeVisible();
  });

  it("edits the instructions: the bot's brief", async () => {
    using ctx = setup();
    mocks.initialValues = {
      ...mocks.initialValues!,
      description: "Reads the feeds and drafts posts.",
    };
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "instructions");
    await expect.element(screen.getByRole("region", { name: "Instructions" })).toBeVisible();
    const brief = screen.getByRole("textbox");
    await expect.element(brief).toHaveValue("Reads the feeds and drafts posts.");
    await brief.fill("Finds three sources for every claim.");
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() =>
      expect(mocks.save.mock.calls[0]?.[0]).toMatchObject({
        description: "Finds three sources for every claim.",
        rules: "Ask before posting anything in public.",
      }),
    );
  });

  it("edits all the rules at once, one per line, and changes nothing else in the file", async () => {
    // Hand-edited: a changed template section, CRLF, trailing spaces, tabs and References.
    const edited = [
      "# Scout",
      "",
      "## Every turn",
      "",
      "1. Read MEMORY.md, then the inbox.   ",
      "",
      "## Your rules",
      "",
      "- Ask before posting anything in public.",
      "- Keep every draft short.",
      "",
      "## References",
      "",
      "Files and links to know about. Open one when the work needs it.",
      "",
      "- [Style guide](references/style.md)",
      "",
      "## Notes from Layton",
      "",
      "\tTabs stay.  ",
      "",
    ].join("\r\n");
    using ctx = setup({ rules: edited });
    const folder = memoryFolderAt(ctx.bot.project.workspaceRoot, {
      "AGENTS.md": edited,
      "GEMINI.md": edited,
    });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "rules");
    await expect.element(screen.getByRole("region", { name: "Rules" })).toBeVisible();
    const rules = screen.getByRole("textbox");
    await expect
      .element(rules)
      .toHaveValue("Ask before posting anything in public.\nKeep every draft short.");
    await rules.fill("Cite every source\nNever post without asking");
    await screen.getByRole("button", { name: "Save" }).click();

    const expected = edited.replace(
      "- Ask before posting anything in public.\r\n- Keep every draft short.\r\n",
      "- Cite every source\r\n- Never post without asking\r\n",
    );
    await vi.waitFor(() => expect(folder.files.get("AGENTS.md")).toBe(expected));
    expect(folder.files.get("GEMINI.md")).toBe(expected);
    expect(mocks.save).not.toHaveBeenCalled();
    await expect.element(screen.getByTestId("bot-rules-card")).toBeVisible();
  });

  it("opens the multiline rules editor from the add field when there are no rules yet", async () => {
    const empty =
      "# Scout\n\n## Your rules\n\n- None yet. Layton will add rules as you work together.\n";
    using ctx = setup({ rules: empty });
    const folder = memoryFolderAt(ctx.bot.project.workspaceRoot, {
      "AGENTS.md": empty,
      "GEMINI.md": empty,
    });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await tabButton(screen, "knowledge").click();
    expect(rowTexts("bot-rule")).toEqual([]);
    await screen.getByRole("button", { name: "+ Add rule" }).click();
    await screen.getByRole("button", { name: "Edit all rules" }).click();
    await expect.element(screen.getByRole("region", { name: "Rules" })).toBeVisible();
    await screen.getByRole("textbox").fill("Cite every source\nNever post without asking");
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() =>
      expect(folder.files.get("AGENTS.md")).toContain(
        "- Cite every source\n- Never post without asking\n",
      ),
    );
    await expect.element(screen.getByTestId("bot-rules-card")).toBeVisible();
  });

  it("picks an avatar inline from the header and saves it", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "avatar");
    expect(document.querySelector("[role='dialog']")).toBeNull();
    await screen.getByRole("button", { name: "Hexagon", exact: true }).click();
    await screen.getByRole("button", { name: "Purple", exact: true }).click();
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        { ...mocks.initialValues, modelSelection: null },
        {
          shape: "hexagon",
          color: "violet",
        },
      ),
    );
  });

  it("picks the bot's one model inline and saves it, with no chat rows", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "model");
    const model = screen.getByRole("group", { name: "Model" });
    await model.getByRole("button", { name: "Model gpt-test" }).click();
    await expect.element(model.getByRole("button", { name: "Model claude-test" })).toBeVisible();
    expect(visibleText()).not.toMatch(/This chat|New chats|next message/i);
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() =>
      expect(mocks.save.mock.calls[0]?.[0].modelSelection).toEqual(
        createModelSelection(ProviderInstanceId.make("claude"), "claude-test"),
      ),
    );
    await expect.element(screen.getByTestId("bot-model-card")).toBeVisible();
    // The chat runs on another provider instance, so the next message moves it.
    expect(mocks.setChatModel).not.toHaveBeenCalled();
  });

  it("moves a chat on the same provider to the saved model at once", async () => {
    using ctx = setup({
      chatModel: createModelSelection(ProviderInstanceId.make("codex"), "gpt-other"),
    });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "model");
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() => expect(mocks.setChatModel).toHaveBeenCalledOnce());
    expect(mocks.setChatModel).toHaveBeenCalledWith({
      environmentId: ctx.bot.chatRef!.environmentId,
      input: { threadId: ctx.bot.chatRef!.threadId, modelSelection: MODEL },
    });
    expect(mocks.save.mock.calls[0]![0].modelSelection).toEqual(MODEL);
  });

  it("pins the inherited environment model when the Model editor saves", async () => {
    using ctx = setup();
    const inherited = createModelSelection(ProviderInstanceId.make("claude"), "env-default");
    mocks.botModel = inherited;
    mocks.initialValues = { ...mocks.initialValues!, modelSelection: null };
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await vi.waitFor(() => expect(modelValue()).toBe("Unlisted model"));
    await open(screen, "model");
    const model = screen.getByRole("group", { name: "Model" });
    await expect.element(model.getByRole("button", { name: "Model env-default" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Model first-listed" }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0]![0].modelSelection).toEqual(inherited);
  });

  it.each([
    { case: "a bot with no chat", chat: "none" as const },
    { case: "a chat on the bot's model", chat: "idle" as const },
    { case: "a chat on another model", chat: "idle" as const, other: true },
  ])("names only the bot's model for $case", async ({ chat, other }) => {
    using ctx = setup({
      chat,
      ...(other
        ? { chatModel: createModelSelection(ProviderInstanceId.make("codex"), "gpt-other") }
        : {}),
    });
    mocks.providers = Atom.make<ReadonlyArray<ServerProvider>>([NAMED_CODEX]);
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    const row = screen.getByTestId("bot-row-model");
    await vi.waitFor(() => expect(modelValue()).toBe("GPT-6.2 Sol"));
    expect(row.element().textContent).toBe("ModelGPT-6.2 Sol");
    expect(visibleText()).not.toMatch(/This chat|GPT Other/);

    await row.click();
    await expect
      .element(screen.getByRole("group", { name: "Model" }).getByRole("button"))
      .toHaveTextContent("Model gpt-test");
    await expect.element(screen.getByRole("group", { name: "This chat" })).not.toBeInTheDocument();
  });

  it("says Not set without a model, and never names the chat's model", async () => {
    using ctx = setup({
      chatModel: createModelSelection(ProviderInstanceId.make("codex"), "gpt-unlisted"),
    });
    mocks.botModel = null;
    await using _screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await vi.waitFor(() => expect(modelValue()).toBe("Not set"));
    expect(visibleText()).not.toMatch(/No model|Default model|Unlisted model|This chat/);
  });

  it("stays in the editor while saving, and a late save never closes a newer editor", async () => {
    using ctx = setup();
    let finish: (result: SaveResult) => void = () => {};
    mocks.save.mockImplementationOnce(
      () => new Promise<SaveResult>((resolve) => (finish = resolve)),
    );
    const other = makeBot({ handle: "ledger", name: "Ledger", title: "Keeps the books" });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await open(screen, "identity");
    await screen.getByRole("button", { name: "Save" }).click();
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    await expect.element(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    screen
      .getByLabelText("Role")
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    await expect.element(screen.getByRole("region", { name: "Profile" })).toBeVisible();

    await screen.rerender(<BotDetailsBody bot={other} />);
    await open(screen, "instructions");
    await expect.element(screen.getByRole("region", { name: "Instructions" })).toBeVisible();
    finish({ ok: true });
    await screen.rerender(<BotDetailsBody bot={other} />);
    await expect.element(screen.getByRole("region", { name: "Instructions" })).toBeVisible();
    await expect.element(screen.getByRole("textbox")).toBeVisible();
  });

  it("keeps an unset project model unset when saving the name", async () => {
    using ctx = setup();
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    expect(ctx.bot.project.defaultModelSelection).toBeNull();

    await open(screen, "identity");
    await screen.getByRole("button", { name: "Save" }).click();

    await vi.waitFor(() => expect(mocks.save.mock.calls[0]?.[0].modelSelection).toBeNull());
  });

  it("opens the memory view from the Memory row", async () => {
    using ctx = setup();
    await using screen = await render(
      <>
        <BotDetailsBody bot={ctx.bot} />
        <BotMemoryDialog />
      </>,
      { container: column() },
    );

    await open(screen, "memory");
    expect(useBotsScreenStore.getState().memoryBot).toEqual(ctx.bot.ref);
    await expect.element(page.getByRole("heading", { name: "Scout's memory" })).toBeVisible();
    expect(page.getByTestId("chat-markdown").element().textContent).toBe(
      MEMORY.slice("# Memory\n\n".length),
    );
  });

  it("never shows file names, templates or the bots folder outside Developer", async () => {
    using ctx = setup();
    await using screen = await render(
      <>
        <BotDetailsBody bot={ctx.bot} />
        <BotMemoryDialog />
      </>,
      { container: column() },
    );

    for (const tab of ["settings", "knowledge"] as const) {
      await tabButton(screen, tab).click();
      expect(visibleText(), tab).not.toMatch(FORBIDDEN);
      expect(visibleText(), tab).not.toMatch(/@scout|handle/i);
    }

    for (const id of ["identity", "instructions", "rules", "avatar", "model"] as const) {
      await open(screen, id);
      await expect.element(screen.getByRole("button", { name: "Save" })).toBeVisible();
      expect(visibleText(), id).not.toMatch(FORBIDDEN);
      expect(visibleText(), id).not.toMatch(/@scout|handle/i);
      await screen.getByRole("button", { name: "Back" }).click();
    }

    await open(screen, "memory");
    await expect.element(page.getByRole("dialog")).toBeVisible();
    expect(visibleText().replaceAll(ctx.bot.project.workspaceRoot + "/MEMORY.md", "")).not.toMatch(
      FORBIDDEN,
    );
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    mocks.memory = { text: null, isPending: false, error: "Permission denied" };
    await open(screen, "memory");
    await expect.element(page.getByRole("alert")).toBeVisible();
    expect(visibleText().replaceAll(ctx.bot.project.workspaceRoot + "/MEMORY.md", "")).not.toMatch(
      FORBIDDEN,
    );
  });

  it("copies the handle and the folder path", async () => {
    using ctx = setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    try {
      await using screen = await render(<BotDetailsBody bot={ctx.bot} />, {
        container: column(),
      });
      await openDeveloper(screen);

      await userEvent.click(screen.getByRole("button", { name: "Copy handle" }));
      await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith("@scout"));

      await userEvent.click(screen.getByRole("button", { name: "Copy folder path" }));
      await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith("/home/u/Bots/scout"));
    } finally {
      writeText.mockRestore();
    }
  });

  it("has no Chat in Code for a bot without a chat", async () => {
    using ctx = setup({ chat: "none" });
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    await openDeveloper(screen);

    await expect.element(screen.getByTestId("bot-advanced-handle")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Chat in Code" }))
      .not.toBeInTheDocument();
  });

  it("opens the folder in the file manager on desktop only", async () => {
    using ctx = setup();
    {
      using _bridge = stubGlobal("desktopBridge", undefined);
      await using screen = await render(<BotDetailsBody bot={ctx.bot} />, {
        container: column(),
      });
      await openDeveloper(screen);
      await expect.element(screen.getByRole("button", { name: "Copy folder path" })).toBeVisible();
      await expect
        .element(screen.getByRole("button", { name: "Open folder" }))
        .not.toBeInTheDocument();
    }
    using _bridge = stubGlobal("desktopBridge", {});
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });
    await openDeveloper(screen);

    await userEvent.click(screen.getByRole("button", { name: "Open folder" }));

    await vi.waitFor(() =>
      expect(mocks.openInEditor).toHaveBeenCalledWith({
        environmentId: ctx.bot.project.environmentId,
        input: { cwd: "/home/u/Bots/scout", editor: "file-manager" },
      }),
    );
  });

  it("keeps a 200-character folder path and long values inside a 320 px column", async () => {
    const folder = `/home/u/${"very-long-folder-name/".repeat(9)}scout-the-bot`.slice(0, 200);
    expect(folder).toHaveLength(200);
    using ctx = setup({
      folder,
      rules: `# Scout\n\n## Your rules\n\n- ${"Always double-check every number. ".repeat(6)}\n`,
    });
    using _bridge = stubGlobal("desktopBridge", {});
    await page.viewport(800, 520);
    await using screen = await render(<BotDetailsBody bot={ctx.bot} />, { container: column() });

    await tabButton(screen, "knowledge").click();
    const rules = screen.getByTestId("bot-rules-card");
    await expect.element(rules).toBeVisible();
    expect(rules.element().scrollWidth).toBeLessThanOrEqual(rules.element().clientWidth);
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);

    await openDeveloper(screen);
    const path = screen.getByTestId("bot-advanced-folder");
    await expect.element(path).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Open folder" })).toBeVisible();
    const advanced = screen.getByRole("region", { name: "Advanced" }).element();
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);
    expect(advanced.scrollWidth).toBeLessThanOrEqual(advanced.clientWidth);

    await Promise.all(document.getAnimations().map((animation) => animation.finished));
    await path.hover();
    await vi.waitFor(() => {
      const popup = document.querySelector("[data-slot='tooltip-popup']");
      expect(popup?.textContent).toBe(folder);
    });
  });
});

/** As the shell places it: the bot page window, open. */
function placed(bot: Bot) {
  useBotsScreenStore.setState({ detailsOpen: true });
  return <BotPageWindow bot={bot} />;
}

async function screenshotBothThemes(name: string, directory = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // Theme colors transition; a capture mid-way shows neither theme.
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${directory}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("Bot page window", () => {
  it.each([1277, 1440, 390])(
    "fits at %i px on both tabs, the Advanced page and the profile editor",
    async (width) => {
      using ctx = setup();
      mocks.providers = Atom.make<ReadonlyArray<ServerProvider>>([NAMED_CODEX]);
      await page.viewport(width, width === 1277 ? 736 : 820);
      await using _screen = await render(placed(ctx.bot));

      await expect.element(page.getByTestId("bot-model-card")).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await screenshotBothThemes(`settings-${width}`);

      await page.getByRole("tab", { name: "Knowledge" }).click();
      await expect.element(page.getByTestId("bot-row-memory")).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await screenshotBothThemes(`knowledge-${width}`);

      await page.getByRole("tab", { name: "Settings" }).click();
      await page.getByTestId("bot-row-advanced").click();
      await expect.element(page.getByTestId("bot-advanced-folder")).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await screenshotBothThemes(`advanced-${width}`);
      await page.getByRole("button", { name: "Back" }).click();

      await profileButton(page).click();
      await expect.element(page.getByLabelText("Name")).toHaveValue("Scout");
      // The editor opens inside the window, not as a second dialog.
      expect(document.querySelectorAll("[role='dialog']").length).toBe(1);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await screenshotBothThemes(`profile-editor-${width}`);
    },
  );
});

describe("Bot page edit form beside the chat", () => {
  it.each(["red", "gold"] as const)("pins primary actions for a %s bot", async (color) => {
    using ctx = setup({ color });
    await page.viewport(1277, 736);
    await using _screen = await render(
      <>
        {placed(ctx.bot)}
        <BotMemoryDialog />
      </>,
    );

    for (const view of color === "red"
      ? (["identity"] as const)
      : (["identity", "instructions", "avatar", "model"] as const)) {
      await open(page, view);
      const save = page.getByRole("button", { name: "Save" });
      await expect.element(save).toBeVisible();
      await expect.element(page.getByRole("tablist")).not.toBeInTheDocument();
      expect(save.element().classList.contains("bg-primary")).toBe(true);
      const bottom = save.element().getBoundingClientRect().bottom;
      const windowBottom = page.getByRole("dialog").element().getBoundingClientRect().bottom;
      expect(bottom).toBeLessThanOrEqual(windowBottom);
      expect(bottom).toBeGreaterThan(windowBottom - 26);
      const scroller = page.getByTestId("bot-details-scroll").element().getBoundingClientRect();
      const footer = save.element().closest('[data-slot="bot-editor-footer"]')!;
      const bounds = footer.getBoundingClientRect();
      expect([bounds.left, bounds.right, bounds.top]).toEqual([
        scroller.left,
        scroller.right,
        scroller.bottom,
      ]);
      expect(getComputedStyle(footer).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      await screenshotBothThemes(`${view}-${color}`, EDITOR_SCREENSHOTS);
      await page.getByRole("button", { name: "Cancel" }).click();
    }
    if (color === "gold") {
      await open(page, "memory");
      await expect.element(page.getByRole("dialog", { name: "Scout's memory" })).toBeVisible();
      expect(page.getByRole("button", { name: "Copy path" }).element().clientHeight).toBe(
        page.getByText("Close", { exact: true }).element().clientHeight,
      );
      await screenshotBothThemes("memory", EDITOR_SCREENSHOTS);
    }
  });
});
