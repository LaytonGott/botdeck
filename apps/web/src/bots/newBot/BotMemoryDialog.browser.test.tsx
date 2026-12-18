import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { makeBot } from "../testing/fixtures";
import { BotMemoryDialog } from "./BotMemoryDialog";

const mocks = vi.hoisted(() => ({
  bot: null as Bot | null,
  memory: { text: null as string | null, isPending: false, error: null as unknown },
  openFile: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("../useBots", () => ({
  useBots: () => ({ bots: mocks.bot ? [mocks.bot] : [], isPending: false, hasFailedReads: false }),
}));

vi.mock("./useBotMemory", () => ({ useBotMemory: () => mocks.memory }));

vi.mock("~/components/ChatMarkdown", () => ({
  default: (props: { text: string }) => (
    <div data-testid="chat-markdown" className="whitespace-pre-wrap text-sm">
      {props.text}
    </div>
  ),
}));

vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: () =>
    ({
      serverConfig: {
        availableEditors: ["file-manager"],
        keybindingsConfigPath: "/host/state/keybindings.json",
      },
    }) as never,
}));
vi.mock(import("~/remoteOpen"), async (original) => ({
  ...(await original()),
  useRemoteOpenResolution: () => ({ isResolved: true, state: { mode: "local-exec" } }) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => mocks.openFile }));

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => mocks.navigate,
}));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-wh4.3";

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

const MEMORY = ["# Memory", "", "- Layton posts at 9 AM", "- Skip crypto news"].join("\n");

async function openMemory(
  options: { chat?: "idle" | "none" } = {},
): Promise<{ readonly bot: Bot } & Disposable> {
  await page.viewport(1280, 768);
  mocks.memory = { text: MEMORY, isPending: false, error: null };
  mocks.openFile.mockReset();
  mocks.navigate.mockReset();
  const bot = makeBot({ name: "Scout", chat: options.chat ?? "idle" });
  mocks.bot = bot;
  useBotsScreenStore.setState({ memoryBot: bot.ref });
  return {
    bot,
    [Symbol.dispose]() {
      mocks.bot = null;
      useBotsScreenStore.setState({ memoryBot: null });
    },
  };
}

describe("BotMemoryDialog", () => {
  it("stays closed while no memory is requested", async () => {
    await using _screen = await render(<BotMemoryDialog />);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows MEMORY.md rendered as markdown under the bot's name", async () => {
    using _fixture = await openMemory();
    await using _screen = await render(<BotMemoryDialog />);
    await expect.element(page.getByRole("heading", { name: "Scout's memory" })).toBeVisible();
    expect(page.getByTestId("chat-markdown").element().textContent).toBe(
      MEMORY.slice("# Memory\n\n".length),
    );
    await screenshotBothThemes("memory-1280");
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("shows loading, missing and error states without navigating", async () => {
    using _fixture = await openMemory();
    mocks.memory = { text: null, isPending: true, error: null };
    await using screen = await render(<BotMemoryDialog />);
    await expect.element(page.getByText("Loading…")).toBeVisible();

    mocks.memory = { text: null, isPending: false, error: null };
    await screen.rerender(<BotMemoryDialog />);
    await expect.element(page.getByText("No memory recorded yet")).toBeVisible();
    await screenshotBothThemes("memory-empty-1280");

    mocks.memory = { text: "  \n", isPending: false, error: null };
    await screen.rerender(<BotMemoryDialog />);
    await expect.element(page.getByText("No memory recorded yet")).toBeVisible();

    mocks.memory = { text: null, isPending: false, error: "Permission denied" };
    await screen.rerender(<BotMemoryDialog />);
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Could not read what the bot remembers");

    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.openFile).not.toHaveBeenCalled();
  });

  it("scrolls a 300-line file inside the dialog", async () => {
    using _fixture = await openMemory();
    mocks.memory = {
      text: Array.from({ length: 300 }, (_, index) => `- Note ${index + 1}`).join("\n"),
      isPending: false,
      error: null,
    };
    await using _screen = await render(<BotMemoryDialog />);
    await expect.element(page.getByText("Note 300", { exact: false })).toBeInTheDocument();

    const popup = document.querySelector<HTMLElement>("[data-slot=dialog-popup]")!;
    const viewport = popup.querySelector<HTMLElement>("[data-slot=scroll-area-viewport]")!;
    expect(popup.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight);
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
    await expect.element(page.getByText("Close", { exact: true })).toBeVisible();
    await screenshotBothThemes("memory-long-1280");
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("opens MEMORY.md in the system app without leaving the chat", async () => {
    using fixture = await openMemory();
    const { bot } = fixture;
    await using _screen = await render(<BotMemoryDialog />);
    await page.getByRole("button", { name: "Open file" }).click();

    expect(mocks.openFile).toHaveBeenCalledWith({
      environmentId: bot.ref.environmentId,
      input: { cwd: bot.project.workspaceRoot + "/MEMORY.md", editor: "file-manager" },
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("opens files for a bot without a chat, and Close closes", async () => {
    using _fixture = await openMemory({ chat: "none" });
    await using _screen = await render(<BotMemoryDialog />);
    await expect.element(page.getByRole("heading", { name: "Scout's memory" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open file" })).toBeVisible();
    await page.getByText("Close", { exact: true }).click();
    expect(useBotsScreenStore.getState().memoryBot).toBeNull();
  });
});
