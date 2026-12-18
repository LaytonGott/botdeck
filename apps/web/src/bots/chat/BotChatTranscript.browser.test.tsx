import type { ScopedThreadRef } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { observeResize } from "~/lib/observeResize";
import { fakeTimers, render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotChatTranscript } from "./BotChatTranscript";
import type {
  BotChatDayItem,
  BotChatDetailsItem,
  BotChatItem,
  BotChatMessageItem,
} from "./botChatItems";
import type { BotChatItemsState } from "./useBotChatItems";

const chat = vi.hoisted(() => ({
  state: null as unknown as BotChatItemsState,
}));
vi.mock(import("./useBotChatItems"), () => ({ useBotChatItems: () => chat.state }));
vi.mock(import("./BotMessageBubble"), async () => {
  const { BOTS_THEME, botAccent } = await import("../screen/botsTheme");
  const { cn } = await import("~/lib/utils");
  return {
    BotMessageBubble: ({
      item,
      bot,
    }: {
      item: Pick<BotChatMessageItem, "role" | "text"> & { id?: string };
      bot: Bot;
    }) => {
      const accent = botAccent(bot.manifest);
      return (
        <div
          data-testid="bubble"
          data-id={item.id}
          className={cn(
            BOTS_THEME.bubble,
            item.role === "user" ? [BOTS_THEME.bubbleUser, accent.bubble] : BOTS_THEME.bubbleBot,
          )}
        >
          {item.text}
        </div>
      );
    },
  };
});
vi.mock(import("./BotWorkDetails"), () => ({
  BotWorkDetails: ({ item }: { item: BotChatDetailsItem }) => (
    <div
      data-testid="details"
      data-id={item.id}
      className="self-start rounded-full border px-3 py-1 text-xs text-muted-foreground"
    >
      Show work
    </div>
  ),
}));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.4";
const NOW = new Date(2026, 11, 4, 9, 30);
const BOT = makeBot({ name: "Scout", title: "Finds AI posts worth writing about" });
const CHAT_REF = BOT.chatRef as ScopedThreadRef;

function setup(state: Partial<BotChatItemsState> = {}) {
  const loadEarlier = vi.fn();
  chat.state = {
    items: [],
    status: "ready",
    working: false,
    hasEarlier: false,
    loadEarlier,
    ...state,
  };
  return { loadEarlier };
}

function setItems(items: ReadonlyArray<BotChatItem>, state: Partial<BotChatItemsState> = {}) {
  chat.state = { ...chat.state, items, ...state };
}

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * 3_600_000).toISOString();
}

function day(at: string): BotChatDayItem {
  return { kind: "day", id: `day:${at}`, at };
}

function message(
  id: string,
  role: "user" | "bot",
  text: string,
  at = hoursAgo(1),
): BotChatMessageItem {
  return {
    kind: "message",
    id,
    role,
    source: role === "bot" ? "bot" : "you",
    text,
    at,
    streaming: false,
    attachments: [],
  };
}

function details(id: string, running = false, at = hoursAgo(1)): BotChatDetailsItem {
  return {
    kind: "details",
    id,
    at,
    steps: [
      {
        id: `${id}:1`,
        kind: "work",
        label: "Read files",
        detail: null,
        tone: "tool",
        status: running ? "running" : "done",
        changedFiles: [],
      },
    ],
    filesChanged: [],
    running,
    failed: false,
  };
}

const LINES = [
  "Morning. Three posts look worth writing about today.",
  "Which one has the strongest source?",
  "The second one. It links the original paper and the benchmark table, so every number can be checked.",
  "Draft it, keep it under 200 words.",
  "Done. I kept the claim narrow and quoted the table directly.",
  "averyveryveryverylongwordwithoutanybreaksthatmustwrapinsidethebubbleinsteadofscrollingthepage",
];

/** `count` alternating messages, with a details row now and then. */
function conversation(count: number, prefix = "m"): BotChatItem[] {
  return Array.from({ length: count }, (_, index) => {
    const id = `${prefix}${index}`;
    if (index % 7 === 3) return details(id);
    return message(id, index % 3 === 0 ? "user" : "bot", LINES[index % LINES.length]!);
  });
}

function filledChat(): BotChatItem[] {
  return [
    day(hoursAgo(30)),
    message("y1", "user", "Can you look for AI posts worth writing about this week?", hoursAgo(30)),
    message("y2", "bot", "On it. I will check the usual feeds tonight.", hoursAgo(30)),
    day(hoursAgo(2)),
    details("t1", false, hoursAgo(2)),
    message("t2", "bot", LINES[0]!, hoursAgo(2)),
    message("t3", "bot", LINES[2]!, hoursAgo(2)),
    message("t4", "user", LINES[3]!, hoursAgo(1)),
    message("t5", "bot", LINES[4]!, hoursAgo(1)),
  ];
}

