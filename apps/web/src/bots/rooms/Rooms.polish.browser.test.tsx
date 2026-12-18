import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { fakeTimers, render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BotRosterRow } from "../roster/BotRosterRow";
import { BOTS_THEME } from "../screen/botsTheme";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { makeBot } from "../testing/fixtures";
import type { Room, RoomRunNotice, StoredRoom } from "./roomTypes";
import type { RoomRunnerState } from "./useRoomRunner";
import type { RoomsApi } from "./useRooms";
import { RoomView } from "./RoomView";
import { RoomsSection } from "./RoomsSection";

const state = vi.hoisted(() => ({
  bots: [] as ReadonlyArray<Bot>,
  rooms: [] as ReadonlyArray<StoredRoom>,
  runningKeys: new Set<string>(),
  running: false,
  speaking: null as string | null,
  notices: [] as ReadonlyArray<RoomRunNotice>,
}));

vi.mock(import("./useRooms"), async (original) => ({
  ...(await original()),
  useRooms: () =>
    ({
      rooms: state.rooms,
      isPending: false,
      createRoom: vi.fn(),
      deleteRoom: vi.fn(),
      updateRoom: vi.fn(),
      refresh: vi.fn(),
    }) satisfies RoomsApi,
}));
vi.mock(import("./useRoomRunner"), async (original) => ({
  ...(await original()),
  useRunningRoomKeys: () => state.runningKeys,
  useRoomRunner: () =>
    ({
      running: state.running,
      speaking: state.speaking,
      lastError: null,
      notices: state.notices,
      send: vi.fn(),
      stop: vi.fn(),
    }) satisfies RoomRunnerState,
}));
vi.mock(import("../useBots"), async (original) => ({
  ...(await original()),
  useBots: () => ({ bots: state.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock(import("../screen/useSelectedBot"), async (original) => ({
  ...(await original()),
  useOpenBot: () => vi.fn(),
  useOpenRoom: () => vi.fn(),
}));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.23";
const CREW_SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.26";
const COLLAPSED_KEY = "botdeck:rooms-section-collapsed";
const NOW = new Date("2026-12-01T12:00:00Z");
const SCOUT = makeBot({ handle: "scout", name: "Scout" });
const EDITOR = makeBot({ handle: "editor", name: "Editor" });
const QUILL = makeBot({ handle: "quill", name: "Quill" });
const INBOX = makeBot({ handle: "inbox", name: "Inbox" });
const ATLAS = makeBot({ handle: "atlas", name: "Atlas" });
const HOST = {
  environmentId: EnvironmentId.make("env-1"),
  projectId: ProjectId.make("project-scout"),
};

function storedRoom(id: string, overrides: Partial<Room> = {}): StoredRoom {
  return {
    key: `env-1~project-scout~${id}`,
    host: HOST,
    hostCwd: "/home/u/Bots/scout",
    room: {
      id,
      name: "Launch plan",
      members: [
        { handle: "scout", name: "Scout" },
        { handle: "editor", name: "Editor" },
        { handle: "ledger", name: "Ledger" },
      ],
      messages: [],
      needsYou: false,
      createdAt: "2026-12-01T00:00:00.000Z",
      memberThreads: {},
      lastSeen: {},
      ...overrides,
    },
  };
}

const at = (time: string) => `2026-12-01T${time}:00.000Z`;

const LAUNCH = storedRoom("room-launch", {
  needsYou: true,
  members: [
    { handle: "scout", name: "Scout" },
    { handle: "editor", name: "Editor" },
    { handle: "quill", name: "Quill" },
    { handle: "inbox", name: "Inbox" },
    { handle: "ledger", name: "Ledger" },
  ],
  messages: [
    {
      id: "m1",
      author: "user",
      text: "## Launch plan\nPlan the post for Friday, tagged `launch-v2`.\n\n```text\nship: friday\n```",
      at: at("11:30"),
    },
    { id: "m2", author: "scout", text: "Three angles worth testing.", at: at("11:31") },
    {
      id: "m3",
      author: "scout",
      text: "The pricing one is strongest: https://example.com/research/launch-pricing-angle-notes-for-friday-v2",
      at: at("11:32"),
    },
    { id: "m4", author: "ledger", text: "Budget allows two paid boosts.", at: at("11:33") },
    {
      id: "m5",
      author: "editor",
      text: "Draft is in the doc.\n@user pick the headline: A or B?",
      at: at("11:40"),
    },
    {
      id: "m6",
      author: "user",
      text: "A, and keep it under 60 characters. Brief: https://example.com/brief",
      at: at("11:45"),
    },
    { id: "m7", author: "scout", text: "I can add sources if needed.", at: at("11:50") },
  ],
});
const BUDGET = storedRoom("room-budget", {
  name: "Budget review",
  members: [
    { handle: "editor", name: "Editor" },
    { handle: "inbox", name: "Inbox" },
  ],
  messages: [{ id: "b1", author: "user", text: "Compare the two quotes", at: at("09:00") }],
});

/** Six members; Ledger's bot was deleted, so it shows as a member who left. */
const CREW = storedRoom("room-crew", {
  name: "Launch crew",
  members: [
    { handle: "scout", name: "Scout" },
    { handle: "ledger", name: "Ledger" },
    { handle: "editor", name: "Editor" },
    { handle: "quill", name: "Quill" },
    { handle: "inbox", name: "Inbox" },
    { handle: "atlas", name: "Atlas" },
  ],
  messages: [
    { id: "c1", author: "ledger", text: "Budget sheet is in the doc.", at: at("10:00") },
    { id: "c2", author: "scout", text: "Sources are attached.", at: at("10:02") },
    { id: "c3", author: "user", text: "Thanks, everyone.", at: at("10:05") },
  ],
});

const NOTICES: ReadonlyArray<RoomRunNotice> = [
  {
    kind: "failed",
    handle: "quill",
    message: "Provider is offline",
    timedOut: false,
    afterMessageId: "m4",
  },
  {
    kind: "waiting",
    handle: "scout",
    reason: "approval",
    thread: { environmentId: HOST.environmentId, threadId: ThreadId.make("thread-scout-room") },
    afterMessageId: "m7",
  },
];

/** Fixture rooms with a live-looking run, no real run: `using _state = freshState()`. */
function freshState(): Disposable {
  localStorage.removeItem(COLLAPSED_KEY);
  state.bots = [SCOUT, EDITOR, QUILL, INBOX];
  state.rooms = [LAUNCH, BUDGET];
  state.runningKeys = new Set([LAUNCH.key]);
  state.running = true;
  state.speaking = "editor";
  state.notices = NOTICES;
  return { [Symbol.dispose]: () => localStorage.removeItem(COLLAPSED_KEY) };
}

async function withTheme(theme: "light" | "dark", run: () => Promise<void>) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    root.classList.toggle("dark", theme === "dark");
    await settleThemeForScreenshot();
    await run();
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

async function screenshotBothThemes(element: Element, name: string, directory = SCREENSHOTS) {
  for (const theme of ["light", "dark"] as const) {
    await withTheme(theme, async () => {
      await page.screenshot({ path: `${directory}/${name}-${theme}.png`, element });
    });
  }
}

type Rgba = readonly [number, number, number, number];

const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;

/** Any CSS color (oklch, color-mix output, rgba) as sRGB bytes, through the canvas. */
function toRgba(color: string): Rgba {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "#000";
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const alpha = top[3] + bottom[3] * (1 - top[3]);
  if (alpha === 0) return [0, 0, 0, 0];
  const mix = (index: 0 | 1 | 2) =>
    (top[index] * top[3] + bottom[index] * bottom[3] * (1 - top[3])) / alpha;
  return [mix(0), mix(1), mix(2), alpha];
}

/** The painted background behind an element: its own and its ancestors' fills, composited. */
function paintedBackground(element: Element): Rgba {
  const layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    layers.push(toRgba(getComputedStyle(node).backgroundColor));
  }
  return layers.reduceRight<Rgba>((below, layer) => over(layer, below), [255, 255, 255, 1]);
}

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(element: Element): number {
  const background = paintedBackground(element);
  const text = over(toRgba(getComputedStyle(element).color), background);
  const [light, dark] = [luminance(text), luminance(background)].toSorted((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

/** Elements that paint message text themselves: their own text nodes, not a container's. */
function textBearing(root: ParentNode): Element[] {
  return [
    ...root.querySelectorAll("[data-room-message-id] .chat-markdown *, [data-room-author]"),
  ].filter((element) =>
    [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
    ),
  );
}

/** The y of an element's first-line text baseline: an empty inline-block sits on it. */
function baselineOf(element: Element): number {
  const probe = document.createElement("span");
  probe.style.display = "inline-block";
  element.append(probe);
  const y = probe.getBoundingClientRect().bottom;
  probe.remove();
  return y;
}

function renderSection(selectedRoomId: string | null) {
  return render(
    <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <ul role="list" className="flex flex-col gap-0.5">
          {[SCOUT, EDITOR].map((bot) => (
            <BotRosterRow
              key={bot.manifest.handle}
              bot={bot}
              selected={false}
              preview={null}
              tabIndex={0}
              onSelect={() => {}}
              onKeyDown={() => {}}
            />
          ))}
        </ul>
        <RoomsSection selectedRoomId={selectedRoomId} onSelectRoom={() => {}} />
      </nav>
    </aside>,
  );
}

function renderRoom(roomId = LAUNCH.key) {
  return render(
    <div className={cn(BOTS_THEME.shell, "h-dvh")}>
      <section aria-label="Chat" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <RoomView roomId={roomId} />
      </section>
    </div>,
  );
}

describe("Rooms polish", () => {
  it.each([1280, 768, 640])("rooms section and New room dialog at %i px", async (width) => {
    using _state = freshState();
    await page.viewport(width, 720);
    await using screen = await renderSection(BUDGET.key);
    await expect.element(page.getByRole("button", { name: /^Budget review/ })).toBeVisible();

    // Room rows share the roster rows' gutter and height.
    const rosterRow = screen.container.querySelector("[data-bot-roster-row]")!;
    const roomRow = screen.container.querySelector("[data-room-row]")!;
    const roster = rosterRow.getBoundingClientRect();
    const room = roomRow.getBoundingClientRect();
    expect(room.left).toBe(roster.left);
    expect(room.width).toBe(roster.width);
    expect(getComputedStyle(roomRow).paddingLeft).toBe(getComputedStyle(rosterRow).paddingLeft);
    expect(room.height).toBeGreaterThanOrEqual(roster.height);

    // Room names and previews start where bot names do: one text column for the whole roster.
    const botName = rosterRow.querySelector("[data-bot-roster-name]")!.getBoundingClientRect();
    for (const row of screen.container.querySelectorAll("[data-room-row]")) {
      for (const selector of ["[data-room-name]", "[data-room-line]"]) {
        expect(row.querySelector(selector)!.getBoundingClientRect().left).toBe(botName.left);
      }
    }

    // Two faces and the +N chip show in the avatar's box, each face mostly uncovered.
    const launch = page.getByRole("button", { name: /^Launch plan/ }).element();
    const stack = launch.querySelector("[data-room-avatars]")!.getBoundingClientRect();
    const faces = [...launch.querySelectorAll("[data-room-avatars] [role=img]")].map((face) =>
      face.getBoundingClientRect(),
    );
    expect(faces).toHaveLength(2);
    expect(stack.width).toBe(44);
    expect(faces[1]!.left - faces[0]!.left).toBe(16);
    expect(faces[1]!.top - faces[0]!.top).toBe(16);
    const chip = launch.querySelector("[data-room-extra]")!;
    expect(chip.textContent).toBe("+3");
    expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(stack.right);

    // Your turn sits on the name's line, so the preview keeps the row's width.
    const badge = launch.querySelector("[data-slot=badge]")!.getBoundingClientRect();
    const launchName = launch.querySelector("[data-room-name]")!.getBoundingClientRect();
    const launchLine = launch.querySelector<HTMLElement>("[data-room-line]")!;
    expect(badge.left).toBeGreaterThanOrEqual(launchName.right);
    expect(badge.bottom).toBeLessThanOrEqual(launchLine.getBoundingClientRect().top + 1);
    expect(launchLine.clientWidth).toBeGreaterThanOrEqual(150);
    // Pinned to the row's end at every width, so it never floats mid-row.
    expect(launch.getBoundingClientRect().right - badge.right).toBeCloseTo(12, 0);

    await screenshotBothThemes(screen.container, `rooms-section-${width}`);

    const header = page.getByRole("button", { name: "Rooms", exact: true });
    await header.click();
    await expect.element(header).toHaveAttribute("aria-expanded", "false");
    await expect
      .element(page.getByRole("button", { name: /^Budget review/ }))
      .not.toBeInTheDocument();
    await settleThemeForScreenshot();
    await screenshotBothThemes(screen.container, `rooms-section-collapsed-${width}`);
    await page.getByRole("button", { name: "Rooms", exact: true }).click();

    await page.getByRole("button", { name: "New room" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Scout" }).click();
    await dialog.getByRole("checkbox", { name: "Editor" }).click();
    await expect.element(dialog.getByText("2 of 6 selected")).toBeVisible();

    const rows = [...dialog.element().querySelectorAll("li > label")].map(
      (row) => row.getBoundingClientRect().height,
    );
    expect(new Set(rows).size).toBe(1);

    await screenshotBothThemes(dialog.element(), `new-room-dialog-${width}`);
  });

  it.each([1280, 768, 640])("room view at %i px", async (width) => {
    using _state = freshState();
    using _timers = fakeTimers({ now: NOW });
    await page.viewport(width, 900);
    await using screen = await renderRoom();
    await expect.element(page.getByRole("status")).toHaveTextContent("Editor is thinking…");

    // Nothing in the transcript is wider than its row.
    const scroller = screen.container.querySelector<HTMLElement>("[data-room-scroller]")!;
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    for (const row of screen.container.querySelectorAll<HTMLElement>(
      "[data-room-message-id], [data-room-notice]",
    )) {
      expect(row.scrollWidth, row.textContent ?? "").toBeLessThanOrEqual(row.clientWidth);
    }

    // The transcript and the composer share one column: text and pill start and end together.
    const column = scroller.firstElementChild!;
    const columnStyle = getComputedStyle(column);
    const columnBox = column.getBoundingClientRect();
    const pill = page
      .getByRole("textbox", { name: "Message the room" })
      .element()
      .closest("div")!
      .getBoundingClientRect();
    expect(columnBox.left + Number.parseFloat(columnStyle.paddingLeft)).toBeCloseTo(pill.left, 0);
    expect(columnBox.right - Number.parseFloat(columnStyle.paddingRight)).toBeCloseTo(
      pill.right,
      0,
    );
    const lastUserBubble = [
      ...screen.container.querySelectorAll('[data-room-message="user"] .chat-markdown'),
    ]
      .at(-1)!
      .parentElement!.getBoundingClientRect();
    expect(lastUserBubble.right).toBeCloseTo(pill.right, 0);

    // The speaker's name and time share one baseline, centered on the avatar beside them.
    const scout = screen.container.querySelector('[data-room-message-id="m2"]')!;
    const avatar = scout.querySelector('[role="img"]')!.getBoundingClientRect();
    const author = scout.querySelector("[data-room-author]")!;
    const name = author.getBoundingClientRect();
    expect(
      scout.querySelector("[data-room-bubble]")!.getBoundingClientRect().top - name.bottom,
    ).toBeLessThanOrEqual(8);
    const nameBaseline = baselineOf(author);
    expect(Math.abs(baselineOf(scout.querySelector("time")!) - nameBaseline)).toBeLessThanOrEqual(
      1,
    );
    expect(nameBaseline).toBeGreaterThan(avatar.top);
    expect(nameBaseline).toBeLessThan(avatar.bottom);
    expect(
      Math.abs((name.top + name.bottom) / 2 - (avatar.top + avatar.bottom) / 2),
    ).toBeLessThanOrEqual(1);
    expect(name.left).toBeGreaterThan(avatar.right);
    // A narrow avatar gutter keeps names and bubbles near the column's edge.
    const contentLeft = columnBox.left + Number.parseFloat(columnStyle.paddingLeft);
    expect(name.left - contentLeft).toBeLessThanOrEqual(36);
    const notice = screen.container.querySelector("[data-room-notice]")!.getBoundingClientRect();
    expect(notice.left).toBe(name.left);

    // The thinking row's avatar matches the speakers' and centers on its text.
    const status = page.getByRole("status").element();
    const thinking = status.querySelector('[role="img"]')!.getBoundingClientRect();
    const thinkingText = status.lastElementChild!.getBoundingClientRect();
    expect(thinking.width).toBe(avatar.width);
    expect(thinking.left).toBe(avatar.left);
    expect(
      Math.abs((thinking.top + thinking.bottom) / 2 - (thinkingText.top + thinkingText.bottom) / 2),
    ).toBeLessThanOrEqual(1);

    // Stop is reachable while the run goes.
    const stop = page.getByRole("button", { name: "Stop" });
    await expect.element(stop).toBeVisible();
    (stop.element() as HTMLButtonElement).focus();
    expect(document.activeElement).toBe(stop.element());
    expect(stop.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);

    // A code fence stays hidden until it is highlighted; measure what the reader sees.
    await expect.element(page.getByText("ship: friday")).toBeVisible();

    const codeBlock = screen.container.querySelector(
      '[data-room-message="user"] .chat-markdown-codeblock',
    )!;
    const bubble = codeBlock.closest(".chat-markdown")!.parentElement!.getBoundingClientRect();
    const code = codeBlock.getBoundingClientRect();
    expect(code.left - bubble.left).toBeCloseTo(4);
    expect(bubble.right - code.right).toBeCloseTo(4);

    for (const theme of ["light", "dark"] as const) {
      await withTheme(theme, async () => {
        const texts = textBearing(screen.container);
        const inUser = (text: Element) => text.closest('[data-room-message="user"]') !== null;
        // The run must cover the links in both bubble kinds, the @user highlight, and the
        // Markdown parts of the user bubble that paint their own color.
        expect(texts.some((text) => text.closest("a") !== null && inUser(text))).toBe(true);
        expect(texts.some((text) => text.closest("a") !== null && !inUser(text))).toBe(true);
        expect(texts.some((text) => text.closest("[data-room-user-mention]"))).toBe(true);
        expect(texts.some((text) => text.closest("h2") !== null && inUser(text))).toBe(true);
        expect(texts.some((text) => text.matches(":not(pre) > code") && inUser(text))).toBe(true);
        expect(texts.some((text) => text.closest("pre") !== null && inUser(text))).toBe(true);
        expect(texts.length).toBeGreaterThanOrEqual(10);
        for (const text of texts) {
          expect(contrast(text), `${theme}: ${text.textContent}`).toBeGreaterThanOrEqual(4.5);
        }
        await page.screenshot({
          path: `${SCREENSHOTS}/room-view-${width}-${theme}.png`,
          element: screen.container,
        });
      });
    }
  });

  // A full room where one member's bot was deleted: the header and roster row show who is still here.
  it.each([1277, 640])("six-member room with a member who left at %i px", async (width) => {
    using _state = freshState();
    using _timers = fakeTimers({ now: NOW });
    state.bots = [SCOUT, EDITOR, QUILL, INBOX, ATLAS];
    state.rooms = [CREW];
    state.runningKeys = new Set();
    state.running = false;
    state.speaking = null;
    state.notices = [];
    await page.viewport(width, 736);
    {
      await using screen = await renderSection(CREW.key);
      const row = page.getByRole("button", { name: /^Launch crew/ }).element();
      // Scout in front of the left member's stand-in, then the other four as +4.
      expect(row.querySelectorAll("[data-room-avatars] svg[data-bot-avatar-shape]")).toHaveLength(
        1,
      );
      expect(row.querySelector("[data-room-avatars] [data-room-left-avatar]")).not.toBeNull();
      expect(row.querySelector("[data-room-extra]")?.textContent).toBe("+4");
      await screenshotBothThemes(screen.container, `crew-roster-${width}`, CREW_SCREENSHOTS);
    }
    await using screen = await renderRoom(CREW.key);
    const pill = screen.container.querySelector<HTMLElement>("[data-room-header-pill]")!;
    await expect.element(page.getByRole("heading", { name: "Launch crew" })).toBeVisible();
    const strip = page.getByRole("list", { name: "Members" }).element();
    expect(strip.querySelectorAll("li")).toHaveLength(5);
    expect(strip.querySelectorAll("svg[data-bot-avatar-shape]")).toHaveLength(3);
    expect(
      strip.querySelector('[data-room-left-member="ledger"] [data-room-left-avatar]'),
    ).not.toBeNull();
    const chip = strip.querySelector("[data-room-extra]")!;
    expect(chip.textContent).toBe("+2");
    expect(chip.getAttribute("aria-label")).toBe("2 more: Inbox and Atlas");
    // No ghost faces: only the member who left is dimmed, and nothing fades at the strip's edge.
    const dimmed = [...strip.querySelectorAll("*")].filter(
      (element) => getComputedStyle(element).opacity !== "1",
    );
    expect(dimmed).toEqual([strip.querySelector('[data-room-left-member="ledger"]')]);
    expect(getComputedStyle(strip).maskImage).toBe("none");
    expect(strip.scrollWidth).toBe(strip.clientWidth);
    await screenshotBothThemes(pill, `crew-room-header-${width}`, CREW_SCREENSHOTS);
    await screenshotBothThemes(screen.container, `crew-room-view-${width}`, CREW_SCREENSHOTS);
  });
});
