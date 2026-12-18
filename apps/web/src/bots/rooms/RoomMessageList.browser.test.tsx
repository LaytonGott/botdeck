import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { getSyntaxHighlighterPromise } from "~/lib/syntaxHighlighting";
import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { BOTS_THEME } from "../screen/botsTheme";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { RoomMessageList } from "./RoomMessageList";
import type { StoredRoom } from "./roomTypes";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-yta.7";

const FENCED = [
  "Release checklist:",
  "```",
  "setup",
  "@user approve?",
  "cleanup",
  "```",
  "Then we ship.",
].join("\n");

const STORED: StoredRoom = {
  key: "env-1~project-scout~room-fence",
  host: { environmentId: EnvironmentId.make("env-1"), projectId: ProjectId.make("project-scout") },
  hostCwd: "/home/u/Bots/scout",
  room: {
    id: "room-fence",
    name: "Launch plan",
    members: [
      { handle: "scout", name: "Scout" },
      { handle: "editor", name: "Editor" },
    ],
    messages: [{ id: "f1", author: "editor", text: FENCED, at: "2026-12-01T11:00:00.000Z" }],
    needsYou: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    memberThreads: {},
    lastSeen: {},
  },
};

// Real ChatMarkdown and Shiki: the highlight lands on the rendered code line, not the block.
it("highlights only the @user line of a code fence and keeps the fence one block", async () => {
  // The block suspends until the shared highlighter loads, which can outlast vi.waitFor on a busy runner.
  await getSyntaxHighlighterPromise("text");
  await page.viewport(720, 480);
  await using screen = await render(
    <div className={cn(BOTS_THEME.shell, "flex h-dvh flex-col")}>
      <RoomMessageList stored={STORED} bots={[]} speaking={null} notices={[]} />
    </div>,
  );

  await vi.waitFor(() =>
    expect(screen.container.querySelector("pre .line[data-room-user-mention]")).not.toBeNull(),
  );
  const blocks = screen.container.querySelectorAll("pre");
  expect(blocks).toHaveLength(1);
  const lines = [...blocks[0]!.querySelectorAll(".line")].filter((line) => line.textContent);
  expect(lines.map((line) => line.textContent)).toEqual(["setup", "@user approve?", "cleanup"]);
  expect(lines.map((line) => line.hasAttribute("data-room-user-mention"))).toEqual([
    false,
    true,
    false,
  ]);
  const highlighted = [...screen.container.querySelectorAll("[data-room-user-mention]")];
  expect(highlighted.map((element) => element.textContent)).toEqual(["@user approve?"]);

  const [setup, mention, cleanup] = lines.map(
    (line) => getComputedStyle(line as HTMLElement).backgroundColor,
  );
  expect(mention).not.toBe(setup);
  expect(cleanup).toBe(setup);

  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await settleThemeForScreenshot();
      await page.screenshot({
        path: `${SCREENSHOTS}/room-fenced-mention-720-${theme}.png`,
        element: screen.container,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
});
