import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import type { BotChatDetailsItem, BotDetailStep } from "./botChatItems";
import { BotWorkDetails } from "./BotWorkDetails";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.7";
const BOT = makeBot({ handle: "scout", name: "Scout" });
const CHAT_REF = BOT.chatRef!;
const AT = "2026-12-01T09:00:00.000Z";

function step(overrides: Partial<BotDetailStep> & Pick<BotDetailStep, "id">): BotDetailStep {
  return {
    kind: "work",
    label: null,
    detail: null,
    tone: "tool",
    status: "done",
    changedFiles: [],
    ...overrides,
  };
}

function details(overrides: Partial<BotChatDetailsItem> = {}): BotChatDetailsItem {
  return {
    kind: "details",
    id: "details:1",
    at: AT,
    steps: [
      step({ id: "s1", tone: "thinking", status: null }),
      step({ id: "s2", label: "Read file", detail: "src/inbox/sort.ts" }),
      step({ id: "s3", label: "Edited files", detail: "apply_patch", changedFiles: ["a", "b"] }),
    ],
    filesChanged: ["src/inbox/sort.ts", "src/inbox/rules/label.ts"],
    running: false,
    failed: false,
    ...overrides,
  };
}

const RUNNING = details({
  id: "details:running",
  steps: [
    step({ id: "r1", tone: "thinking", status: null }),
    step({ id: "r2", label: "Search the web", detail: "best CRM for 5 people", status: "running" }),
  ],
  filesChanged: [],
  running: true,
});

const FAILED = details({
  id: "details:failed",
  steps: [
    step({ id: "f1", label: "Run command", detail: "npm test", status: "failed", tone: "error" }),
  ],
  filesChanged: [],
  failed: true,
});

const EVERY_KIND = details({
  id: "details:kinds",
  steps: [
    step({ id: "k1", tone: "thinking", status: null }),
    step({ id: "k2", detail: "rg --files src", status: "done" }),
    step({ id: "k3", kind: "plan", tone: "info", status: null, detail: "Sort the inbox" }),
    step({ id: "k4", kind: "html", tone: "info", status: null }),
    step({ id: "k5", kind: "app", tone: "info", status: null }),
    step({ id: "k6", kind: "sent", tone: "info", status: null, detail: "Done, see the list" }),
    step({ id: "k7", kind: "event", tone: "info", status: null }),
    step({ id: "k8", kind: "system", tone: "info", status: null, detail: "Session restarted" }),
    step({ id: "k9", label: "Run command", detail: "npm test", status: "failed", tone: "error" }),
    step({ id: "k10", label: "Search the web", detail: "crm pricing", status: "running" }),
  ],
  filesChanged: [],
});

async function renderItems(items: ReadonlyArray<BotChatDetailsItem>, width = 1280, bot = BOT) {
  await page.viewport(width, 800);
  return render(
    <div className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-3 bg-background py-4")}>
      {items.map((item) => (
        <BotWorkDetails key={item.id} item={item} bot={bot} chatRef={CHAT_REF} />
      ))}
    </div>,
  );
}