function transcript(footer?: React.ReactNode, bot: Bot = BOT) {
  return <BotChatTranscript bot={bot} chatRef={CHAT_REF} footer={footer} />;
}

/** A day separator shaped like `toBotChatItems` makes it: the id names the day, `at` its first item. */
function sameDaySeparator(at: string): BotChatDayItem {
  return { kind: "day", id: "day:2026-12-04", at };
}

/** A chat-sized frame so the transcript scrolls inside it, as in the chat surface. */
function frame(): HTMLElement {
  const element = document.createElement("div");
  element.className = BOTS_THEME.chatSurface;
  element.style.height = "100vh";
  return element;
}

async function renderTranscript(width = 1280, footer?: React.ReactNode, bot: Bot = BOT) {
  await page.viewport(width, 720);
  return render(transcript(footer, bot), { container: frame() });
}

function scroller(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>(".overflow-y-auto")!;
}

function atBottom(element: HTMLElement): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= 1;
}

/** Counts resizes, so a test can wait until the transcript has seen new content or a new height. */
function resizeCounter(element: Element) {
  const counter = { count: 0 };
  const stop = observeResize(element, () => {
    counter.count += 1;
  });
  return Object.assign(counter, { [Symbol.dispose]: stop });
}

/** The alpha (0-255) `color` paints with over a transparent canvas. */
function pixel(color: string): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return context.getImageData(0, 0, 1, 1).data;
}

function opacity(color: string): number {
  return pixel(color)[3] ?? 0;
}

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

