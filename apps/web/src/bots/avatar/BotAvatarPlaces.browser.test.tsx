import type { ScopedThreadRef } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, type Locator } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { avatarFromHandle } from "./botAvatar.logic";
import { BOT_AVATAR_PX, type BotAvatarSize } from "./BotAvatar";
import type { Bot } from "../botRoster";
import { BotChatMissing } from "../chat/BotChatMissing";
import { BotChatTranscript } from "../chat/BotChatTranscript";
import { BotDetailsPanel } from "../details/BotDetailsPanel";
import { BotMemoryDialog } from "../newBot/BotMemoryDialog";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";

const mocks = vi.hoisted(() => ({ bots: [] as Bot[] }));

vi.mock("~/state/use-orchestration-command", () => ({ useOrchestrationCommand: () => vi.fn() }));
vi.mock(import("../useBots"), () => ({
  useBots: () => ({ bots: mocks.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock(import("../newBot/useBotMemory"), () => ({
  useBotMemory: () => ({ text: "- Posts at 9 AM", isPending: false, error: null }),
}));
vi.mock(import("../chat/useBotChatItems"), () => ({
  useBotChatItems: () => ({
    items: [],
    status: "ready",
    working: false,
    hasEarlier: false,
    loadEarlier: () => {},
  }),
}));
vi.mock(import("../routines/RoutinesCard"), () => ({ RoutinesCard: () => null }));
vi.mock(import("../details/BotUsageCard"), () => ({ BotUsageCard: () => null }));
vi.mock(import("../details/BotSettingsTab"), () => ({ BotSettingsTab: (() => null) as never }));
vi.mock(import("../details/BotKnowledgeTab"), () => ({
  BotKnowledgeTab: (() => null) as never,
}));
vi.mock(import("../details/environment/useBotEnvironment"), () => ({
  useBotEnvironment: () => ({ environment: null, reload: () => {} }) as never,
}));
vi.mock(import("../details/skills/GitHubSkillsSection"), () => ({
  useGitHubSkills: () => ({ skills: null, refresh: () => {} }),
}));

// Screenshots for the design check only: VITE_BOTDECK_SCREENSHOTS=1 vp test run <this file>
const SCREENSHOTS = import.meta.env.VITE_BOTDECK_SCREENSHOTS === "1";
const SCOUT = makeBot({ name: "Scout", handle: "scout" });

/** The bot's avatar is its geometric face with eyes, at the size the place asks for. */
async function expectFace(avatar: Locator, size: BotAvatarSize | number) {
  await expect.element(avatar).toBeVisible();
  const face = avatar.element();
  expect(face.tagName).toBe("svg");
  expect(face).toHaveAttribute("data-bot-avatar-shape", avatarFromHandle("scout").shape);
  expect(face.querySelectorAll("[data-bot-avatar-eyes] path")).toHaveLength(2);
  const { width, height } = face.getBoundingClientRect();
  const px = typeof size === "number" ? size : BOT_AVATAR_PX[size];
  expect(width).toBe(px);
  expect(height).toBe(px);
}

async function capture(name: string) {
  if (!SCREENSHOTS) return;
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({
        path: `../../../../../.t3/screenshots/bot-xw98.5/${name}-${theme}.png`,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

function frame(className: string): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.style.height = "100vh";
  return element;
}

describe("bot avatar in every place that shows one bot", () => {
  it("shows the face in an empty chat", async () => {
    await page.viewport(1280, 720);
    await using screen = await render(
      <BotChatTranscript bot={SCOUT} chatRef={SCOUT.chatRef as ScopedThreadRef} />,
      { container: frame(BOTS_THEME.chatSurface) },
    );
    await expect.element(screen.getByText("Say hi to Scout")).toBeVisible();
    await expectFace(screen.getByRole("img", { name: "Scout" }), "lg");
    await capture("empty-chat");
  });

  it("shows the face where the chat is missing", async () => {
    await page.viewport(1280, 720);
    await using screen = await render(<BotChatMissing bot={makeBot({ chat: "none" })} />, {
      container: frame("flex bg-background text-foreground"),
    });
    await expect.element(screen.getByText("No chat yet")).toBeVisible();
    await expectFace(screen.getByRole("img", { name: "Scout" }), "lg");
    await capture("missing-chat");
  });

  it("shows the face in the details panel", async () => {
    await page.viewport(1280, 720);
    await using screen = await render(<BotDetailsPanel bot={SCOUT} onClose={() => {}} />, {
      container: frame("flex w-80 bg-background text-foreground"),
    });
    await expect.element(screen.getByRole("heading", { name: "Scout" })).toBeVisible();
    // The bot page header draws its face larger than xl, as in the mockup.
    await expectFace(screen.getByRole("img", { name: "Scout" }), 108);
    await capture("details");
  });

  it("shows the face beside the memory dialog title, big enough to read as the bot", async () => {
    await page.viewport(1280, 720);
    mocks.bots = [SCOUT];
    useBotsScreenStore.setState({ memoryBot: SCOUT.ref });
    try {
      await using _screen = await render(<BotMemoryDialog />);
      const dialog = page.getByRole("dialog");
      await expect.element(dialog.getByRole("heading", { name: "Scout's memory" })).toBeVisible();
      await expectFace(dialog.getByRole("img", { name: "Scout" }), "md");
      await capture("memory");
    } finally {
      mocks.bots = [];
      useBotsScreenStore.setState({ memoryBot: null });
    }
  });
});
