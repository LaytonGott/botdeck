import { type ModelSelection, ProviderInstanceId, type ScheduledTask } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { threadEnvironment } from "~/state/threads";

import { fakeTimers, render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { makeBot, makeScheduledTask } from "../testing/fixtures";
import { AddRoutineForm } from "./AddRoutineForm";
import { RoutinesCard } from "./RoutinesCard";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-fj71/add-routine";
const ROUTINE = "Every day at 9pm, write a 3-line recap";

const BOT_MODEL = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test", [
  { id: "reasoningEffort", value: "high" },
]);

const state = vi.hoisted(() => ({
  botModel: null as ModelSelection | null,
  startTurn: vi.fn(),
  other: vi.fn(),
  toast: vi.fn(),
  tasksAtom: null as unknown,
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      scheduledTasksLive: (() => state.tasksAtom) as never,
      runScheduledTaskNow: {
        ...actual.serverEnvironment.runScheduledTaskNow,
        permissionAtom: (() => Atom.make(true)) as never,
      },
    },
  };
});
vi.mock(import("../chat/useBotModel"), () => ({ useBotModel: () => state.botModel }));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
}));
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) =>
    command === threadEnvironment.startTurn ? state.startTurn : state.other) as never,
}));
vi.mock(import("~/components/ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: state.toast } as never };
});
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: () => vi.fn(),
}));

const SCOUT = makeBot({
  handle: "scout",
  name: "Scout",
  manifest: { avatar: { shape: "circle", color: "violet" } },
});
const SCOUT_CHAT = SCOUT.chatRef!;
const NO_CHAT = makeBot({ handle: "quiet", name: "Quiet", chat: "none" });
const RECAP = makeScheduledTask({
  title: "recap task",
  prompt: "[Routine: Daily recap] Write a 3-line recap.",
  threadId: SCOUT_CHAT.threadId,
});

function scoped(
  tasks: ReadonlyArray<ScheduledTask> = [],
  botModel: ModelSelection | null = BOT_MODEL,
): Disposable {
  state.botModel = botModel;
  state.startTurn.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.other.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.toast.mockReset();
  state.tasksAtom = Atom.make(AsyncResult.success({ tasks }));
  return { [Symbol.dispose]: () => void (state.tasksAtom = null) };
}

/** The details panel's 320 px column, with its 16 px gutter. */
function column(): HTMLElement {
  const container = document.createElement("div");
  container.className = "h-dvh w-80 bg-background p-4 text-foreground";
  return container;
}