describe("BotChatTranscript", () => {
  it("lays items out in order with Today and Yesterday separators and the footer last", async () => {
    using _timers = fakeTimers({ now: NOW });
    setup({ items: filledChat() });
    await using screen = await renderTranscript(
      1280,
      <div data-testid="footer">Pending question</div>,
    );

    await expect.element(screen.getByText("Yesterday")).toBeVisible();
    await expect.element(screen.getByText("Today")).toBeVisible();
    const order = [
      ...screen.container.querySelectorAll<HTMLElement>("li > *, [data-testid=footer]"),
    ].map((element) => element.dataset.id ?? element.dataset.testid ?? element.textContent);
    expect(order).toEqual([
      "Yesterday",
      "y1",
      "y2",
      "Today",
      "t1",
      "t2",
      "t3",
      "t4",
      "t5",
      "footer",
    ]);
    await screenshotBothThemes("filled-1280");
    await page.viewport(390, 720);
    await screenshotBothThemes("filled-390");
  });

  it("leaves a gap below the top bar before the first message", async () => {
    setup({ items: [message("first", "bot", "Good morning.")] });
    await using screen = await renderTranscript();
    const scroll = scroller(screen.container);
    const barHeight = parseFloat(
      getComputedStyle(scroll).getPropertyValue("--workspace-topbar-height"),
    );
    expect(
      screen.getByTestId("bubble").element().getBoundingClientRect().top -
        scroll.getBoundingClientRect().top,
    ).toBeGreaterThan(barHeight);
  });

  it("names older days with a short date", async () => {
    using _timers = fakeTimers({ now: NOW });
    const old = new Date(2026, 10, 20, 12).toISOString();
    setup({ items: [day(old), message("o1", "bot", "Hello", old)] });
    await using screen = await renderTranscript();
    await expect.element(screen.getByText("Fri, Nov 20")).toBeVisible();
  });

  it("shows skeletons while loading, the alert on error, and a greeting when empty", async () => {
    setup({ status: "loading" });
    await using screen = await renderTranscript();
    await expect.element(screen.getByRole("status", { name: "Loading messages" })).toBeVisible();
    expect(screen.container.querySelectorAll("[data-slot=skeleton]")).toHaveLength(4);
    const probe = document.createElement("div");
    probe.className = BOTS_THEME.bubble;
    screen.container.append(probe);
    const bubbleRadius = getComputedStyle(probe).borderTopLeftRadius;
    probe.remove();
    expect(bubbleRadius).toBe("16px");
    const column = screen.getByRole("status", { name: "Loading messages" }).element();
    const columnBox = column.getBoundingClientRect();
    const placeholders = [...column.querySelectorAll<HTMLElement>("[data-loading-bubble]")];
    expect(placeholders).toHaveLength(4);
    for (const [index, placeholder] of placeholders.entries()) {
      const style = getComputedStyle(placeholder);
      expect(style.borderTopLeftRadius).toBe(bubbleRadius);
      expect(style.overflow).toBe("hidden");
      const box = placeholder.getBoundingClientRect();
      const skeletonBox = placeholder.firstElementChild!.getBoundingClientRect();
      expect(skeletonBox.width).toBe(box.width);
      expect(skeletonBox.height).toBe(box.height);
      if (index % 2 === 0) expect(Math.abs(box.left - columnBox.left)).toBeLessThan(1);
      else expect(Math.abs(box.right - columnBox.right)).toBeLessThan(1);
    }
    await screenshotBothThemes("loading-1280");
    await page.viewport(390, 720);
    await screenshotBothThemes("loading-390");

    setup();
    await page.viewport(1280, 720);
    await screen.rerender(transcript());
    await expect.element(screen.getByText("Say hi to Scout")).toBeVisible();
    await expect.element(screen.getByText("Finds AI posts worth writing about")).toBeVisible();
    await screenshotBothThemes("empty-1280");
    await page.viewport(390, 720);
    await screenshotBothThemes("empty-390");

    setup({ working: true });
    await screen.rerender(transcript());
    await expect.element(screen.getByText("Say hi to Scout")).toBeVisible();
    await expect.element(screen.getByText("Scout is working…")).toBeVisible();

    const { loadEarlier } = setup({ hasEarlier: true });
    await screen.rerender(transcript());
    await expect.element(screen.getByText("Say hi to Scout")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Load earlier messages" }));
    expect(loadEarlier).toHaveBeenCalledTimes(1);
  });

  it("wraps a long unbroken role in the narrow empty state", async () => {
    const role = "github_com_someorg_averyveryverylongrepositoryidentifierwithoutanybreaksatall";
    const bot = makeBot({ name: "Scout", title: role });
    setup();
    await using screen = await renderTranscript(390, undefined, bot);
    const list = scroller(screen.container);
    const paragraph = screen.getByText(role);
    await expect.element(paragraph).toBeVisible();
    expect(paragraph.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      list.getBoundingClientRect().right,
    );
    expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
  });

  it("shows only the alert when the chat fails, without the footer or the jump button", async () => {
    const footer = () => <div data-testid="footer">Pending question</div>;
    setup({ items: conversation(40) });
    await using screen = await renderTranscript(1280, footer());
    const list = scroller(screen.container);
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));
    list.scrollTop = 0;
    await expect.element(screen.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    await expect.element(screen.getByTestId("footer")).toBeVisible();

    setup({ items: conversation(40), status: "error" });
    await screen.rerender(transcript(footer()));
    await expect.element(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("alert").element().textContent).toContain("could not be loaded");
    await expect.element(screen.getByTestId("footer")).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Jump to latest" }))
      .not.toBeInTheDocument();
    expect(screen.container.querySelectorAll("[data-slot=skeleton], li")).toHaveLength(0);
  });

  it("shows the working row unless a running details item already shows the work", async () => {
    setup({ items: [message("u1", "user", "Go")], working: true });
    await using screen = await renderTranscript();
    await expect.element(screen.getByText("Scout is working…")).toBeVisible();

    setItems([message("u1", "user", "Go"), details("d1", true)]);
    await screen.rerender(transcript());
    await expect.element(screen.getByText("Scout is working…")).not.toBeInTheDocument();
  });

  it("opens at the bottom, follows new content there, and leaves a reader who scrolled up alone", async () => {
    setup({ items: conversation(40) });
    await using screen = await renderTranscript();
    const list = scroller(screen.container);
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));
    expect(list.scrollTop).toBeGreaterThan(0);

    setItems(conversation(41));
    await screen.rerender(transcript());
    await expect.element(screen.getByTestId("bubble").last()).toHaveAttribute("data-id", "m40");
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));

    // Leaves a scroll event pending, so it lands after the shrink and before the resize is seen.
    list.scrollTop -= 1;
    list.scrollTop += 1;
    screen.container.style.height = "400px";
    await vi.waitFor(() => expect(list.clientHeight).toBeLessThan(500));
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));

    list.scrollTop = 100;
    const jump = screen.getByRole("button", { name: "Jump to latest" });
    await expect.element(jump).toBeVisible();

    using heights = resizeCounter(list);
    await vi.waitFor(() => expect(heights.count).toBe(1));
    screen.container.style.height = "300px";
    await vi.waitFor(() => expect(heights.count).toBe(2));
    expect(list.scrollTop).toBe(100);
    await expect.element(jump).toBeVisible();

    using resizes = resizeCounter(list.firstElementChild!);
    await vi.waitFor(() => expect(resizes.count).toBe(1));
    setItems(conversation(43));
    await screen.rerender(transcript());
    await vi.waitFor(() => expect(resizes.count).toBe(2));
    expect(list.scrollTop).toBe(100);

    await userEvent.click(jump);
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));
    await expect.element(jump).not.toBeInTheDocument();
  });

  it("loads an earlier page of the same day once, keeps the first visible message where it was, then lets the reader scroll", async () => {
    const page1 = conversation(30);
    const { loadEarlier } = setup({
      items: [sameDaySeparator(hoursAgo(1)), ...page1],
      hasEarlier: true,
    });
    await using screen = await renderTranscript();
    const list = scroller(screen.container);
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));
    list.scrollTop = 0;
    await expect.element(screen.getByRole("button", { name: "Jump to latest" })).toBeVisible();

    const first = screen.container.querySelector<HTMLElement>("[data-item-id=m0]")!;
    const before = first.getBoundingClientRect().top;
    await userEvent.click(screen.getByRole("button", { name: "Load earlier messages" }));
    expect(loadEarlier).toHaveBeenCalledTimes(1);

    const page0 = conversation(12, "e");
    setItems([sameDaySeparator(hoursAgo(2)), ...page0, ...page1]);
    await screen.rerender(transcript());
    await expect.element(screen.getByTestId("bubble").first()).toHaveAttribute("data-id", "e0");
    await vi.waitFor(() =>
      expect(Math.abs(first.getBoundingClientRect().top - before)).toBeLessThanOrEqual(4),
    );
    expect(list.scrollTop).toBeGreaterThan(0);

    list.scrollTop = 50;
    await vi.waitFor(() => expect(list.scrollTop).toBe(50));
    using resizes = resizeCounter(list.firstElementChild!);
    await vi.waitFor(() => expect(resizes.count).toBe(1));
    setItems([sameDaySeparator(hoursAgo(2)), ...page0, ...page1, message("new", "bot", "More")]);
    await screen.rerender(transcript());
    await vi.waitFor(() => expect(resizes.count).toBe(2));
    expect(list.scrollTop).toBe(50);
  });

  it("never scrolls the page sideways at 390 px with 50 mixed items", async () => {
    setup({ items: conversation(50), working: true });
    await using screen = await renderTranscript(390);
    const list = scroller(screen.container);
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
    for (const bubble of screen.container.querySelectorAll("[data-testid=bubble]")) {
      expect(bubble.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    }
    list.scrollTop = 0;
    await expect.element(screen.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    await screenshotBothThemes("long-390");
  });

  it("puts the jump button on a solid backing so bubble text never shows through", async () => {
    setup({ items: conversation(40) });
    await using screen = await renderTranscript(390);
    const list = scroller(screen.container);
    await vi.waitFor(() => expect(atBottom(list)).toBe(true));
    list.scrollTop = list.scrollHeight - list.clientHeight - 200;
    const jump = screen.getByRole("button", { name: "Jump to latest" });
    await expect.element(jump).toBeVisible();

    const button = jump.element().getBoundingClientRect();
    const backing = jump.element().closest<HTMLElement>("[data-jump-backing]")!;
    const backingBox = backing.getBoundingClientRect();
    expect(backingBox.left).toBeLessThanOrEqual(button.left);
    expect(backingBox.right).toBeGreaterThanOrEqual(button.right);
    expect(backingBox.top).toBeLessThanOrEqual(button.top);
    expect(backingBox.bottom).toBeGreaterThanOrEqual(button.bottom);
    const behind = [...screen.container.querySelectorAll("[data-testid=bubble]")].some(
      (element) => {
        const box = element.getBoundingClientRect();
        return box.top < button.bottom && box.bottom > button.top;
      },
    );
    expect(behind).toBe(true);

    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const dark of [false, true]) {
        root.classList.toggle("dark", dark);
        expect(opacity(getComputedStyle(backing).backgroundColor)).toBe(255);
      }
      // Dark: lifted above the zinc-800 chat (rgb 39), not a near-black spot on it.
      const [red = 0] = pixel(getComputedStyle(backing).backgroundColor);
      expect(red).toBeGreaterThan(39);
    } finally {
      root.classList.toggle("dark", wasDark);
    }
    await screenshotBothThemes("jump-390");
  });
});
