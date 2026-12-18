import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { settleThemeForScreenshot } from "../screen/settleThemeForScreenshot";
import { makeBot } from "../testing/fixtures";
import { RoomComposer } from "./RoomComposer";
import { ROOM_MAX_MESSAGE_CHARS, type RoomMember } from "./roomTypes";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.13";

type ComposerMember = RoomMember & { readonly bot: Bot };

function member(handle: string, name: string): ComposerMember {
  return { handle, name, bot: makeBot({ handle, name }) };
}

const EDITOR = member("editor", "Editor");
const SCOUT = member("scout", "Scout");

function composerTree(
  props: Partial<{
    members: ReadonlyArray<ComposerMember>;
    running: boolean;
    error: string | null;
  }> & { onSend?: (text: string) => void; onStop?: () => void } = {},
) {
  return (
    <div className={cn(BOTS_THEME.chatSurface, "h-[420px] justify-end")}>
      <RoomComposer
        members={props.members ?? [EDITOR, SCOUT]}
        running={props.running ?? false}
        error={props.error ?? null}
        onSend={props.onSend ?? (() => {})}
        onStop={props.onStop ?? (() => {})}
      />
    </div>
  );
}

async function renderComposer(props: Parameters<typeof composerTree>[0] = {}) {
  await page.viewport(1280, 420);
  return render(composerTree(props));
}

const field = () => page.getByRole("textbox", { name: "Message the room" });
const list = () => page.getByRole("listbox", { name: "Room members" });
const options = () =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((option) =>
    option.textContent?.trim(),
  );
const highlighted = () =>
  document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.textContent?.trim();

/** The alpha of any CSS color, resolved through a canvas. */
function alphaOf(color: string): number {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return context.getImageData(0, 0, 1, 1).data[3]! / 255;
}

