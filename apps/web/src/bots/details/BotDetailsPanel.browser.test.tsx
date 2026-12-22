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

import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BotPageWindow } from "../screen/BotPageWindow";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { KIRO_PROVIDER } from "./kiroProvider.fixture";
import { memoryFolderAt, resetMemoryFolders } from "./knowledge/memoryBotFolder";
import { BotDetailsPanel } from "./BotDetailsPanel";

const cards = vi.hoisted(() => ({
  tall: false,
  defaultModel: null as ModelSelection | null,
  providers: null as unknown,
}));

function MockCard({
  testId,
  label,
  bot,
  rows = cards.tall ? 30 : 2,
}: {
  testId: string;
  label: string;
  bot: Bot;
  rows?: number;
}) {
  return (
    <section data-testid={testId} data-bot={bot.manifest.handle} className={BOTS_THEME.card}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={BOTS_THEME.cardRow}>
          <span className="truncate text-sm">{index === 0 ? label : "Mocked row"}</span>
        </div>
      ))}
    </section>
  );
}

vi.mock(import("../routines/RoutinesCard"), () => ({
  RoutinesCard: ({ bot }: { bot: Bot }) => (
    <MockCard testId="routines-card" label="Routines card" bot={bot} />
  ),
}));
vi.mock(import("./BotUsageCard"), () => ({
  BotUsageCard: ({ bot }: { bot: Bot }) => (
    <MockCard testId="usage-card" label="Usage card" bot={bot} />
  ),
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
// What the real tabs read.
vi.mock(import("~/state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: (() => ({
    data: { contents: "", exists: false },
    isPending: false,
    isSuccess: true,
    error: null,
  })) as never,
}));
vi.mock(import("../newBot/useBotMemory"), () => ({
  useBotMemory: () => ({ text: null, isPending: false, error: null }) as never,
}));
vi.mock(import("../chat/useBotModel"), () => ({
  useBotModel: () => cards.defaultModel,
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: ((id: never) =>
        cards.providers ?? actual.serverEnvironment.providersValueAtom(id)) as never,
    },
  };
});
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => async () => undefined) as never,
}));

