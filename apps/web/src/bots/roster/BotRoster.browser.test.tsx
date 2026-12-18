import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { sortBots, type Bot } from "../botRoster";
import type { BotChatPreview } from "../preview/botChatPreview";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotRoster } from "./BotRoster";
import type { RosterRowModel } from "./rosterRowModel";

const mocks = vi.hoisted(() => ({
  previews: new Map<string, BotChatPreview | null>(),
  models: new Map<string, RosterRowModel>(),
}));

vi.mock(import("../preview/useBotChatPreviews"), () => ({
  useBotChatPreviews: () => mocks.previews,
  botPreviewStore: {
    want: () => {},
    subscribe: () => () => {},
    getSnapshot: () => mocks.previews,
  } as never,
}));

vi.mock(import("./rosterRowModel"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    rosterRowModel: (input) =>
      mocks.models.get(input.bot.manifest.handle) ?? actual.rosterRowModel(input),
  };
});

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.27";

/** Clears the mocked previews and models and the screen store when the test ends. */
function resetMocks(): Disposable {
  return {
    [Symbol.dispose]() {
      mocks.previews.clear();
      mocks.models.clear();
      useBotsScreenStore.setState(useBotsScreenStore.getInitialState(), true);
    },
  };
}

function setPreview(bot: Bot, preview: BotChatPreview) {
  mocks.previews.set(scopedThreadKey(bot.chatRef!), preview);
}

function model(overrides: Partial<RosterRowModel>): RosterRowModel {
  return {
    kind: "preview",
    text: null,
    fromUser: false,
    reason: null,
    needsYou: false,
    ...overrides,
  };
}

async function renderRoster({
  bots,
  query = "",
  isPending = false,
  hasFailedReads = false,
  selected = null,
  onSelect = () => {},
  width = 1280,
}: {
  bots: ReadonlyArray<Bot>;
  query?: string;
  isPending?: boolean;
  hasFailedReads?: boolean;
  selected?: ScopedProjectRef | null;
  onSelect?: (ref: ScopedProjectRef) => void;
  width?: number;
}) {
  await page.viewport(width, 720);
  return render(
    <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <BotRoster
          bots={bots}
          query={query}
          isPending={isPending}
          hasFailedReads={hasFailedReads}
          selected={selected}
          onSelect={onSelect}
        />
      </nav>
    </aside>,
  );
}

function rows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-bot-roster-row]")];
}

function rowNames(): string[] {
  return rows().map((row) => row.querySelector("[data-bot-roster-name]")!.textContent ?? "");
}

function rowFor(name: string): HTMLElement {
  const row = rows().find(
    (candidate) => candidate.querySelector("[data-bot-roster-name]")!.textContent === name,
  );
  if (row === undefined) throw new Error(`No row for ${name}`);
  return row;
}

function lineOf(name: string): HTMLElement {
  return rowFor(name).querySelector<HTMLElement>("[data-bot-roster-line]")!;
}

function dotOf(name: string): HTMLElement | null {
  return rowFor(name).querySelector<HTMLElement>("[data-bot-roster-dot]");
}

