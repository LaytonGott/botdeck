import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import type { MainBotState } from "../empty/useMainBot";
import { BOTS_PATH } from "../entry/botsCommand";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import type { StoredRoom } from "../rooms/roomTypes";
import type { RoomsApi } from "../rooms/useRooms";
import { makeBot } from "../testing/fixtures";
import { RosterColumn } from "./RosterColumn";

const roomsState = vi.hoisted(() => ({
  rooms: [] as ReadonlyArray<StoredRoom>,
  bots: [] as ReadonlyArray<Bot>,
}));
vi.mock(import("../rooms/useRooms"), async (original) => ({
  ...(await original()),
  useRooms: () =>
    ({
      rooms: roomsState.rooms,
      isPending: false,
      createRoom: vi.fn(),
      deleteRoom: vi.fn(),
      updateRoom: vi.fn(),
      refresh: vi.fn(),
    }) satisfies RoomsApi,
}));
vi.mock(import("../useBots"), async (original) => ({
  ...(await original()),
  useBots: () => ({ bots: roomsState.bots, isPending: false, hasFailedReads: false }),
}));

vi.mock(import("./BotRoster"), async (original) => {
  const actual = await original();
  return {
    BotRoster: (props: Parameters<typeof actual.BotRoster>[0]) => (
      <div className="contents" data-testid="bot-roster" data-query={props.query}>
        <actual.BotRoster {...props} />
      </div>
    ),
  };
});

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.2";
const FIRST_RUN_SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.25";
const NAMES = ["Scout", "Ledger", "Inbox", "Quill", "Atlas", "Juniper"];
const SIX_BOTS = NAMES.map((name) => makeBot({ handle: name.toLowerCase(), name }));
const THIRTY_BOTS = Array.from({ length: 30 }, (_, index) =>
  makeBot({ handle: `bot${index}`, name: `Bot ${index + 1}` }),
);

async function renderColumn({
  bots = SIX_BOTS,
  isPending = false,
  mainBot,
  width = 1280,
  height = 720,
}: {
  bots?: ReadonlyArray<Bot>;
  isPending?: boolean;
  mainBot?: MainBotState;
  width?: number;
  height?: number;
} = {}) {
  await page.viewport(width, height);
  return render(
    <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
      <RosterColumn
        bots={bots}
        isPending={isPending}
        hasFailedReads={false}
        selected={bots[0]?.ref ?? null}
        onSelect={() => {}}
        selectedRoomId={null}
        onSelectRoom={() => {}}
        {...(mainBot === undefined ? {} : { mainBot })}
      />
    </aside>,
    { router: BOTS_PATH },
  );
}

const LAUNCH_ROOM: StoredRoom = {
  key: "env-1~project-scout~room-launch",
  host: { environmentId: EnvironmentId.make("env-1"), projectId: ProjectId.make("project-scout") },
  hostCwd: "/home/u/Bots/scout",
  room: {
    id: "room-launch",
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
  },
};