const SCOUT = makeBot({ handle: "scout", name: "Scout", title: "Tracks down sources" });
const LEDGER = makeBot({ handle: "ledger", name: "Ledger", title: "Keeps the books" });
// 60 characters, to check the name wraps inside a 320 px panel.
const LONG_NAME = "Quartermaster of the Northern Depot and the Weekend Errands!";
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-fj71/panel";
const CODEX = ProviderInstanceId.make("codex");
const NAMED_CODEX: ServerProvider = {
  instanceId: CODEX,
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
// The open chat runs a different model than the bot's; the Model row names only the bot's.
const SCOUT_ON_OTHER_MODEL = makeBot({
  handle: "scout",
  name: "Scout",
  title: "Tracks down sources",
  shell: { modelSelection: createModelSelection(CODEX, "gpt-other") },
});

function scopedState(): Disposable {
  const initial = useBotsScreenStore.getInitialState();
  return {
    [Symbol.dispose]: () => {
      useBotsScreenStore.setState(initial, true);
      cards.tall = false;
      cards.defaultModel = null;
      cards.providers = null;
      resetMemoryFolders();
    },
  };
}

function sizedContainer(): HTMLElement {
  const container = document.createElement("div");
  container.className = "flex h-dvh w-80 bg-background text-foreground";
  return container;
}

function Panel({ bot, onClose = () => {} }: { bot: Bot; onClose?: () => void }) {
  return <BotDetailsPanel bot={bot} onClose={onClose} />;
}

/** The window the shell opens from the chat header. */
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
      // Theme colors transition; a capture mid-way shows neither theme.
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("BotDetailsPanel", () => {
  it("shows the 108 px avatar box on the banner, name and role, and no handle", async () => {
    using _state = scopedState();
    await page.viewport(1440, 800);
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });

    const name = screen.getByRole("heading", { name: "Scout" });
    await expect.element(name).toBeVisible();
    await expect.element(screen.getByText("Tracks down sources")).toBeVisible();
    const header = screen.getByTestId("bot-details-header").element();
    const texts = [header, ...header.querySelectorAll("*")].map(
      (element) => element.textContent?.trim() ?? "",
    );
    expect(texts.filter((text) => text.startsWith("@"))).toEqual([]);
    expect(screen.container.textContent).not.toContain("@scout");

    const avatar = screen.getByRole("button", { name: "Change avatar" });
    expect(avatar.element().nextElementSibling).toBe(name.element());
    const box = avatar.element().getBoundingClientRect();
    expect(Math.abs(box.width - 108)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - 108)).toBeLessThanOrEqual(1);
    const nameButton = screen.getByRole("button", { name: "Scout", exact: true });
    expect(nameButton.element()).toBe(screen.getByTestId("bot-edit-profile").element());
    await expect.element(screen.getByText("Edit profile")).not.toBeInTheDocument();
  });

  it("shows Model and Runs on, Connectors, Routines and Advanced under Settings, with Usage set aside", async () => {
    using _state = scopedState();
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });

    await expect
      .element(screen.getByRole("tab", { name: "Settings", exact: true }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByTestId("routines-card")).toBeVisible();
    const order = [...screen.container.querySelectorAll("[data-testid$='-card']")].map((el) =>
      el.getAttribute("data-testid"),
    );
    expect(order).toEqual(["bot-model-card", "bot-connectors-card", "routines-card"]);
    await expect.element(screen.getByTestId("bot-row-runs-on")).toBeVisible();
    await expect.element(screen.getByTestId("bot-row-advanced")).toBeVisible();

    await screen.getByTestId("bot-row-advanced").click();
    await expect.element(screen.getByTestId("usage-card")).toBeVisible();
  });

  it("names the tabs Settings and Knowledge", async () => {
    using _state = scopedState();
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });

    const tabs = screen.getByRole("tablist", { name: "Bot sections" });
    await expect.element(tabs).toBeVisible();
    expect([...tabs.element().querySelectorAll("button")].map((tab) => tab.textContent)).toEqual([
      "Settings",
      "Knowledge",
    ]);
    expect(screen.container.textContent).not.toContain("Details");
  });

  it("switches to Knowledge through the store and keeps the tab across bots", async () => {
    using _state = scopedState();
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });

    await screen.getByRole("tab", { name: "Knowledge", exact: true }).click();
    await expect.element(screen.getByTestId("bot-row-memory")).toBeVisible();
    expect(useBotsScreenStore.getState().detailsTab).toBe("knowledge");
    expect(screen.container.querySelector("[data-testid='routines-card']")).toBeNull();

    await screen.rerender(<Panel bot={LEDGER} />);
    await expect.element(screen.getByRole("heading", { name: "Ledger" })).toBeVisible();
    await expect.element(screen.getByTestId("bot-row-memory")).toBeVisible();

    useBotsScreenStore.getState().setDetailsTab("settings");
    await expect.element(screen.getByTestId("routines-card")).toHaveAttribute("data-bot", "ledger");
    await expect.element(screen.getByTestId("bot-row-memory")).not.toBeInTheDocument();
  });

  it("reads the tab from the store on mount", async () => {
    using _state = scopedState();
    useBotsScreenStore.getState().setDetailsTab("knowledge");
    await using screen = await render(<Panel bot={LEDGER} />, { container: sizedContainer() });
    await expect.element(screen.getByTestId("bot-row-instructions")).toBeVisible();
  });

  it("closes from the close button and from Escape inside the panel only", async () => {
    using _state = scopedState();
    const onClose = vi.fn();
    const outside = document.createElement("button");
    document.body.append(outside);
    try {
      await using screen = await render(<Panel bot={SCOUT} onClose={onClose} />, {
        container: sizedContainer(),
      });

      await screen.getByRole("button", { name: "Close details" }).click();
      expect(onClose).toHaveBeenCalledTimes(1);

      outside.focus();
      await userEvent.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalledTimes(1);

      (
        screen.getByRole("tab", { name: "Knowledge", exact: true }).element() as HTMLElement
      ).focus();
      await userEvent.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalledTimes(2);
    } finally {
      outside.remove();
    }
  });

  it("shows the handle only in Advanced's Developer section", async () => {
    using _state = scopedState();
    await page.viewport(1440, 800);
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });
    await expect.element(screen.getByRole("heading", { name: "Scout" })).toBeVisible();
    expect(document.body.innerText).not.toContain("@scout");

    await screen.getByRole("tab", { name: "Knowledge", exact: true }).click();
    await expect.element(screen.getByTestId("bot-row-memory")).toBeVisible();
    expect(document.body.innerText).not.toContain("@scout");

    await screen.getByRole("tab", { name: "Settings", exact: true }).click();
    await screen.getByTestId("bot-row-advanced").click();
    const developer = screen.getByRole("region", { name: "Developer" });
    await expect.element(developer.getByText("@scout")).toBeVisible();
    const header = screen.getByTestId("bot-details-header").element();
    expect(header.textContent).not.toContain("@");
  });

  it("reserves the scrollbar gutter so the tabs never shift between Settings and Knowledge", async () => {
    using _state = scopedState();
    // Settings fits; Knowledge, with many skills, scrolls.
    const skills = Object.fromEntries(
      Array.from({ length: 24 }, (_, index) => [
        `.agents/skills/skill-${index}/SKILL.md`,
        `---\nname: skill-${index}\ndescription: Skill number ${index}.\n---\n`,
      ]),
    );
    memoryFolderAt(SCOUT.project.workspaceRoot, skills);
    await page.viewport(1440, 1000);
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });

    const scroller = screen.getByTestId("bot-details-scroll").element();
    expect(getComputedStyle(scroller).scrollbarGutter).toBe("stable");
    const tabs = screen.getByRole("tablist", { name: "Bot sections" });
    await expect.element(screen.getByTestId("routines-card")).toBeVisible();
    expect(scroller.scrollHeight).toBeLessThanOrEqual(scroller.clientHeight);
    const settings = tabs.element().getBoundingClientRect();
    const firstCard = screen.getByTestId("bot-model-card").element().getBoundingClientRect();

    await screen.getByRole("tab", { name: "Knowledge", exact: true }).click();
    await expect.element(screen.getByTestId("bot-skill-skill-23")).toBeInTheDocument();
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    const knowledge = tabs.element().getBoundingClientRect();
    const knowledgeCard = screen.getByTestId("bot-skills-card").element().getBoundingClientRect();
    expect(knowledge.left).toBe(settings.left);
    expect(knowledge.width).toBe(settings.width);
    expect(knowledgeCard.left).toBe(firstCard.left);
    expect(knowledgeCard.width).toBe(firstCard.width);
  });

  it("wraps a 60-character name to two lines at 320 px without scrolling sideways", async () => {
    using _state = scopedState();
    expect(LONG_NAME).toHaveLength(60);
    await page.viewport(320, 700);
    const bot = makeBot({
      handle: "quartermaster-of-the-northern-depot-and-weekend-errands",
      name: LONG_NAME,
      title: "Orders supplies, tracks deliveries and chases late invoices every week",
    });
    await using screen = await render(<Panel bot={bot} />, { container: sizedContainer() });

    const name = screen.getByRole("heading", { name: LONG_NAME });
    await expect.element(name).toBeVisible();
    const heading = name.element() as HTMLElement;
    const lineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);
    expect(heading.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight * 2 + 1);
    expect(heading.getBoundingClientRect().height).toBeGreaterThan(lineHeight);

    const scroller = screen.getByTestId("bot-details-scroll").element();
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });

  it("scrolls the full-width banner with the panel content while keeping Close visible", async () => {
    using _state = scopedState();
    cards.tall = true;
    await page.viewport(1440, 600);
    await using screen = await render(<Panel bot={SCOUT} />, { container: sizedContainer() });

    await expect.element(screen.getByTestId("routines-card")).toBeInTheDocument();
    const scroller = screen.getByTestId("bot-details-scroll").element();
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(screen.container.getBoundingClientRect().height).toBe(600);
    expect(document.documentElement.scrollHeight).toBe(600);

    const banner = getComputedStyle(scroller);
    expect(banner.backgroundImage).toContain("linear-gradient");
    expect(banner.backgroundSize).toBe("100% 96px");
    expect(banner.backgroundAttachment).toBe("scroll");
    scroller.scrollTop = 40;
    await vi.waitFor(() => expect(getComputedStyle(scroller).backgroundPositionY).toBe("-40px"));

    scroller.scrollTop = scroller.scrollHeight;
    await vi.waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(40));
    await expect.element(screen.getByRole("button", { name: "Close details" })).toBeVisible();
  });

  it("names only the bot's model, never the chat's Kiro default", async () => {
    using _state = scopedState();
    cards.defaultModel = createModelSelection(CODEX, "gpt-test");
    cards.providers = Atom.make<ReadonlyArray<ServerProvider>>([NAMED_CODEX, KIRO_PROVIDER]);
    const bot = makeBot({
      handle: "scout",
      name: "Scout",
      title: "Tracks down sources",
      shell: { modelSelection: createModelSelection(KIRO_PROVIDER.instanceId, "default") },
    });
    await page.viewport(1277, 736);
    await using _screen = await render(placed(bot));
    await expect.element(page.getByTestId("bot-row-model")).toHaveTextContent("ModelGPT-6.2 Sol");
    expect(document.body.innerText).not.toMatch(/This chat|Kiro default/);
  });

  it.each([1277, 1440, 1024, 900, 390])("screenshots both tabs at %i px", async (width) => {
    using _state = scopedState();
    cards.defaultModel = createModelSelection(CODEX, "gpt-test");
    cards.providers = Atom.make<ReadonlyArray<ServerProvider>>([NAMED_CODEX]);
    await page.viewport(width, width === 1277 ? 736 : 800);
    await using _screen = await render(placed(SCOUT_ON_OTHER_MODEL));

    const model = page.getByTestId("bot-row-model");
    await expect.element(model).toBeVisible();
    expect(model.element().textContent).toBe("ModelGPT-6.2 Sol");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    expect(model.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(800);
    await screenshotBothThemes(`settings-${width}`);

    await page.getByRole("tab", { name: "Knowledge", exact: true }).click();
    await expect.element(page.getByTestId("bot-row-memory")).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    await screenshotBothThemes(`knowledge-${width}`);
  });
});