function overflowingElements(root: Element): string[] {
  return [root, ...root.querySelectorAll("*")]
    .filter((el) => el.scrollWidth > el.clientWidth)
    .filter((el) => {
      if (el.childElementCount > 0) return true;
      const { textOverflow, overflowX } = getComputedStyle(el);
      return !(textOverflow === "ellipsis" && (overflowX === "hidden" || overflowX === "clip"));
    })
    .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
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

describe("BotRoster", () => {
  it("keeps the order of the bots prop, latest activity first after sortBots", async () => {
    using _mocks = resetMocks();
    const older = makeBot({
      handle: "ledger",
      name: "Ledger",
      lastActivityAt: "2026-12-01T08:00:00Z",
    });
    const newest = makeBot({
      handle: "scout",
      name: "Scout",
      lastActivityAt: "2026-12-03T08:00:00Z",
    });
    const middle = makeBot({
      handle: "inbox",
      name: "Inbox",
      lastActivityAt: "2026-12-02T08:00:00Z",
    });
    const sorted = sortBots([older, newest, middle]);
    await using screen = await renderRoster({ bots: sorted });
    await expect.element(screen.getByRole("list")).toBeInTheDocument();
    expect(rowNames()).toEqual(["Scout", "Inbox", "Ledger"]);

    await screen.rerender(
      <BotRoster
        bots={[older, newest, middle]}
        query=""
        isPending={false}
        hasFailedReads={false}
        selected={null}
        onSelect={() => {}}
      />,
    );
    expect(rowNames()).toEqual(["Ledger", "Scout", "Inbox"]);
  });

  it("draws a 44 px avatar, a bold name and one unwrapped line at a 288 px column", async () => {
    using _mocks = resetMocks();
    const long = makeBot({
      handle: "longname",
      name: "A bot with a very long name that cannot fit in the roster column at all",
    });
    const chatty = makeBot({ handle: "chatty", name: "Chatty" });
    setPreview(chatty, {
      role: "assistant",
      text: "Here is a long preview line that keeps going well past the width of the column",
      at: null,
    });
    await using screen = await renderRoster({ bots: [long, chatty] });
    const column = screen.getByRole("complementary", { name: "Bots" }).element();
    expect(column.getBoundingClientRect().width).toBe(288);

    for (const row of rows()) {
      const avatar = row.firstElementChild!.getBoundingClientRect();
      expect(Math.abs(avatar.width - 44)).toBeLessThanOrEqual(1);
      expect(Math.abs(avatar.height - 44)).toBeLessThanOrEqual(1);
      const name = row.querySelector("[data-bot-roster-name]")!;
      expect(Number(getComputedStyle(name).fontWeight)).toBeGreaterThanOrEqual(600);
      const line = row.querySelector<HTMLElement>("[data-bot-roster-line]")!;
      const style = getComputedStyle(line);
      expect(style.whiteSpace).toBe("nowrap");
      expect(line.getBoundingClientRect().height).toBeLessThanOrEqual(
        Number.parseFloat(style.lineHeight) + 1,
      );
    }
    expect(lineOf("Chatty").scrollWidth).toBeGreaterThan(lineOf("Chatty").clientWidth);
    expect(overflowingElements(column)).toEqual([]);
  });

  it("shows each line kind, and the accent dot only on waiting rows", async () => {
    using _mocks = resetMocks();
    const bots = [
      makeBot({ handle: "waiting", name: "Waiting" }),
      makeBot({ handle: "approval", name: "Approval" }),
      makeBot({ handle: "question", name: "Question" }),
      makeBot({ handle: "mention", name: "Mention" }),
      makeBot({ handle: "working", name: "Working", chat: "working" }),
      makeBot({ handle: "mine", name: "Mine" }),
      makeBot({ handle: "theirs", name: "Theirs" }),
      makeBot({ handle: "role", name: "Role", title: "Keeps the books" }),
      makeBot({ handle: "nochat", name: "Nochat", chat: "none" }),
    ];
    const waiting = { kind: "waiting", needsYou: true } as const;
    mocks.models.set("waiting", model({ ...waiting, text: "pick one", reason: "question" }));
    mocks.models.set("approval", model({ ...waiting, reason: "approval" }));
    mocks.models.set("question", model({ ...waiting, reason: "question" }));
    mocks.models.set("mention", model({ ...waiting, reason: "mention" }));
    mocks.models.set("working", model({ kind: "working" }));
    mocks.models.set("mine", model({ kind: "preview", text: "ship it", fromUser: true }));
    mocks.models.set("theirs", model({ kind: "preview", text: "done" }));
    mocks.models.set("role", model({ kind: "role", text: "Keeps the books" }));
    mocks.models.set("nochat", model({ kind: "no-chat" }));
    await using _screen = await renderRoster({ bots });

    const accent = botAccent(bots[0]!.manifest);
    await expect.element(lineOf("Waiting")).toHaveTextContent("Your turn: pick one");
    const hasClasses = (el: Element, classes: string) =>
      classes.split(" ").every((name) => el.classList.contains(name));
    expect(hasClasses(lineOf("Waiting"), accent.text)).toBe(true);
    expect(hasClasses(dotOf("Waiting")!, accent.text)).toBe(true);
    const root = document.documentElement;
    for (const dark of [false, true]) {
      root.classList.toggle("dark", dark);
      expect(getComputedStyle(dotOf("Waiting")!).backgroundColor, `dark ${dark}`).toBe(
        getComputedStyle(lineOf("Waiting")).color,
      );
    }
    root.classList.remove("dark");
    expect(dotOf("Waiting")!.getAttribute("aria-hidden")).toBe("true");
    expect(rowFor("Waiting").getAttribute("aria-label")).toBe("Waiting, Your turn: pick one");
    expect(rowFor("Approval").getAttribute("aria-label")).toBe(
      "Approval, Your turn: approve a request",
    );

    expect(lineOf("Approval").textContent).toBe("Your turn: approve a request");
    expect(lineOf("Question").textContent).toBe("Your turn: answer a question");
    expect(lineOf("Mention").textContent).toBe("Your turn: read your mention");
    expect(lineOf("Working").textContent).toBe("Working…");
    expect(lineOf("Mine").textContent).toBe("You: ship it");
    expect(lineOf("Theirs").textContent).toBe("done");
    expect(lineOf("Role").textContent).toBe("Keeps the books");
    expect(lineOf("Nochat").textContent).toBe("No chat yet");
    expect(rowFor("Nochat").getAttribute("aria-label")).toBe("Nochat, No chat yet");

    for (const name of ["Working", "Mine", "Theirs", "Role", "Nochat"]) {
      expect(dotOf(name)).toBeNull();
      expect(lineOf(name).classList.contains("text-muted-foreground")).toBe(true);
    }
    for (const name of ["Approval", "Question", "Mention"]) {
      expect(dotOf(name)).not.toBeNull();
    }
  });

  it("filters by name, handle and role, and says when nothing matches", async () => {
    using _mocks = resetMocks();
    const bots = [
      makeBot({ handle: "scout", name: "Scout", title: "Finds posts" }),
      makeBot({ handle: "ledger", name: "Ledger", title: "Keeps the books" }),
      makeBot({ handle: "inbox", name: "Mailroom", title: "Sorts email" }),
    ];
    await using screen = await renderRoster({ bots, query: "scou" });
    expect(rowNames()).toEqual(["Scout"]);

    const rerender = (query: string) =>
      screen.rerender(
        <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            <BotRoster
              bots={bots}
              query={query}
              isPending={false}
              hasFailedReads={false}
              selected={null}
              onSelect={() => {}}
            />
          </nav>
        </aside>,
      );
    await rerender("INBOX");
    expect(rowNames()).toEqual(["Mailroom"]);
    await rerender("books");
    expect(rowNames()).toEqual(["Ledger"]);
    await rerender("zebra");
    expect(rowNames()).toEqual([]);
    await expect.element(screen.getByRole("status")).toHaveTextContent('No bots match "zebra"');

    const token = "x".repeat(120);
    await rerender(token);
    const column = screen.getByRole("complementary", { name: "Bots" }).element();
    await expect.element(screen.getByRole("status")).toHaveTextContent(`No bots match "${token}"`);
    expect(column.getBoundingClientRect().width).toBe(288);
    expect(overflowingElements(column)).toEqual([]);
  });

  it("shows skeletons while loading, no duplicate empty text, and the failed-reads line", async () => {
    using _mocks = resetMocks();
    await using screen = await renderRoster({ bots: [], isPending: true });
    const skeleton = document.querySelector("[data-bot-roster-skeleton]")!;
    expect(skeleton.querySelectorAll("li")).toHaveLength(3);
    const circle = skeleton.querySelector("[data-slot=skeleton]")!.getBoundingClientRect();
    expect(circle.width).toBe(44);
    expect(screen.getByText("No bots yet.").query()).toBeNull();

    await screen.rerender(
      <BotRoster
        bots={[]}
        query=""
        isPending={false}
        hasFailedReads
        selected={null}
        onSelect={() => {}}
      />,
    );
    expect(document.querySelector("[data-bot-roster-skeleton]")).toBeNull();
    expect(screen.getByText("No bots yet.").query()).toBeNull();
    expect(screen.getByText("Use + to create one.").query()).toBeNull();
    expect(screen.getByRole("status").query()).toBeNull();
    await expect
      .element(screen.getByText("Some projects could not be checked for bots."))
      .toBeVisible();
  });

  it("selects on click and moves focus with the keyboard", async () => {
    using _mocks = resetMocks();
    const bots = ["Scout", "Ledger", "Inbox"].map((name) =>
      makeBot({ handle: name.toLowerCase(), name }),
    );
    const onSelect = vi.fn();
    await using screen = await renderRoster({ bots, onSelect });
    expect(rows().map((row) => row.tabIndex)).toEqual([0, -1, -1]);

    await userEvent.click(rowFor("Ledger"));
    expect(onSelect).toHaveBeenLastCalledWith(bots[1]!.ref);

    await screen.rerender(
      <BotRoster
        bots={bots}
        query=""
        isPending={false}
        hasFailedReads={false}
        selected={bots[1]!.ref}
        onSelect={onSelect}
      />,
    );
    expect(rowFor("Ledger").getAttribute("aria-current")).toBe("page");
    expect(rowFor("Scout").hasAttribute("aria-current")).toBe(false);
    expect(rows().map((row) => row.tabIndex)).toEqual([-1, 0, -1]);

    rowFor("Scout").focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(rowFor("Ledger")).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect.element(rowFor("Inbox")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(rowFor("Ledger")).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect.element(rowFor("Scout")).toHaveFocus();
    onSelect.mockClear();
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(bots[0]!.ref);
  });

  it("opens the row menu from a right-click and from More actions", async () => {
    using _mocks = resetMocks();
    const scout = makeBot({ handle: "scout", name: "Scout" });
    const lonely = makeBot({ handle: "lonely", name: "Lonely", chat: "none" });
    const onSelect = vi.fn();
    await using screen = await renderRoster({
      bots: [scout, lonely],
      selected: lonely.ref,
      onSelect,
    });

    const row = rowFor("Scout");
    const box = row.getBoundingClientRect();
    row.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + 40,
        clientY: box.top + 20,
      }),
    );
    await page.getByRole("menuitem", { name: "Edit" }).click();
    expect(onSelect).toHaveBeenCalledWith(scout.ref);
    expect(useBotsScreenStore.getState()).toMatchObject({
      editingBot: scout.ref,
      detailsOpen: true,
    });
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();

    const more = screen.getByRole("button", { name: "More actions for Scout" }).element();
    for (const target of [more, more.parentElement!]) {
      const targetBox = target.getBoundingClientRect();
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: targetBox.left + targetBox.width / 2,
        clientY: targetBox.top + 2,
      });
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      await expect.element(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
      await page.getByRole("menuitem", { name: "Edit" }).hover();
      await userEvent.keyboard("{Escape}");
      await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    }

    await screen.getByRole("button", { name: "More actions for Scout" }).click();
    await page.getByRole("menuitem", { name: "Open memory" }).click();
    expect(useBotsScreenStore.getState().memoryBot).toEqual(scout.ref);

    for (const name of ["Scout", "Lonely"]) {
      await screen.getByRole("button", { name: `More actions for ${name}` }).click();
      await expect.element(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
      expect(page.getByRole("menuitem").elements()).toHaveLength(2);
      await expect
        .element(page.getByRole("menuitem", { name: "Open chat in Code" }))
        .not.toBeInTheDocument();
      await page.getByRole("menuitem", { name: "Edit" }).hover();
      await userEvent.keyboard("{Escape}");
      await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    }
  });

  it("shows the role without the handle in the row tooltip", async () => {
    using _mocks = resetMocks();
    const scout = makeBot({ handle: "scout", name: "Scout", title: "Finds posts" });
    await using _screen = await renderRoster({ bots: [scout] });

    await userEvent.hover(rowFor("Scout"));

    await vi.waitFor(() => {
      const popup = document.querySelector("[data-slot='tooltip-popup']");
      expect(popup?.textContent).toBe("Finds posts");
    });
  });

  it("screenshots a roster of six bots at 1280 and 390 px", async () => {
    using _mocks = resetMocks();
    const waiting = makeBot({
      handle: "atlas",
      name: "Atlas",
      lastActivityAt: "2026-12-04T10:00:00Z",
      shell: { hasPendingUserInput: true },
    });
    const working = makeBot({
      handle: "quill",
      name: "Quill",
      chat: "working",
      lastActivityAt: "2026-12-04T09:00:00Z",
    });
    const selected = makeBot({
      handle: "ledger",
      name: "Ledger",
      lastActivityAt: "2026-12-04T08:00:00Z",
    });
    const chatty = makeBot({
      handle: "scout",
      name: "Scout",
      lastActivityAt: "2026-12-04T07:00:00Z",
    });
    const long = makeBot({
      handle: "juniper",
      name: "Juniper the extremely thorough weekly planning assistant",
      lastActivityAt: "2026-12-04T06:00:00Z",
    });
    const lonely = makeBot({
      handle: "inbox",
      name: "Inbox",
      title: "Sorts your email",
      chat: "none",
    });
    setPreview(waiting, {
      role: "assistant",
      text: "Should I move the 4:30 review to tomorrow morning?",
      at: null,
    });
    setPreview(selected, {
      role: "assistant",
      text: "October is closed. Two receipts were missing.",
      at: null,
    });
    setPreview(chatty, { role: "user", text: "Find three posts about local models", at: null });
    setPreview(long, { role: "assistant", text: "Here is the plan for the week ahead.", at: null });
    const bots = sortBots([lonely, long, chatty, selected, working, waiting]);

    for (const width of [1280, 390]) {
      await using screen = await renderRoster({ bots, selected: selected.ref, width });
      const column = screen.getByRole("complementary", { name: "Bots" }).element();
      await expect.element(screen.getByRole("list")).toBeInTheDocument();
      expect(rowNames()[0]).toBe("Atlas");
      expect(lineOf("Atlas").textContent).toContain("Your turn:");
      expect(overflowingElements(column)).toEqual([]);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      await screenshotBothThemes(column, `roster-${width}`);
    }
  });
});