async function screenshotBothThemes(element: Element, name: string, directory = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({ path: `${directory}/${name}-${theme}.png`, element });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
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

describe("RosterColumn", () => {
  it("opens the Bot templates gallery from the sidebar", async () => {
    useBotsScreenStore.setState({ templateGalleryOpen: false });
    await using _screen = await renderColumn();
    await page.getByRole("button", { name: "Bot templates" }).click();
    expect(useBotsScreenStore.getState().templateGalleryOpen).toBe(true);
    useBotsScreenStore.setState({ templateGalleryOpen: false });
  });

  it("lists bots only until the first room, then shows the Rooms section", async () => {
    roomsState.bots = SIX_BOTS;
    roomsState.rooms = [];
    try {
      await using screen = await renderColumn({ width: 1277, height: 736 });
      await expect.element(screen.getByText("Ledger", { exact: true })).toBeVisible();
      await expect.element(page.getByRole("region", { name: "Rooms" })).not.toBeInTheDocument();
      await expect.element(page.getByText("Rooms", { exact: true })).not.toBeInTheDocument();
      await expect.element(page.getByText("No rooms yet")).not.toBeInTheDocument();
      await screenshotBothThemes(screen.container, "roster-zero-rooms-1277", FIRST_RUN_SCREENSHOTS);

      roomsState.rooms = [LAUNCH_ROOM];
      await screen.rerender(
        <aside aria-label="Bots" className={cn(BOTS_THEME.rosterColumn, "h-dvh")}>
          <RosterColumn
            bots={SIX_BOTS}
            isPending={false}
            hasFailedReads={false}
            selected={SIX_BOTS[0]!.ref}
            onSelect={() => {}}
            selectedRoomId={null}
            onSelectRoom={() => {}}
          />
        </aside>,
      );
      await expect.element(page.getByRole("region", { name: "Rooms" })).toBeVisible();
      await expect.element(page.getByRole("button", { name: /^Launch plan/ })).toBeVisible();
      await screenshotBothThemes(screen.container, "roster-one-room-1277", FIRST_RUN_SCREENSHOTS);

      await screen.getByRole("button", { name: "New", exact: true }).click();
      await expect.element(page.getByRole("menuitem", { name: "New room" })).toBeVisible();
      await screenshotBothThemes(document.body, "roster-plus-menu-1277", FIRST_RUN_SCREENSHOTS);
      await page.getByRole("menuitem", { name: "New room" }).click();
      await expect.element(page.getByRole("heading", { name: "New room" })).toBeVisible();
    } finally {
      roomsState.bots = [];
      roomsState.rooms = [];
    }
  });

  it("opens a focused search that feeds BotRoster and closes on Escape", async () => {
    await using screen = await renderColumn();
    const toggle = screen.getByRole("button", { name: "Search bots" });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(screen.getByRole("searchbox")).not.toBeInTheDocument();

    await toggle.click();
    const field = screen.getByRole("searchbox", { name: "Search bots" });
    await expect.element(field).toHaveFocus();
    await expect.element(field).toHaveAttribute("placeholder", "Search bots");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");

    await userEvent.keyboard("led");
    await expect.element(screen.getByTestId("bot-roster")).toHaveAttribute("data-query", "led");

    await userEvent.keyboard("{Escape}");
    await expect.element(field).not.toBeInTheDocument();
    await expect.element(screen.getByTestId("bot-roster")).toHaveAttribute("data-query", "");
    await expect.element(toggle).toHaveFocus();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");

    await toggle.click();
    await expect.element(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("has no Bots/Code switch: the header holds search, then New Bot", async () => {
    await using screen = await renderColumn();
    const header = screen.container.querySelector("header")!;
    const search = screen.getByRole("button", { name: "Search bots" }).element();
    const newBot = screen.getByRole("button", { name: "New", exact: true }).element();
    await expect.element(screen.getByRole("group", { name: "Mode" })).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "Code" })).not.toBeInTheDocument();
    expect(header.contains(search)).toBe(true);
    expect(header.contains(newBot)).toBe(true);
    expect(search.compareDocumentPosition(newBot) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("navigates to Settings from the footer", async () => {
    await using screen = await renderColumn();
    await screen.getByRole("button", { name: "Settings" }).click();
    await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/settings"));
  });

  it("opens Link apps on the same steps as the Connectors card", async () => {
    await using screen = await renderColumn();
    const column = screen.getByRole("complementary", { name: "Bots" });
    await screen.getByRole("button", { name: "Link apps" }).click();
    const popover = page.getByRole("dialog", { name: "Link apps" });
    await expect.element(popover).toBeVisible();
    await expect.element(popover.getByTestId("connect-apps-hint")).toBeVisible();
    await expect.element(popover.getByText("Open a chat with any bot.")).toBeVisible();
    expect(popover.getByText(/coming soon/).query()).toBeNull();
    await screenshotBothThemes(column.element(), "popover-1280");
  });

  it("scrolls the list of 30 bots while header and footer stay put at 1280 x 720", async () => {
    await using screen = await renderColumn({ bots: THIRTY_BOTS });
    const column = screen.getByRole("complementary", { name: "Bots" });
    await expect.element(screen.getByText("Bot 30")).toBeInTheDocument();
    const header = screen.container.querySelector("header")!;
    const footer = screen.getByRole("button", { name: "Settings" }).element();
    const list = screen.getByRole("navigation").element();
    const headerBefore = header.getBoundingClientRect().toJSON();
    const footerBefore = footer.getBoundingClientRect().toJSON();
    expect(column.element().getBoundingClientRect().height).toBe(720);
    expect(footerBefore.bottom).toBeLessThanOrEqual(720);
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);

    list.scrollTop = 400;
    await vi.waitFor(() => expect(list.scrollTop).toBe(400));
    expect(header.getBoundingClientRect().toJSON()).toEqual(headerBefore);
    expect(footer.getBoundingClientRect().toJSON()).toEqual(footerBefore);
    expect(document.documentElement.scrollTop).toBe(0);
  });

  it("is 288 px wide at 1280 px", async () => {
    await using screen = await renderColumn();
    const column = screen.getByRole("complementary", { name: "Bots" });
    expect(column.element().getBoundingClientRect().width).toBe(288);
    expect(overflowingElements(column.element())).toEqual([]);
    await screenshotBothThemes(column.element(), "six-bots-1280");
    await screen.getByRole("button", { name: "Search bots" }).click();
    await expect.element(screen.getByRole("searchbox")).toHaveFocus();
    expect(overflowingElements(column.element())).toEqual([]);
    await screenshotBothThemes(column.element(), "search-1280");
  });

  it("fills the width at 390 px without horizontal overflow", async () => {
    await using screen = await renderColumn({ width: 390, height: 800 });
    const column = screen.getByRole("complementary", { name: "Bots" });
    expect(column.element().getBoundingClientRect().width).toBe(390);
    expect(overflowingElements(column.element())).toEqual([]);
    expect(document.documentElement.scrollWidth).toBe(390);
    await screenshotBothThemes(column.element(), "six-bots-390");

    await screen.getByRole("button", { name: "Search bots" }).click();
    await expect.element(screen.getByRole("searchbox")).toHaveFocus();
    expect(overflowingElements(column.element())).toEqual([]);
    expect(document.documentElement.scrollWidth).toBe(390);
    await screenshotBothThemes(column.element(), "search-390");

    await userEvent.keyboard("{Escape}");
    await screen.getByRole("button", { name: "Link apps" }).click();
    await expect.element(page.getByRole("dialog", { name: "Link apps" })).toBeVisible();
    expect(document.documentElement.scrollWidth).toBe(390);
    await screenshotBothThemes(column.element(), "popover-390");
  });

  it("shows empty roster text once in a single status region, and only Loading bots… while loading", async () => {
    {
      await using screen = await renderColumn({ bots: [], isPending: true });
      const statuses = screen.getByRole("status").elements();
      expect(statuses).toHaveLength(1);
      expect(statuses[0]!.textContent).toBe("Loading bots…");
      expect(screen.getByText("No bots yet.").query()).toBeNull();
      expect(screen.getByText("Use + to create one.").query()).toBeNull();
    }

    await using screen = await renderColumn({ bots: [], isPending: false });
    const statuses = screen.getByRole("status").elements();
    expect(statuses).toHaveLength(1);
    expect(statuses[0]!.textContent).toContain("No bots yet.");
    expect(statuses[0]!.textContent).toContain("Use + to create one.");
    expect(screen.getByText("No bots yet.").elements()).toHaveLength(1);
    expect(screen.getByText("Use + to create one.").elements()).toHaveLength(1);
  });

  it("shows a one-line error with Try again when Main bot creation fails", async () => {
    const retry = vi.fn();
    await using screen = await renderColumn({
      bots: [],
      isPending: false,
      mainBot: { status: "failed", error: "server offline", retry },
    });
    const column = screen.getByRole("complementary", { name: "Bots" }).element();
    const alert = screen.getByRole("alert");
    await expect.element(alert).toBeVisible();
    await expect.element(alert.getByText("Could not create Main.")).toBeVisible();
    expect(overflowingElements(column)).toEqual([]);

    await alert.getByRole("button", { name: "Try again" }).click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
