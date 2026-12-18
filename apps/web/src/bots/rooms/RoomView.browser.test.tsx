import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { fakeTimers, render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { makeBot } from "../testing/fixtures";
import type { Room, RoomRunNotice, StoredRoom } from "./roomTypes";
import type { RoomRunnerState } from "./useRoomRunner";
import type { RoomsApi } from "./useRooms";
import { RoomView } from "./RoomView";

const state = vi.hoisted(() => ({
  bots: [] as ReadonlyArray<Bot>,
  rooms: [] as ReadonlyArray<StoredRoom>,
  isPending: false,
  running: false,
  speaking: null as string | null,
  lastError: null as string | null,
  notices: [] as ReadonlyArray<RoomRunNotice>,
  refresh: vi.fn(),
  updateRoom: vi.fn(),
  send: vi.fn(),
  stop: vi.fn(),
  openBot: vi.fn(),
  openRoom: vi.fn(),
}));

vi.mock(import("./useRooms"), async (original) => ({
  ...(await original()),
  useRooms: () =>
    ({
      rooms: state.rooms,
      isPending: state.isPending,
      createRoom: vi.fn(),
      deleteRoom: vi.fn(),
      updateRoom: state.updateRoom,
      refresh: state.refresh,
    }) satisfies RoomsApi,
}));
vi.mock(import("./useRoomRunner"), async (original) => ({
  ...(await original()),
  useRoomRunner: () =>
    ({
      running: state.running,
      speaking: state.speaking,
      lastError: state.lastError,
      notices: state.notices,
      send: state.send,
      stop: state.stop,
    }) satisfies RoomRunnerState,
}));
vi.mock(import("../useBots"), async (original) => ({
  ...(await original()),
  useBots: () => ({ bots: state.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock(import("../screen/useSelectedBot"), async (original) => ({
  ...(await original()),
  useOpenBot: () => state.openBot,
  useOpenRoom: () => state.openRoom,
}));
vi.mock("~/components/ChatMarkdown", () => ({
  default: ({ text }: { text: string }) => <div data-chat-markdown="">{text}</div>,
}));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-yta.7";
const NOW = new Date("2026-12-01T12:00:00Z");
const SCOUT = makeBot({ handle: "scout", name: "Scout" });
const EDITOR = makeBot({ handle: "editor", name: "Editor" });
const QUILL = makeBot({ handle: "quill", name: "Quill" });
const HOST = {
  environmentId: EnvironmentId.make("env-1"),
  projectId: ProjectId.make("project-scout"),
};
const SCOUT_THREAD = {
  environmentId: HOST.environmentId,
  threadId: ThreadId.make("thread-scout-room"),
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
  messages: [
    { id: "m1", author: "user", text: "Plan the launch post for Friday.", at: at("11:30") },
    { id: "m2", author: "scout", text: "Three angles worth testing.", at: at("11:31") },
    { id: "m3", author: "scout", text: "The pricing one is strongest.", at: at("11:32") },
    { id: "m4", author: "ledger", text: "Budget allows two paid boosts.", at: at("11:33") },
    {
      id: "m5",
      author: "editor",
      text: "Draft is in the doc.\n@user pick the headline: A or B?",
      at: at("11:40"),
    },
    { id: "m6", author: "scout", text: "I can add sources if needed.", at: at("11:50") },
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
    thread: SCOUT_THREAD,
    afterMessageId: "m6",
  },
];

/** Fresh mocks for one test: `using _state = freshState()`. */
function freshState(): Disposable {
  state.bots = [SCOUT, EDITOR, QUILL];
  state.rooms = [LAUNCH];
  state.isPending = false;
  state.running = false;
  state.speaking = null;
  state.lastError = null;
  state.notices = [];
  for (const fn of [
    state.refresh,
    state.updateRoom,
    state.send,
    state.stop,
    state.openBot,
    state.openRoom,
  ]) {
    fn.mockReset();
  }
  return fakeTimers({ now: NOW });
}

/** The same tree on every render, so a rerender with another key keeps RoomView mounted. */
function roomTree(roomId: string) {
  return (
    <div className={cn(BOTS_THEME.shell, "h-dvh")}>
      <section aria-label="Chat" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <RoomView roomId={roomId} />
      </section>
    </div>
  );
}

async function renderRoom(roomId = LAUNCH.key, width = 1280) {
  await page.viewport(width, 800);
  return render(roomTree(roomId));
}

async function screenshotBothThemes(element: Element, name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await settleThemeForScreenshot();
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png`, element });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

function messageIds(container: HTMLElement) {
  return [
    ...container.querySelectorAll<HTMLElement>("[data-room-message-id], [data-room-notice]"),
  ].map((element) => element.dataset.roomMessageId ?? `notice:${element.dataset.roomNotice}`);
}

describe("RoomView", () => {
  it("shows the transcript in order, grouped, with @user highlighted and Your turn kept", async () => {
    using _state = freshState();
    await using screen = await renderRoom();

    await expect.element(page.getByRole("heading", { name: "Launch plan" })).toBeVisible();
    expect(messageIds(screen.container)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);

    const markdown = [...screen.container.querySelectorAll("[data-chat-markdown]")].map(
      (element) => element.textContent,
    );
    expect(markdown).toEqual([
      "Plan the launch post for Friday.",
      "Three angles worth testing.",
      "The pricing one is strongest.",
      "Budget allows two paid boosts.",
      "Draft is in the doc.",
      "@user pick the headline: A or B?",
      "I can add sources if needed.",
    ]);

    // m2 and m3 are one group (one name), m6 is ten minutes after Editor's message.
    const authors = [...screen.container.querySelectorAll("[data-room-author]")].map(
      (element) => element.textContent,
    );
    expect(authors).toEqual(["Scout", "Ledger", "Editor", "Scout"]);

    const mention = screen.container.querySelector("[data-room-user-mention]");
    expect(mention?.textContent).toBe("@user pick the headline: A or B?");
    expect(screen.container.querySelectorAll("[data-room-user-mention]")).toHaveLength(1);

    const user = screen.container.querySelector<HTMLElement>('[data-room-message="user"]')!;
    const bot = screen.container.querySelector<HTMLElement>('[data-room-message-id="m2"]')!;
    expect(user.getBoundingClientRect().right).toBeGreaterThan(
      bot.querySelector("[data-room-bubble]")!.getBoundingClientRect().right,
    );

    // Viewing does not clear Your turn; nothing is written.
    await expect.element(page.getByText("Your turn")).toBeVisible();
    expect(state.updateRoom).not.toHaveBeenCalled();
  });

  it("refreshes once when a room opens and again when the key changes", async () => {
    using _state = freshState();
    const other = storedRoom("room-other", { name: "Other room" });
    state.rooms = [LAUNCH, other];
    await using screen = await renderRoom();
    await expect.element(page.getByRole("heading", { name: "Launch plan" })).toBeVisible();
    const view = screen.container.querySelector("[data-room-header-pill]");
    expect(state.refresh.mock.calls).toEqual([[LAUNCH.key]]);

    await screen.rerender(roomTree(LAUNCH.key));
    expect(state.refresh.mock.calls).toEqual([[LAUNCH.key]]);

    await screen.rerender(roomTree(other.key));
    await expect.element(page.getByRole("heading", { name: "Other room" })).toBeVisible();
    // Same element: RoomView stayed mounted, so the key change alone refreshed.
    expect(screen.container.querySelector("[data-room-header-pill]")).toBe(view);
    expect(state.refresh.mock.calls).toEqual([[LAUNCH.key], [other.key]]);
  });

  it("keeps an unsent draft in its room when another room opens", async () => {
    using _state = freshState();
    const other = storedRoom("room-other", { name: "Other room" });
    state.rooms = [LAUNCH, other];
    await using screen = await renderRoom();
    const field = page.getByRole("textbox", { name: "Message the room" });
    await userEvent.type(field, "Only for Launch plan");

    await screen.rerender(roomTree(other.key));
    await expect.element(page.getByRole("heading", { name: "Other room" })).toBeVisible();
    await expect.element(field).toHaveValue("");
    await expect.element(page.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.type(field, "Hi other room");
    await page.getByRole("button", { name: "Send" }).click();
    expect(state.send.mock.calls).toEqual([["Hi other room"]]);
  });

  it("sends trimmed text, disables Send when empty or running, and shows Stop and errors", async () => {
    using _state = freshState();
    await using screen = await renderRoom();
    const field = page.getByRole("textbox", { name: "Message the room" });
    const send = page.getByRole("button", { name: "Send" });

    await expect.element(send).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    await userEvent.type(field, "   ");
    await expect.element(send).toBeDisabled();
    await userEvent.type(field, "Go team  ");
    await expect.element(send).toBeEnabled();
    await send.click();
    expect(state.send).toHaveBeenCalledWith("Go team");
    await expect.element(field).toHaveValue("");

    state.running = true;
    state.lastError = "Could not save the room.";
    await screen.rerender(roomTree(LAUNCH.key));
    await userEvent.type(field, "More");
    await expect.element(send).toBeDisabled();
    await page.getByRole("button", { name: "Stop" }).click();
    expect(state.stop).toHaveBeenCalledTimes(1);
    await expect.element(page.getByRole("alert")).toHaveTextContent("Could not save the room.");
    expect(state.send).toHaveBeenCalledTimes(1);
  });

  it("shows the thinking row and the run's notices without writing them", async () => {
    using _state = freshState();
    state.speaking = "editor";
    state.notices = [
      ...NOTICES,
      { kind: "failed", handle: "quill", message: "", timedOut: true, afterMessageId: "m6" },
    ];
    await using screen = await renderRoom();

    await expect.element(page.getByRole("status")).toHaveTextContent("Editor is thinking…");
    expect(messageIds(screen.container)).toEqual([
      "m1",
      "m2",
      "m3",
      "m4",
      "notice:failed",
      "m5",
      "m6",
      "notice:waiting",
      "notice:failed",
    ]);
    await expect.element(page.getByText("@quill's turn failed: Provider is offline")).toBeVisible();
    await expect
      .element(page.getByText("@quill took longer than 10 minutes and was skipped"))
      .toBeVisible();
    await expect.element(page.getByText("@scout is waiting for you")).toBeVisible();

    await page.getByRole("link", { name: "Open @scout's room thread" }).click();
    await vi.waitFor(() =>
      expect(screen.router?.state.location.pathname).toBe("/env-1/thread-scout-room"),
    );
    expect(state.updateRoom).not.toHaveBeenCalled();
  });

  it("marks a member whose bot was deleted as left and keeps its old messages' name", async () => {
    using _state = freshState();
    await using screen = await renderRoom();

    const left = screen.container.querySelector<HTMLElement>('[data-room-left-member="ledger"]')!;
    expect(left.textContent).toBe("");
    expect(left.getBoundingClientRect().width).toBe(20);
    expect(left.tagName).not.toBe("BUTTON");
    await page.elementLocator(left).hover();
    await expect.element(page.getByText("@ledger left")).toBeVisible();

    const ledger = screen.container.querySelector<HTMLElement>('[data-room-message-id="m4"]')!;
    expect(ledger.querySelector("[data-room-author]")?.textContent).toBe("Ledger");
    expect(ledger.querySelector("[data-room-left-avatar]")).not.toBeNull();

    await page.getByRole("button", { name: "Scout", exact: true }).click();
    expect(state.openBot).toHaveBeenCalledWith(SCOUT.ref);
  });

  it("renders unknown, loading and empty rooms", async () => {
    using _state = freshState();
    state.rooms = [storedRoom("room-empty", { name: "Quiet room" })];
    {
      await using _screen = await renderRoom("env-1~project-scout~missing");
      await expect.element(page.getByText("This room no longer exists")).toBeVisible();
    }
    state.isPending = true;
    {
      await using screen = await renderRoom("env-1~project-scout~missing");
      const loading = page.getByText("Loading the room…");
      await expect.element(loading).toBeVisible();
      // The header floats over the pane; the loading line sits below it, not under it.
      const header = screen.container.querySelector("header")!.getBoundingClientRect();
      expect(loading.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(header.bottom);
    }
    state.isPending = false;
    await using _screen = await renderRoom("env-1~project-scout~room-empty");
    await expect
      .element(
        page.getByText(
          "Say something to get Scout, Editor, and Ledger talking. Mention a bot with @handle to ask only that one.",
        ),
      )
      .toBeVisible();
    await expect.element(page.getByText("Your turn")).not.toBeInTheDocument();
  });

  it("fills the pane at 640 px with exactly one back button", async () => {
    using _state = freshState();
    await using screen = await renderRoom(LAUNCH.key, 640);
    const back = page.getByRole("button", { name: "Back to bots" });
    await expect.element(back).toBeVisible();
    expect(back.elements()).toHaveLength(1);
    const pane = screen.container.querySelector("section")!.getBoundingClientRect();
    expect(pane.width).toBe(640);
    await back.click();
    expect(state.openRoom).toHaveBeenCalledWith(null);
  });

  it("hands a fence holding an @user line to Markdown whole, without highlighting the block", async () => {
    const FENCED = "Template:\n```\nsetup\n@user approve?\ncleanup\n```";
    using _state = freshState();
    state.rooms = [
      storedRoom("room-fence", {
        messages: [
          {
            id: "f1",
            author: "editor",
            text: FENCED,
            at: at("11:00"),
          },
        ],
      }),
    ];
    await using screen = await renderRoom("env-1~project-scout~room-fence");
    const markdownTexts = () =>
      [...screen.container.querySelectorAll("[data-chat-markdown]")].map(
        (element) => element.textContent,
      );
    await vi.waitFor(() => expect(markdownTexts()).toContain(FENCED));
    // Only the rendered code line gets marked (RoomMessageList.browser.test.tsx, real Shiki).
    expect(screen.container.querySelector("[data-room-user-mention]")).toBeNull();
  });

  it("keeps the room name and badge in the header of a six-member room at 360 px", async () => {
    using _state = freshState();
    state.bots = [SCOUT, EDITOR, QUILL];
    const handles = ["scout", "editor", "quill", "ledger", "inbox", "atlas"];
    state.rooms = [
      storedRoom("room-big", {
        name: "Quarterly launch planning crew",
        needsYou: true,
        members: handles.map((handle) => ({ handle, name: handle })),
      }),
    ];
    await using screen = await renderRoom("env-1~project-scout~room-big", 360);
    const title = page.getByRole("heading", { name: "Quarterly launch planning crew" });
    await expect.element(title).toBeVisible();
    const pill = screen.container.querySelector("[data-room-header-pill]")!.getBoundingClientRect();
    const name = title.element().getBoundingClientRect();
    const badge = page.getByText("Your turn").element().getBoundingClientRect();
    const back = page
      .getByRole("button", { name: "Back to bots" })
      .element()
      .getBoundingClientRect();
    const strip = page.getByRole("list", { name: "Members" }).element();

    expect(name.width).toBeGreaterThanOrEqual(40);
    expect(badge.right).toBeLessThanOrEqual(pill.right);
    expect(badge.left).toBeGreaterThanOrEqual(name.right);
    expect(back.right).toBeLessThanOrEqual(pill.left);
    expect(pill.right).toBeLessThanOrEqual(360);
    // Four faces and a +2 chip, all whole: nothing scrolls or fades at the strip's edge.
    expect(strip.querySelectorAll("li")).toHaveLength(5);
    expect(strip.querySelector("[data-room-extra]")?.textContent).toBe("+2");
    expect(strip.scrollWidth).toBe(strip.clientWidth);
    expect(getComputedStyle(strip).maskImage).toBe("none");
  });

  it.each([3, 4, 5, 6])(
    "spaces a %i-member room's faces from its name like the pill's other gaps",
    async (count) => {
      using _state = freshState();
      const handles = ["scout", "editor", "quill", "ledger", "inbox", "atlas"].slice(0, count);
      state.rooms = [
        storedRoom("room-gap", {
          name: "Launch plan",
          members: handles.map((handle) => ({ handle, name: handle })),
        }),
      ];
      await using screen = await renderRoom("env-1~project-scout~room-gap", 1280);
      const title = page.getByRole("heading", { name: "Launch plan" });
      await expect.element(title).toBeVisible();
      const pill = screen.container.querySelector("[data-room-header-pill]")!;
      const strip = page.getByRole("list", { name: "Members" }).element();
      const stripBox = strip.getBoundingClientRect();
      const items = [...strip.querySelectorAll("li")].map((item) => item.getBoundingClientRect());
      const chip = strip.querySelector<HTMLElement>("[data-room-extra]");
      expect(items).toHaveLength(Math.min(count, 4) + (count > 4 ? 1 : 0));
      expect(chip?.textContent ?? null).toBe(count > 4 ? `+${count - 4}` : null);
      // The strip ends on its last whole item, then the pill's usual gap before the name.
      expect(items.at(-1)!.right).toBeCloseTo(stripBox.right, 0);
      expect(strip.scrollWidth).toBe(strip.clientWidth);
      expect(title.element().getBoundingClientRect().left - stripBox.right).toBeCloseTo(10, 0);
      expect(items[0]!.left - pill.getBoundingClientRect().left).toBeLessThanOrEqual(10);
      if (chip) {
        // The roster's chip, centered on the faces' line.
        expect(chip.getBoundingClientRect().height).toBe(16);
        const face = items[0]!;
        const box = chip.getBoundingClientRect();
        expect((box.top + box.bottom) / 2).toBeCloseTo((face.top + face.bottom) / 2, 0);
        expect(chip.getAttribute("aria-label")).toBe(
          count === 5 ? "1 more: @inbox left" : "2 more: @inbox left and @atlas left",
        );
      }
    },
  );

  it("opens a hidden member from the +N chip by its current name, and keeps one who left inert", async () => {
    using _state = freshState();
    // The menu's open and close transitions run on real timers.
    vi.useRealTimers();
    // Renamed through Edit Bot after the room stored "Inbox".
    const mailroom = makeBot({ handle: "inbox", name: "Mailroom" });
    state.bots = [SCOUT, EDITOR, QUILL, mailroom];
    state.rooms = [
      storedRoom("room-six", {
        name: "Launch crew",
        members: [
          { handle: "scout", name: "Scout" },
          { handle: "editor", name: "Editor" },
          { handle: "quill", name: "Quill" },
          { handle: "ledger", name: "Ledger" },
          { handle: "inbox", name: "Inbox" },
          { handle: "atlas", name: "Atlas" },
        ],
      }),
    ];
    await using _screen = await renderRoom("env-1~project-scout~room-six", 1280);
    const chip = page.getByRole("button", { name: "2 more: Mailroom and @atlas left" });
    await expect.element(chip).toHaveTextContent("+2");

    await chip.click();
    const fifth = page.getByRole("menuitem", { name: "Mailroom" });
    await expect.element(fifth).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: "Inbox" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("menuitem", { name: "@atlas left" }))
      .toHaveAttribute("aria-disabled", "true");
    await fifth.click();
    expect(state.openBot).toHaveBeenCalledExactlyOnceWith(mailroom.ref);
    await expect.element(fifth).not.toBeInTheDocument();

    // The keyboard reaches the same list.
    (chip.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menuitem", { name: "Mailroom" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menuitem", { name: "Mailroom" })).not.toBeInTheDocument();
  });

  it.each([1280, 640])("takes screenshots at %i px", async (width) => {
    using _state = freshState();
    state.speaking = "editor";
    state.notices = NOTICES;
    state.running = true;
    await using screen = await renderRoom(LAUNCH.key, width);
    await expect.element(page.getByRole("status")).toBeVisible();
    await screenshotBothThemes(screen.container, `room-view-${width}`);
  });
});