function renderForm(bot: Bot = SCOUT) {
  return render(<AddRoutineForm bot={bot} />, { container: column() });
}

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // Theme colors transition; a capture mid-way shows neither theme.
      const transitions = document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition);
      await Promise.all(transitions.map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("AddRoutineForm", () => {
  it("asks the bot in its chat, then clears the field and confirms", async () => {
    using _state = scoped();
    await using screen = await renderForm();

    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    await expect.element(field).toHaveAttribute("placeholder", "Describe a routine for Scout…");
    await expect
      .element(screen.getByText("Scout sets it up and tells you the next run time."))
      .toBeVisible();
    await field.fill(`  ${ROUTINE}\nplease  `);
    await screen.getByRole("button", { name: "Ask Scout" }).click();

    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(1));
    expect(state.startTurn).toHaveBeenCalledWith({
      environmentId: SCOUT_CHAT.environmentId,
      input: expect.objectContaining({
        threadId: SCOUT_CHAT.threadId,
        message: expect.objectContaining({
          role: "user",
          text: `Set up this routine: ${ROUTINE} please`,
          attachments: [],
        }),
        runtimeMode: "full-access",
        interactionMode: "default",
        dispatchMode: "queue",
        modelSelection: BOT_MODEL,
      }),
    });
    expect(state.startTurn.mock.calls[0]![0].input).not.toHaveProperty("bootstrap");
    await expect.element(field).toHaveValue("");
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("Sent. Scout will confirm in the chat.");
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: "success", title: "Sent to Scout" }),
    );
    await expect.element(screen.getByRole("button", { name: "Ask Scout" })).toBeDisabled();
  });

  it("adds a line on Enter and sends once on Ctrl or Cmd+Enter", async () => {
    using _state = scoped();
    await using screen = await renderForm();

    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    await field.fill("Every day at 9pm");
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("write a recap");
    await expect.element(field).toHaveValue("Every day at 9pm\nwrite a recap");
    expect(state.startTurn).not.toHaveBeenCalled();

    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(1));
    expect(state.startTurn.mock.calls[0]![0].input.message.text).toBe(
      "Set up this routine: Every day at 9pm write a recap",
    );
    await expect.element(field).toHaveValue("");

    await field.fill(ROUTINE);
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(2));
    expect(state.startTurn.mock.calls[1]![0].input.message.text).toBe(
      `Set up this routine: ${ROUTINE}`,
    );
  });

  it("keeps the button disabled for empty or blank text", async () => {
    using _state = scoped();
    await using screen = await renderForm();

    const button = screen.getByRole("button", { name: "Ask Scout" });
    await expect.element(button).toBeDisabled();
    // Empty, it is a quiet circle rather than a washed-out solid accent.
    await expect.element(button).toHaveClass("bg-secondary");
    await expect.element(button).not.toHaveClass("bg-primary");
    await screen.getByRole("textbox", { name: "Ask the bot" }).fill("   \n  ");
    await expect.element(button).toBeDisabled();
    await expect.element(button).toHaveClass("bg-secondary");
    await screen.getByRole("textbox", { name: "Ask the bot" }).fill(ROUTINE);
    await expect.element(button).toBeEnabled();
    await expect.element(button).toHaveClass("bg-primary");
    expect(state.startTurn).not.toHaveBeenCalled();
  });

  it("keeps the button disabled for a bot without a chat", async () => {
    using _state = scoped();
    await using screen = await renderForm(NO_CHAT);

    await expect.element(screen.getByRole("button", { name: "Ask Quiet" })).toBeDisabled();
    await expect.element(screen.getByRole("textbox", { name: "Ask the bot" })).toBeDisabled();
    expect(state.startTurn).not.toHaveBeenCalled();
  });

  it("sends nothing while the bot has no model, keeps the text and says why", async () => {
    using _state = scoped([], null);
    await using screen = await renderForm();

    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    await field.fill(ROUTINE);
    await expect.element(screen.getByText("Pick a model for Scout first.")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Ask Scout" })).toBeDisabled();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(state.startTurn).not.toHaveBeenCalled();
    await expect.element(field).toHaveValue(ROUTINE);
  });

  it("keeps the text and shows the error when the send fails", async () => {
    using _state = scoped();
    state.startTurn.mockResolvedValue(
      AsyncResult.failure(Cause.fail(new Error("Connection lost"))),
    );
    await using screen = await renderForm();

    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    await field.fill(ROUTINE);
    await screen.getByRole("button", { name: "Ask Scout" }).click();

    await expect.element(screen.getByRole("alert")).toHaveTextContent("Connection lost");
    await expect.element(field).toHaveValue(ROUTINE);
    await expect.element(screen.getByRole("button", { name: "Ask Scout" })).toBeEnabled();
    expect(state.toast).not.toHaveBeenCalled();
  });

  it("locks the field and button while sending", async () => {
    using _state = scoped();
    const { promise, resolve } = Promise.withResolvers<unknown>();
    state.startTurn.mockReturnValue(promise);
    await using screen = await renderForm();

    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    await field.fill(ROUTINE);
    await screen.getByRole("button", { name: "Ask Scout" }).click();
    await expect.element(screen.getByRole("button", { name: "Ask Scout" })).toBeDisabled();
    expect(state.startTurn).toHaveBeenCalledTimes(1);

    // An edit made before the answer arrives would be lost when success clears the field.
    await expect.element(field).toHaveAttribute("readonly");
    (field.element() as HTMLTextAreaElement).focus();
    await userEvent.keyboard(" and a second thing");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect.element(field).toHaveValue(ROUTINE);
    expect(state.startTurn).toHaveBeenCalledTimes(1);

    resolve(AsyncResult.success(undefined));
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("Sent. Scout will confirm in the chat.");
    await expect.element(field).not.toHaveAttribute("readonly");
    await expect.element(field).toHaveValue("");
  });

  it("opens from the Routines card's Add in a dialog, which closes once the bot has it", async () => {
    using _state = scoped([RECAP]);
    await using screen = await render(<RoutinesCard bot={SCOUT} />, { container: column() });

    const card = screen.getByRole("region", { name: "Routines" });
    await expect.element(card.getByText("Daily recap", { exact: true })).toBeVisible();
    expect(card.element().querySelector("form[data-routines-footer]")).toBeNull();
    await screen.getByRole("button", { name: "Add a routine" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a routine" });
    await dialog.getByRole("textbox", { name: "Ask the bot" }).fill(ROUTINE);
    await dialog.getByRole("button", { name: "Ask Scout" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(state.startTurn).toHaveBeenCalledTimes(1);
  });

  it("keeps a newer Add open with its draft when an earlier send finishes late", async () => {
    using _state = scoped([RECAP]);
    const first = Promise.withResolvers<unknown>();
    state.startTurn.mockReturnValueOnce(first.promise);
    await using screen = await render(<RoutinesCard bot={SCOUT} />, { container: column() });

    const dialog = page.getByRole("dialog", { name: "Add a routine" });
    await screen.getByRole("button", { name: "Add a routine" }).click();
    await dialog.getByRole("textbox", { name: "Ask the bot" }).fill(ROUTINE);
    await dialog.getByRole("button", { name: "Ask Scout" }).click();
    await expect.element(dialog.getByRole("button", { name: "Ask Scout" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Add a routine" }).click();
    const field = dialog.getByRole("textbox", { name: "Ask the bot" });
    await field.fill("Every Monday at 8am, plan the week");
    first.resolve(AsyncResult.success(undefined));

    await vi.waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: "success", title: "Sent to Scout" }),
      ),
    );
    await expect.element(dialog).toBeVisible();
    await expect.element(field).toHaveValue("Every Monday at 8am, plan the week");
    expect(state.startTurn).toHaveBeenCalledTimes(1);

    await dialog.getByRole("button", { name: "Ask Scout" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(state.startTurn).toHaveBeenCalledTimes(2);
  });

  it("scrolls long text in whole lines inset from the edge, beside the send button", async () => {
    using _state = scoped();
    await page.viewport(320, 420);
    await using screen = await renderForm();
    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    const textarea = field.element() as HTMLTextAreaElement;
    const pill = textarea.closest("form")!.querySelector(":scope > div")!;
    const button = screen.getByRole("button", { name: "Ask Scout" }).element();
    await field.fill(["line one", "line two", "line three", "line four", "line five"].join("\n"));

    const style = getComputedStyle(textarea);
    const lineHeight = Number.parseFloat(style.lineHeight);
    const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    expect(textarea.clientHeight - padding).toBe(3 * lineHeight);
    expect(textarea.scrollHeight - padding).toBe(5 * lineHeight);
    const box = textarea.getBoundingClientRect();
    const edge = pill.getBoundingClientRect();
    // Scrolled lines are clipped at the textarea, well inside the pill's rounded border.
    expect(box.top - edge.top).toBeGreaterThanOrEqual(8);
    expect(edge.bottom - box.bottom).toBeGreaterThanOrEqual(8);
    expect(box.right).toBeLessThanOrEqual(button.getBoundingClientRect().left);
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(edge.right);

    for (const [position, scrollTop] of [
      ["top", 0],
      ["bottom", textarea.scrollHeight],
    ] as const) {
      textarea.scrollTop = scrollTop;
      expect(textarea.scrollTop % lineHeight).toBe(0);
      await page.screenshot({
        path: `../../../../../.t3/screenshots/bot-z5er/routine-multiline-${position}-320.png`,
      });
    }
  });

  it("fits a 320 px column: empty, typing, sending", async () => {
    using _timers = fakeTimers({ now: NOW });
    using _state = scoped([RECAP]);
    const { promise, resolve } = Promise.withResolvers<unknown>();
    state.startTurn.mockReturnValue(promise);
    await page.viewport(320, 420);
    await using screen = await renderForm();

    const form = screen.container.querySelector("form[data-routines-footer]")!;
    const fitsColumn = () => {
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
      expect(form.getBoundingClientRect().right).toBeLessThanOrEqual(320);
    };
    const field = screen.getByRole("textbox", { name: "Ask the bot" });
    const textarea = field.element() as HTMLTextAreaElement;
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight);
    const textLines = () => {
      const style = getComputedStyle(textarea);
      const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
      return Math.round((textarea.clientHeight - padding) / lineHeight);
    };
    fitsColumn();
    expect(textLines()).toBe(1);
    await screenshotBothThemes("empty");

    await field.fill("Every day at 9pm\nwrite a recap");
    expect(textLines()).toBe(2);
    await field.fill(
      `${ROUTINE}, then post it to the team channel with the top three links and a short note on each one.`,
    );
    expect(textLines()).toBe(3);
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
    fitsColumn();
    await screenshotBothThemes("typing");

    await screen.getByRole("button", { name: "Ask Scout" }).click();
    await expect.element(screen.getByRole("button", { name: "Ask Scout" })).toBeDisabled();
    fitsColumn();
    await screenshotBothThemes("sending");
    resolve(AsyncResult.success(undefined));
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("Sent. Scout will confirm in the chat.");
    expect(textLines()).toBe(1);
    await screenshotBothThemes("sent");
  });
});