describe("RoomComposer", () => {
  it("suggests matching members for @ and Enter inserts the handle", async () => {
    await using _screen = await renderComposer();
    await userEvent.type(field(), "Hi @ed");
    await expect.element(list()).toBeVisible();
    expect(options()).toEqual(["@editorEditor"]);

    await userEvent.keyboard("{Enter}");
    await expect.element(field()).toHaveValue("Hi @editor ");
    await expect.element(list()).not.toBeInTheDocument();
  });

  it("Tab inserts the highlighted handle in place of the typed prefix", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    await userEvent.type(field(), "@ed please");
    // Put the caret right after "@ed".
    await userEvent.keyboard("{ArrowLeft}".repeat(" please".length));
    const textarea = field().element() as HTMLTextAreaElement;
    await expect.element(list()).toBeVisible();

    await userEvent.keyboard("{Tab}");
    await expect.element(field()).toHaveValue("@editor  please");
    expect(textarea.selectionStart).toBe("@editor ".length);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("offers exactly the room members for @ and arrow keys move the highlight", async () => {
    await using _screen = await renderComposer({
      members: [EDITOR, SCOUT, member("user", "You")],
    });
    await userEvent.type(field(), "@");
    await expect.element(list()).toBeVisible();
    expect(options()).toEqual(["@editorEditor", "@scoutScout"]);
    expect(highlighted()).toBe("@editorEditor");

    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(highlighted()).toBe("@scoutScout"));
    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(highlighted()).toBe("@editorEditor"));
    await userEvent.keyboard("{ArrowUp}");
    await vi.waitFor(() => expect(highlighted()).toBe("@scoutScout"));

    await userEvent.keyboard("{Enter}");
    await expect.element(field()).toHaveValue("@scout ");
  });

  it("never offers @user, @everyone or @all", async () => {
    await using _screen = await renderComposer({
      members: [
        member("user", "You"),
        member("everyone", "Everyone"),
        member("all", "All"),
        EDITOR,
      ],
    });
    await userEvent.type(field(), "@");
    await expect.element(list()).toBeVisible();
    expect(options()).toEqual(["@editorEditor"]);
  });

  it("Escape closes the list and Enter then sends", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    await userEvent.type(field(), "ping @sc");
    await expect.element(list()).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(field()).toHaveValue("ping @sc");

    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledWith("ping @sc");
  });

  it("Ctrl+Enter or Cmd+Enter with the list open keeps the draft and never sends", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    await userEvent.type(field(), "Hi @ed");
    await expect.element(list()).toBeVisible();

    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    await expect.element(field()).toHaveValue("Hi @ed");
    await expect.element(list()).toBeVisible();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("matches a non-ASCII display name and inserts the member's handle", async () => {
    await using _screen = await renderComposer({
      members: [EDITOR, member("elodie", "Élodie")],
    });
    await userEvent.type(field(), "Salut @É");
    await expect.element(list()).toBeVisible();
    expect(options()).toEqual(["@elodieÉlodie"]);

    await userEvent.keyboard("{Enter}");
    await expect.element(field()).toHaveValue("Salut @elodie ");
  });

  it("does not open inside an email address", async () => {
    await using _screen = await renderComposer();
    await userEvent.type(field(), "mail a@ed");
    await expect.element(field()).toHaveValue("mail a@ed");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("Shift+Enter adds a newline and Enter sends the trimmed text", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    await userEvent.type(field(), "  first{Shift>}{Enter}{/Shift}second  ");
    await expect.element(field()).toHaveValue("  first\nsecond  ");
    expect(onSend).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledExactlyOnceWith("first\nsecond");
    await expect.element(field()).toHaveValue("");
  });

  it("Enter during IME composition does not send", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    await userEvent.type(field(), "konnichiwa");
    const textarea = field().element() as HTMLTextAreaElement;
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }),
    );
    textarea.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true }),
    );
    expect(onSend).not.toHaveBeenCalled();
    await expect.element(field()).toHaveValue("konnichiwa");
  });

  it("disables Send for whitespace-only text", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    const send = page.getByRole("button", { name: "Send" });
    await expect.element(send).toBeDisabled();
    await userEvent.type(field(), "   ");
    await expect.element(send).toBeDisabled();
    await userEvent.keyboard("{Enter}");
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.type(field(), "go");
    await expect.element(send).toBeEnabled();
  });

  it("while running disables Send, shows the rounds hint and Stop calls onStop", async () => {
    const onSend = vi.fn();
    const onStop = vi.fn();
    await using screen = await renderComposer({ onSend, onStop });
    await expect.element(page.getByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    await expect
      .element(page.getByText("The bots are taking turns (up to 3 rounds)."))
      .not.toBeInTheDocument();

    await screen.rerender(composerTree({ onSend, onStop, running: true }));
    await userEvent.type(field(), "Next idea");
    await expect.element(page.getByRole("button", { name: "Send" })).toBeDisabled();
    await expect
      .element(page.getByText("The bots are taking turns (up to 3 rounds)."))
      .toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(onSend).not.toHaveBeenCalled();
    await expect.element(field()).toHaveValue("Next idea");

    await page.getByRole("button", { name: "Stop" }).click();
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("shows the error", async () => {
    await using _screen = await renderComposer({ error: "Could not save the room." });
    await expect.element(page.getByRole("alert")).toHaveTextContent("Could not save the room.");
  });

  it("refuses more than 2,000 characters", async () => {
    await using _screen = await renderComposer();
    await expect.element(field()).toHaveAttribute("maxlength", String(ROOM_MAX_MESSAGE_CHARS));
    await userEvent.fill(field(), "a".repeat(ROOM_MAX_MESSAGE_CHARS));
    await userEvent.type(field(), "b");
    const textarea = field().element() as HTMLTextAreaElement;
    expect(textarea.value).toHaveLength(ROOM_MAX_MESSAGE_CHARS);
    expect(textarea.value.endsWith("b")).toBe(false);
  });

  it("leaves a near-full draft and its caret alone when the handle would not fit", async () => {
    const onSend = vi.fn();
    await using _screen = await renderComposer({ onSend });
    const draft = `${"a".repeat(ROOM_MAX_MESSAGE_CHARS - 4)} @ed`;
    await userEvent.fill(field(), draft);
    const textarea = field().element() as HTMLTextAreaElement;
    textarea.setSelectionRange(draft.length, draft.length);
    await expect.element(list()).toBeVisible();

    await userEvent.keyboard("{Enter}");
    await expect.element(field()).toHaveValue(draft);
    expect(textarea.selectionStart).toBe(draft.length);
    expect(textarea.selectionEnd).toBe(draft.length);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("shows each suggestion's 20 px avatar before its handle", async () => {
    await using _screen = await renderComposer();
    await userEvent.type(field(), "@");
    await expect.element(list()).toBeVisible();
    const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector("[data-bot-avatar-shape]")).not.toBeNull();
      const avatar = row.firstElementChild!;
      const box = avatar.getBoundingClientRect();
      // The popup may still be finishing its open scale.
      expect(box.width).toBeCloseTo(20, 0);
      expect(box.height).toBeCloseTo(20, 0);
      const handle = [...row.querySelectorAll("span")].find((span) =>
        span.textContent?.startsWith("@"),
      )!;
      expect(box.right).toBeLessThanOrEqual(handle.getBoundingClientRect().left);
    }
  });

  it("marks the highlighted suggestion clearly in dark mode", async () => {
    await using _screen = await renderComposer();
    await userEvent.type(field(), "@");
    await expect.element(list()).toBeVisible();
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      root.classList.toggle("dark", true);
      await settleThemeForScreenshot();
      const active = document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')!;
      const idle = document.querySelector<HTMLElement>('[role="option"][aria-selected="false"]')!;
      expect(alphaOf(getComputedStyle(idle).backgroundColor)).toBe(0);
      // The theme's dark accent is white at 4%: too faint to follow with the arrow keys.
      expect(alphaOf(getComputedStyle(active).backgroundColor)).toBeGreaterThanOrEqual(0.08);
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("takes screenshots with the suggestion list open", async () => {
    await using _screen = await renderComposer({
      members: [EDITOR, SCOUT, member("researcher", "Researcher")],
    });
    await userEvent.type(field(), "Can you two compare notes? @");
    await expect.element(list()).toBeVisible();
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const theme of ["light", "dark"]) {
        root.classList.toggle("dark", theme === "dark");
        await settleThemeForScreenshot();
        await page.screenshot({ path: `${SCREENSHOTS}/room-composer-mentions-1280-${theme}.png` });
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });
});