async function screenshotBothThemes(element: Element, name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png`, element });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("BotWorkDetails", () => {
  it("is collapsed by default and summarises a done stretch of work", async () => {
    await using screen = await renderItems([details()]);
    const toggle = screen.getByRole("button", {
      name: "2 files changed",
    });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(screen.getByRole("list", { name: "Steps" })).not.toBeInTheDocument();
  });

  it("reads Working… with the accent pulse while running, and never opens by itself", async () => {
    await using screen = await renderItems([RUNNING]);
    const toggle = screen.getByRole("button", { name: "Working…" });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    const dot = toggle.element().querySelector("span[aria-hidden]")!;
    expect(dot.className).toContain("motion-safe:animate-status-pulse");
    expect(dot.className).toContain(botAccent(BOT.manifest).dot);
    expect(toggle.element().textContent).not.toContain("Show details");
  });

  it.each([
    ["question", { hasPendingUserInput: true }],
    ["approval", { hasPendingApprovals: true }],
    ["subagent question", { pendingSubagentRequest: "user_input" as const }],
  ])("reads Your turn, not Working…, while a %s is pending", async (_, shell) => {
    const waiting = makeBot({ handle: "scout", name: "Scout", shell });
    await using screen = await renderItems([RUNNING, details()], 1280, waiting);
    const toggle = screen.getByRole("button", { name: "Your turn" });
    await expect.element(toggle).toBeVisible();
    await expect.element(screen.getByText("Working…")).not.toBeInTheDocument();
    expect(toggle.element().querySelector(".motion-safe\\:animate-status-pulse")).toBeNull();
    await expect.element(screen.getByRole("button", { name: "2 files changed" })).toBeVisible();
  });

  it("names a failed stretch of work in the error style", async () => {
    await using screen = await renderItems([FAILED]);
    const toggle = screen.getByRole("button", { name: "Something went wrong" });
    await expect.element(toggle).toBeVisible();
    await expect
      .element(toggle.getByText("Something went wrong"))
      .toHaveClass("text-destructive-foreground");
  });

  it("expands to the steps with fallback labels and status marks", async () => {
    await using screen = await renderItems([EVERY_KIND]);
    const toggle = screen.getByRole("button", { name: "Working…" });
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("list", { name: "Steps" });
    const labels = [...list.element().querySelectorAll("li")].map(
      (row) => row.querySelector("[data-step-label]")!.textContent,
    );
    expect(labels).toEqual([
      "Thinking",
      "Used a tool",
      "Made a plan",
      "Made a page",
      "Opened an app",
      "Sent a message",
      "Update",
      "Note",
      "Run command",
      "Working…",
    ]);
    const rows = list.element().querySelectorAll("li");
    expect(rows[1]!.dataset.stepStatus).toBe("done");
    expect(screen.container.querySelectorAll("summary")).toHaveLength(1);
    await expect.element(list.getByLabelText("Done")).toBeVisible();
    await expect.element(list.getByLabelText("Failed")).toBeVisible();
    const running = rows[9]!;
    expect(running.dataset.stepStatus).toBe("running");
    expect(running.querySelector(".motion-safe\\:animate-status-pulse")).not.toBeNull();
    await toggle.click();
    await expect.element(list).not.toBeInTheDocument();
  });

  it("shows the last 30 of 35 steps until Show all 35 steps", async () => {
    const steps = Array.from({ length: 35 }, (_, index) =>
      step({ id: `m${index + 1}`, label: `Step ${index + 1}` }),
    );
    await using screen = await renderItems([details({ steps, filesChanged: [] })]);
    await screen.getByRole("button", { name: "Step 35" }).click();
    const list = screen.getByRole("list", { name: "Steps" });
    await expect.element(list.getByText("Step 35", { exact: true })).toBeVisible();
    expect(list.element().querySelectorAll("li")).toHaveLength(30);
    expect(list.element().querySelector("li")!.textContent).toContain("Step 6");
    await screen.getByRole("button", { name: "Show all 35 steps" }).click();
    await vi.waitFor(() => expect(list.element().querySelectorAll("li")).toHaveLength(35));
    await expect.element(list.getByText("Step 1", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Show all 35 steps" }))
      .not.toBeInTheDocument();
  });

  it("wraps long commands only on request at 390 px", async () => {
    const detail = `curl -s https://example.com/api/${"very-long-segment/".repeat(30)}end`;
    await using screen = await renderItems(
      [details({ steps: [step({ id: "l1", label: "Run command", detail })] })],
      390,
    );
    await screen.getByRole("button", { name: "2 files changed" }).click();
    const line = screen.container.querySelector<HTMLElement>("[data-step-detail]")!;
    await vi.waitFor(() => expect(line.isConnected).toBe(true));
    expect(line.textContent).toBe(detail);
    expect(line.closest("details")?.open).toBe(false);
    expect(screen.container.innerText).not.toContain(detail);
    await screen.getByText("Technical details").click();
    expect(line.getBoundingClientRect().height).toBeGreaterThan(24);
    expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it("keeps the detail and status mark inside the row when the label is long at 390 px", async () => {
    const label = `Edited ${"apps/web/src/bots/chat/".repeat(8)}BotWorkDetails.tsx`;
    await using screen = await renderItems(
      [
        details({
          steps: [step({ id: "ll1", label, detail: "apply_patch --all", status: "failed" })],
          filesChanged: [],
          failed: true,
        }),
      ],
      390,
    );
    await screen.getByRole("button", { name: "Something went wrong" }).click();
    const list = screen.getByRole("list", { name: "Steps" });
    await expect.element(list).toBeVisible();
    const row = list.element().querySelector("li")!;
    const labelEl = row.querySelector<HTMLElement>("[data-step-label]")!;
    const detailEl = screen.container.querySelector<HTMLElement>("[data-step-detail]")!;
    const mark = list.getByLabelText("Failed").element();
    const panel = list.element().getBoundingClientRect();
    expect(labelEl.textContent).not.toContain("apps/web/");
    await screen.getByText("Technical details").click();
    expect(detailEl.textContent).toContain(label);
    expect(detailEl.getBoundingClientRect().width).toBeGreaterThan(40);
    expect(detailEl.getBoundingClientRect().right).toBeLessThanOrEqual(panel.right);
    expect(mark.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(mark.getBoundingClientRect().right).toBeLessThanOrEqual(panel.right);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it("lets keyboard users open and close technical details", async () => {
    const detail = `vp test run ${"apps/web/src/bots/chat/".repeat(10)}BotWorkDetails.browser.test.tsx`;
    await using screen = await renderItems(
      [details({ steps: [step({ id: "kb1", label: "Run command", detail })], filesChanged: [] })],
      390,
    );
    const toggle = screen.getByRole("button", { name: "Run command" });
    await toggle.click();
    await expect.element(screen.getByRole("list", { name: "Steps" })).toBeVisible();
    const line = screen.container.querySelector<HTMLElement>("[data-step-detail]")!;
    const disclosure = screen.getByText("Technical details");
    await userEvent.tab();
    await expect.element(disclosure).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.elementLocator(line)).toBeVisible();
    expect(line.textContent).toBe(detail);
    await userEvent.keyboard("{Enter}");
    await expect.element(page.elementLocator(line)).not.toBeVisible();
  });

  it.each([
    ['powershell.exe -Command "Get-Content notes.md"', "Read files"],
    ["rg -n hello src", "Searched files"],
    ["npm run build", "Ran command"],
  ])(
    "summarizes shell calls across bots without exposing arguments (%s)",
    async (command, name) => {
      const work = {
        id: "shell",
        createdAt: AT,
        tone: "tool",
        label: command,
        command,
        itemType: "command_execution",
      } as const;
      await using screen = await renderItems([
        details({
          steps: [step({ id: "shell", work, label: command, detail: command })],
          filesChanged: [],
        }),
      ]);
      await screen.getByRole("button", { name }).click();
      expect(screen.container.innerText).not.toContain(command);
      await screen.getByText("Technical details").click();
      expect(screen.container.innerText).toContain(command);
    },
  );

  it("summarizes the draft check and keeps the shell command two clicks away", async () => {
    const command = 'powershell.exe -Command "Get-Content runs/layton/example/draft_v5.txt"';
    const work = {
      id: "read",
      createdAt: AT,
      tone: "tool",
      label: "Ran command",
      command,
      itemType: "command_execution",
    } as const;
    await using screen = await renderItems(
      [
        details({
          steps: [step({ id: "read", work, detail: command, progress: "I’ll check the draft." })],
          filesChanged: [],
        }),
      ],
      390,
    );
    const toggle = screen.getByRole("button", { name: "Checked revision 5" });
    await expect.element(toggle).toBeVisible();
    expect(screen.container.textContent).not.toContain("Show details");
    await toggle.click();
    await expect.element(screen.getByText("Technical details")).toBeVisible();
    expect(screen.container.innerText).not.toContain("powershell");
    await expect.element(screen.getByText("Read files")).toBeVisible();
    await screenshotBothThemes(screen.container.firstElementChild!, "revision-check");
    await screen.getByText("Technical details").click();
    expect(screen.container.innerText).toContain(command);
    expect(screen.container.innerText).toContain("I’ll check the draft.");
    await toggle.click();
    await expect.element(screen.getByRole("list", { name: "Steps" })).not.toBeInTheDocument();
  });

  it("lists changed files without a review link", async () => {
    await using screen = await renderItems([details()]);
    await screen.getByRole("button", { name: "2 files changed" }).click();
    const files = screen.getByRole("list", { name: "Files changed" });
    await expect.element(files.getByText("label.ts")).toBeVisible();
    await expect.element(files.getByText("src/inbox/rules")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Review changes/ }))
      .not.toBeInTheDocument();
  });

  it("has no Review changes in Code when no files changed", async () => {
    await using screen = await renderItems([details({ filesChanged: [] })]);
    await screen.getByRole("button", { name: "Edited files" }).click();
    await expect.element(screen.getByRole("list", { name: "Steps" })).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Review changes in Code" }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("Files changed")).not.toBeInTheDocument();
  });

  it.each([1280, 390])(
    "screenshots the collapsed states and an expanded item at %i px",
    async (width) => {
      const long = step({
        id: "x9",
        label: "Run command",
        detail: `vp test run apps/web/src/bots/chat/${"nested/".repeat(12)}BotWorkDetails.browser.test.tsx`,
      });
      const expanded = details({
        id: "details:expanded",
        steps: [...EVERY_KIND.steps.slice(0, 9), long],
      });
      await using screen = await renderItems([details(), RUNNING, FAILED, expanded], width);
      await screen.getByRole("button", { name: "2 files changed" }).last().click();
      await expect.element(screen.getByRole("list", { name: "Files changed" })).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      await screenshotBothThemes(screen.container.firstElementChild!, `work-details-${width}`);
    },
  );
});
