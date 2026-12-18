import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import type { RoomsApi } from "./useRooms";
import type { Room, StoredRoom } from "./roomTypes";
import { RoomsSection } from "./RoomsSection";

const state = vi.hoisted(() => ({
  bots: [] as ReadonlyArray<Bot>,
  rooms: [] as ReadonlyArray<StoredRoom>,
  running: new Set<string>(),
  createRoom: vi.fn(),
  deleteRoom: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock(import("./useRooms"), async (original) => ({
  ...(await original()),
  useRooms: () =>
    ({
      rooms: state.rooms,
      isPending: false,
      createRoom: state.createRoom,
      deleteRoom: state.deleteRoom,
      updateRoom: vi.fn(),
      refresh: vi.fn(),
    }) satisfies RoomsApi,
}));
vi.mock(import("./useRoomRunner"), async (original) => ({
  ...(await original()),
  useRunningRoomKeys: () => state.running,
}));
vi.mock(import("../useBots"), async (original) => ({
  ...(await original()),
  useBots: () => ({ bots: state.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock(import("~/confirmDialog"), async (original) => ({
  ...(await original()),
  requestConfirmDialog: state.confirm,
}));

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.13";
const COLLAPSED_KEY = "botdeck:rooms-section-collapsed";
const NAMES = ["Scout", "Ledger", "Inbox", "Quill", "Atlas", "Juniper", "Pixel"];
const ALL_BOTS = NAMES.map((name) => makeBot({ handle: name.toLowerCase(), name }));
const SIX_BOTS = ALL_BOTS.slice(0, 6);

function storedRoom(id: string, overrides: Partial<Room> = {}): StoredRoom {
  const host = {
    environmentId: EnvironmentId.make("env-1"),
    projectId: ProjectId.make("project-scout"),
  };
  return {
    key: `env-1~project-scout~${id}`,
    host,
    hostCwd: "/home/u/Bots/scout",
    room: {
      id,
      name: "Launch plan",
      members: [
        { handle: "scout", name: "Scout" },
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

const LAUNCH = storedRoom("room-launch", {
  name: "Launch plan",
  needsYou: true,
  messages: [
    {
      id: "m1",
      author: "scout",
      text: "**Draft** is ready, @user can you check the pricing line?",
      at: "2026-12-01T10:00:00.000Z",
    },
  ],
});
const BUDGET = storedRoom("room-budget", {
  name: "Budget review",
  members: [
    { handle: "ledger", name: "Ledger" },
    { handle: "inbox", name: "Inbox" },
    { handle: "quill", name: "Quill" },
  ],
  messages: [
    { id: "m2", author: "user", text: "Compare the two quotes", at: "2026-12-01T09:00:00.000Z" },
  ],
});

async function renderSection({
  selectedRoomId = null,
  onSelectRoom = () => {},
  width = 1280,
}: {
  selectedRoomId?: string | null;
  onSelectRoom?: (roomId: string | null) => void;
  width?: number;
} = {}) {
  await page.viewport(width, 720);
  return render(sectionTree(selectedRoomId, onSelectRoom));
}

function sectionTree(
  selectedRoomId: string | null,
  onSelectRoom: (roomId: string | null) => void,
): React.ReactElement {
  return (
    <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <RoomsSection selectedRoomId={selectedRoomId} onSelectRoom={onSelectRoom} />
      </nav>
    </aside>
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

function rowOf(name: string) {
  return page.getByRole("button", { name: new RegExp(`^${name}`) });
}

/** Fresh mocks and no stored collapsed state for one test: `using _state = freshState()`. */
function freshState(): Disposable {
  localStorage.removeItem(COLLAPSED_KEY);
  state.bots = SIX_BOTS;
  state.rooms = [LAUNCH, BUDGET];
  state.running = new Set([BUDGET.key]);
  state.createRoom.mockReset().mockResolvedValue({ ok: true, key: "env-1~project-scout~new" });
  state.deleteRoom.mockReset().mockResolvedValue(undefined);
  state.confirm.mockReset().mockResolvedValue(true);
  return { [Symbol.dispose]: () => localStorage.removeItem(COLLAPSED_KEY) };
}

describe("RoomsSection", () => {
  it("lists rooms with their last message, needs-you badge, running dot and selection", async () => {
    using _state = freshState();
    const onSelectRoom = vi.fn();
    await using screen = await renderSection({ selectedRoomId: BUDGET.key, onSelectRoom });

    const launch = rowOf("Launch plan");
    const budget = rowOf("Budget review");
    await expect.element(launch).toBeVisible();
    await expect.element(budget).toBeVisible();
    await expect
      .element(launch.getByText("Scout: Draft is ready, @user can you check the pricing line?"))
      .toBeVisible();
    await expect.element(budget.getByText("You: Compare the two quotes")).toBeVisible();

    await expect.element(launch.getByText("Your turn")).toBeVisible();
    expect(budget.element().textContent).not.toContain("Your turn");

    expect(budget.element().querySelector("[data-room-running]")).not.toBeNull();
    expect(launch.element().querySelector("[data-room-running]")).toBeNull();
    expect(budget.element().querySelector("[data-room-running]")?.getAttribute("aria-label")).toBe(
      "Bots are talking",
    );

    await expect.element(budget).toHaveAttribute("aria-current", "page");
    await expect.element(launch).not.toHaveAttribute("aria-current");

    // No unread count: the only badge is the needs-you one, and no row shows a bare number.
    const badges = [...screen.container.querySelectorAll("[data-slot=badge]")];
    expect(badges.map((badge) => badge.textContent)).toEqual(["Your turn"]);
    for (const row of screen.container.querySelectorAll("[data-room-row]")) {
      expect(row.textContent).not.toMatch(/(^|\s)\d+(\s|$)/);
    }

    // A short name next to the badge fits in the 288 px roster column, running or not.
    for (const row of [launch, budget]) {
      const name = row.element().querySelector<HTMLElement>("[data-room-name]")!;
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    }

    await screenshotBothThemes(screen.container, "rooms-section");

    // Hover makes room for the More button instead of covering the text.
    await launch.hover();
    const launchMore = page.getByRole("button", { name: "More actions for Launch plan" });
    await expect.element(launchMore).toBeVisible();
    for (const text of launch.element().querySelectorAll("[data-room-name], [data-room-line]")) {
      expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
        launchMore.element().getBoundingClientRect().left,
      );
    }

    // Focus and hover show the More button next to the running dot, never over it.
    (budget.element() as HTMLButtonElement).focus();
    const talking = page.getByLabelText("Bots are talking");
    await expect.element(talking).toBeVisible();
    await budget.hover();
    await expect.element(talking).toBeVisible();
    const more = page.getByRole("button", { name: "More actions for Budget review" });
    await expect.element(more).toBeVisible();
    const dot = talking.element().getBoundingClientRect();
    expect(dot.right).toBeLessThanOrEqual(more.element().getBoundingClientRect().left);

    await launch.click();
    expect(onSelectRoom).toHaveBeenCalledWith(LAUNCH.key);
  });

  it("shows '<n> bots' for a room without messages", async () => {
    using _state = freshState();
    state.rooms = [storedRoom("room-empty", { name: "Quiet room" })];
    await using _screen = await renderSection();
    await expect.element(rowOf("Quiet room").getByText("2 bots")).toBeVisible();
  });

  it("creates a room with the ticked bots in roster order and selects it", async () => {
    using _state = freshState();
    const onSelectRoom = vi.fn();
    await using _screen = await renderSection({ onSelectRoom });

    await page.getByRole("button", { name: "New room" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole("heading", { name: "New room" })).toBeVisible();

    const create = dialog.getByRole("button", { name: "Create" });
    const name = dialog.getByRole("textbox", { name: "Name" });
    await expect.element(create).toBeDisabled();

    await userEvent.type(name, "   ");
    await dialog.getByRole("checkbox", { name: "Ledger" }).click();
    await dialog.getByRole("checkbox", { name: "Scout" }).click();
    await expect.element(create).toBeDisabled();

    await userEvent.clear(name);
    await userEvent.type(name, "x".repeat(70));
    await expect.element(name).toHaveValue("x".repeat(60));

    await userEvent.clear(name);
    await userEvent.type(name, "  Launch crew ");
    await dialog.getByRole("checkbox", { name: "Scout" }).click();
    await expect.element(dialog.getByText("1 of 6 selected")).toBeVisible();
    await expect.element(create).toBeDisabled();

    await dialog.getByRole("checkbox", { name: "Scout" }).click();
    await expect.element(dialog.getByText("2 of 6 selected")).toBeVisible();
    await expect
      .element(
        dialog.getByText(
          "The room is saved in Scout's folder. Removing that bot removes the room.",
        ),
      )
      .toBeVisible();
    await expect.element(create).toBeEnabled();

    await screenshotBothThemes(
      document.querySelector("[data-slot=dialog-popup]")!,
      "create-room-dialog",
    );

    await create.click();
    await vi.waitFor(() => expect(onSelectRoom).toHaveBeenCalledWith("env-1~project-scout~new"));
    expect(state.createRoom).toHaveBeenCalledTimes(1);
    const input = state.createRoom.mock.calls[0]![0] as { name: string; members: Bot[] };
    expect(input.name).toBe("Launch crew");
    expect(input.members.map((bot) => bot.manifest.name)).toEqual(["Scout", "Ledger"]);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it("shows a failed create in the dialog", async () => {
    using _state = freshState();
    state.createRoom.mockResolvedValue({ ok: false, message: "mixed-environments" });
    await using _screen = await renderSection();
    await page.getByRole("button", { name: "New room" }).click();
    const dialog = page.getByRole("dialog");
    await userEvent.type(dialog.getByRole("textbox", { name: "Name" }), "Crew");
    await dialog.getByRole("checkbox", { name: "Scout" }).click();
    await dialog.getByRole("checkbox", { name: "Ledger" }).click();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect
      .element(dialog.getByRole("alert"))
      .toHaveTextContent("Pick bots from one environment.");
  });

  it("disables a seventh bot once six are ticked", async () => {
    using _state = freshState();
    state.bots = ALL_BOTS;
    await using _screen = await renderSection();
    await page.getByRole("button", { name: "New room" }).click();
    const dialog = page.getByRole("dialog");
    for (const name of NAMES.slice(0, 6)) {
      await dialog.getByRole("checkbox", { name }).click();
    }
    await expect.element(dialog.getByText("6 of 6 selected")).toBeVisible();
    await expect.element(dialog.getByRole("checkbox", { name: "Pixel" })).toBeDisabled();
    await expect.element(dialog.getByRole("checkbox", { name: "Scout" })).toBeEnabled();
  });

  it("lists only one environment's bots, defaulting to the one with most bots", async () => {
    using _state = freshState();
    state.bots = [
      makeBot({ handle: "remote", name: "Remote", environmentId: "env-2" }),
      ...SIX_BOTS.slice(0, 2),
    ];
    await using _screen = await renderSection();
    await page.getByRole("button", { name: "New room" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByRole("combobox", { name: "Environment" })).toBeVisible();
    await expect.element(dialog.getByRole("checkbox", { name: "Scout" })).toBeVisible();
    await expect.element(dialog.getByRole("checkbox", { name: "Remote" })).not.toBeInTheDocument();
  });

  it("disables New room with a reason when there is only one bot", async () => {
    using _state = freshState();
    state.bots = SIX_BOTS.slice(0, 1);
    state.rooms = [LAUNCH];
    await using _screen = await renderSection();
    const button = page.getByRole("button", { name: "New room" });
    await expect.element(button).toHaveAttribute("aria-disabled", "true");
    await button.hover();
    await expect.element(page.getByText("You need at least two bots")).toBeVisible();
    // Playwright refuses to click an aria-disabled control; a real click still reaches it.
    (button.element() as HTMLButtonElement).click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([1, 6])(
    "renders nothing, not even a header, with %i bots and no rooms",
    async (count) => {
      using _state = freshState();
      state.bots = SIX_BOTS.slice(0, count);
      state.rooms = [];
      await using screen = await renderSection();
      expect(screen.container.querySelector("section")).toBeNull();
      await expect.element(page.getByText("Rooms")).not.toBeInTheDocument();
      await expect.element(page.getByText("No rooms yet")).not.toBeInTheDocument();
      expect(screen.container.querySelector("nav")?.childElementCount).toBe(0);
    },
  );

  it("shows the section with its header as soon as there is one room", async () => {
    using _state = freshState();
    state.rooms = [LAUNCH];
    await using _screen = await renderSection();
    await expect.element(page.getByRole("region", { name: "Rooms" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Rooms", exact: true })).toBeVisible();
    await expect.element(rowOf("Launch plan")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "New room" })).toBeVisible();
  });

  it("deletes a room after confirming and clears the selection", async () => {
    using _state = freshState();
    const onSelectRoom = vi.fn();
    await using _screen = await renderSection({ selectedRoomId: LAUNCH.key, onSelectRoom });

    await rowOf("Launch plan").hover();
    await page.getByRole("button", { name: "More actions for Launch plan" }).click();
    const items = page.getByRole("menuitem");
    await expect.element(items.first()).toBeVisible();
    expect(items.elements().map((item) => item.textContent)).toEqual(["Delete room"]);

    await page.getByRole("menuitem", { name: "Delete room" }).click();
    await vi.waitFor(() => expect(state.deleteRoom).toHaveBeenCalledWith(LAUNCH.key));
    expect(state.confirm).toHaveBeenCalledWith(
      "Delete Launch plan? The bots keep their own room threads.",
      { variant: "destructive" },
    );
    await vi.waitFor(() => expect(onSelectRoom).toHaveBeenCalledWith(null));
  });

  it("keeps the selection and the room when the delete is cancelled", async () => {
    using _state = freshState();
    state.confirm.mockResolvedValue(false);
    const onSelectRoom = vi.fn();
    await using _screen = await renderSection({ selectedRoomId: BUDGET.key, onSelectRoom });
    await rowOf("Launch plan").hover();
    await page.getByRole("button", { name: "More actions for Launch plan" }).click();
    await page.getByRole("menuitem", { name: "Delete room" }).click();
    await vi.waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
    expect(state.deleteRoom).not.toHaveBeenCalled();
    expect(onSelectRoom).not.toHaveBeenCalled();
  });

  it("does not clear the selection when another room is deleted", async () => {
    using _state = freshState();
    const onSelectRoom = vi.fn();
    await using _screen = await renderSection({ selectedRoomId: BUDGET.key, onSelectRoom });
    await rowOf("Launch plan").hover();
    await page.getByRole("button", { name: "More actions for Launch plan" }).click();
    await page.getByRole("menuitem", { name: "Delete room" }).click();
    await vi.waitFor(() => expect(state.deleteRoom).toHaveBeenCalledWith(LAUNCH.key));
    expect(onSelectRoom).not.toHaveBeenCalled();
  });

  it("keeps a room opened while another room's delete was still pending", async () => {
    using _state = freshState();
    const deleted = Promise.withResolvers<void>();
    state.deleteRoom.mockReturnValue(deleted.promise);
    const onSelectRoom = vi.fn();
    await using screen = await renderSection({ selectedRoomId: LAUNCH.key, onSelectRoom });

    await rowOf("Launch plan").hover();
    await page.getByRole("button", { name: "More actions for Launch plan" }).click();
    await page.getByRole("menuitem", { name: "Delete room" }).click();
    await vi.waitFor(() => expect(state.deleteRoom).toHaveBeenCalledWith(LAUNCH.key));

    // The user opens Budget review before Launch plan's delete finishes.
    await screen.rerender(sectionTree(BUDGET.key, onSelectRoom));
    await expect.element(rowOf("Budget review")).toHaveAttribute("aria-current", "page");
    deleted.resolve();
    await deleted.promise;
    await expect.element(rowOf("Budget review")).toHaveAttribute("aria-current", "page");
    expect(onSelectRoom).not.toHaveBeenCalled();
  });

  it("starts every room's name at the same x, whatever the member count", async () => {
    using _state = freshState();
    state.rooms = [
      storedRoom("room-two", { name: "Two" }),
      storedRoom("room-three", {
        name: "Three",
        members: SIX_BOTS.slice(0, 3).map(({ manifest }) => ({
          handle: manifest.handle,
          name: manifest.name,
        })),
      }),
      storedRoom("room-six", {
        name: "Six",
        needsYou: true,
        members: SIX_BOTS.map(({ manifest }) => ({ handle: manifest.handle, name: manifest.name })),
        messages: [
          { id: "m1", author: "scout", text: "Pricing is ready", at: "2026-12-01T10:00:00.000Z" },
        ],
      }),
    ];
    state.running = new Set([state.rooms[2]!.key]);
    await using screen = await renderSection({ selectedRoomId: state.rooms[2]!.key });

    const rows = [...screen.container.querySelectorAll<HTMLElement>("[data-room-row]")];
    expect(rows).toHaveLength(3);
    const starts = rows.flatMap((row) =>
      ["[data-room-name]", "[data-room-line]"].map(
        (selector) => row.querySelector(selector)!.getBoundingClientRect().left,
      ),
    );
    expect(new Set(starts).size).toBe(1);

    // The full stack (two avatars and the +N chip) fits its fixed column.
    const six = rows[2]!;
    const stack = six.querySelector("[data-room-avatars]")!.getBoundingClientRect();
    const chip = six.querySelector("[data-room-extra]")!.getBoundingClientRect();
    expect(chip.right).toBeLessThanOrEqual(stack.right);

    // Your turn moves to the name's line, so a running room's preview keeps most of the row.
    const line = six.querySelector<HTMLElement>("[data-room-line]")!;
    expect(line.clientWidth).toBeGreaterThanOrEqual(150);
    // One attention marker: Your turn takes the running dot's place.
    expect(six.querySelector("[data-room-running]")).toBeNull();
    const badge = six.querySelector("[data-slot=badge]")!.getBoundingClientRect();
    expect(six.getBoundingClientRect().right - badge.right).toBeCloseTo(12, 0);

    // The +N chip is a tinted pill on the light roster, not loose grey text.
    const fill = getComputedStyle(six.querySelector("[data-room-extra]")!).backgroundColor;
    expect(fill).not.toBe(getComputedStyle(six).backgroundColor);
    expect(fill).toMatch(/\/ 0\.1\)$/);

    // No ring paints a disc behind the stack: the gap is cut out, so the row's surface shows.
    for (const avatar of six.querySelectorAll<HTMLElement>("[data-room-avatars] > *")) {
      expect(getComputedStyle(avatar).boxShadow).toBe("none");
    }
    const [first] = six.querySelectorAll<HTMLElement>("[data-room-avatars] > *");
    expect(getComputedStyle(first!).maskImage).toContain("radial-gradient");

    await screenshotBothThemes(screen.container, "rooms-section-stacks");
  });

  it("remembers a collapsed section across a remount", async () => {
    using _state = freshState();
    {
      await using _screen = await renderSection();
      await expect.element(rowOf("Launch plan")).toBeVisible();
      await page.getByRole("button", { name: "Rooms" }).click();
      await expect.element(rowOf("Launch plan")).not.toBeInTheDocument();
      expect(localStorage.getItem(COLLAPSED_KEY)).toBe("true");
    }
    await using _again = await renderSection();
    await expect
      .element(page.getByRole("button", { name: "Rooms" }))
      .toHaveAttribute("aria-expanded", "false");
    await expect.element(rowOf("Launch plan")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Rooms" }).click();
    await expect.element(rowOf("Launch plan")).toBeVisible();
  });

  it("stacks two avatars and a +N pill, and truncates a long name", async () => {
    using _state = freshState();
    const longName = "A".repeat(60) + " " + "B".repeat(59);
    state.rooms = [
      storedRoom("room-big", {
        name: longName,
        members: SIX_BOTS.map(({ manifest }) => ({ handle: manifest.handle, name: manifest.name })),
      }),
    ];
    await using screen = await renderSection();
    const row = screen.container.querySelector<HTMLElement>("[data-room-row]")!;
    expect(row.querySelectorAll("[data-bot-avatar-shape]")).toHaveLength(2);
    expect(row.querySelector("[data-room-extra]")?.textContent).toBe("+4");
    expect(row.querySelector("[data-room-line]")?.textContent).toBe("6 bots");

    const name = row.querySelector<HTMLElement>("[data-room-name]")!;
    expect(name.textContent).toHaveLength(120);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  });

  it("shows a left-member face for a member whose bot was deleted", async () => {
    using _state = freshState();
    state.rooms = [
      storedRoom("room-left", {
        name: "Old crew",
        members: [
          { handle: "scout", name: "Scout" },
          { handle: "gone", name: "Gone" },
        ],
      }),
    ];
    await using screen = await renderSection();
    const row = screen.container.querySelector<HTMLElement>("[data-room-row]")!;
    expect(row.querySelectorAll("[data-bot-avatar-shape]")).toHaveLength(1);
    expect(row.querySelectorAll("[data-room-left-avatar]")).toHaveLength(1);
    expect(row.querySelector("[data-room-extra]")).toBeNull();
  });
});
