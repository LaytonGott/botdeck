import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ProviderInstanceId, type ModelSelection, type ScopedThreadRef } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { threadEnvironment } from "~/state/threads";
import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotComposer } from "./BotComposer";
import { useBotComposerDrafts } from "./botComposerDrafts";
import type { BotPendingQuestion } from "./useBotPendingRequests";

const state = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const chat = {
    working: false,
    questions: [] as ReadonlyArray<unknown>,
    /** The bot's model, as useBotModel reads it from the bot project. */
    botModel: null as ModelSelection | null,
  };
  let version = 0;
  return {
    chat,
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Changes what the mocked chat hooks return and re-renders their users, like the real atoms. */
    setChat(patch: Partial<typeof chat>) {
      Object.assign(chat, patch);
      version += 1;
      for (const listener of listeners) listener();
    },
    /** Replaces the real image read for a test that holds it open. */
    readImage: null as ((file: File) => Promise<unknown>) | null,
    speechAvailable: true,
    startSpeech: vi.fn(),
    startTurn: vi.fn(),
    interruptTurn: vi.fn(),
    toast: vi.fn(),
    /** The GitHub skills check each send waits for; resolves to the skills it quarantined. */
    checkSkills: vi.fn(),
  };
});

vi.mock(import("../details/skills/GitHubSkillsSection"), () => ({
  useGitHubSkillsCheck: () => state.checkSkills,
  SkillQuarantineNotices: () => null,
}));

vi.mock(import("./useBotChatItems"), async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBotChatItems: () => {
      useSyncExternalStore(state.subscribe, state.version);
      return {
        items: [],
        status: "ready",
        working: state.chat.working,
        hasEarlier: false,
        loadEarlier: () => {},
      };
    },
  };
});
vi.mock(import("./useBotPendingRequests"), async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBotPendingRequests: () => {
      useSyncExternalStore(state.subscribe, state.version);
      return { questions: state.chat.questions } as never;
    },
  };
});
vi.mock(import("~/speech/useTextFieldSpeech"), () => ({
  useTextFieldSpeech: () =>
    ({
      available: state.speechAvailable,
      state: { phase: "idle" },
      preview: null,
      freezesEditor: false,
      start: state.startSpeech,
      submitAfterDictation: (submit: (text: string) => void) => submit(""),
    }) as never,
  TextFieldSpeechControls: () => <></>,
}));
vi.mock(import("./botComposerSend"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    readImageAttachment: ((file: File) =>
      state.readImage ? state.readImage(file) : actual.readImageAttachment(file)) as never,
  };
});
vi.mock(import("./useBotModel"), async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBotModel: () => {
      useSyncExternalStore(state.subscribe, state.version);
      return state.chat.botModel;
    },
  };
});
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: ((command: unknown) =>
    command === threadEnvironment.startTurn ? state.startTurn : state.interruptTurn) as never,
}));
vi.mock(import("~/components/ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: state.toast } as never };
});

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.1";
const SCOUT = makeBot({ name: "Scout" });
const INBOX = makeBot({ handle: "inbox", name: "Inbox" });
const SCOUT_REF = SCOUT.chatRef as ScopedThreadRef;
const INBOX_REF = INBOX.chatRef as ScopedThreadRef;
const SCOUT_KEY = scopedThreadKey(SCOUT_REF);
/** The bot's model: Claude Opus 5.5 on High, while its chat may run another model. */
const BOT_MODEL = createModelSelection(ProviderInstanceId.make("claudeAgent"), "claude-opus-5-5", [
  { id: "effort", value: "high" },
]);

function chatFrame(bot: Bot) {
  const accent = botAccent(bot.manifest);
  return (
    <div className={cn(BOTS_THEME.chatSurface, "h-dvh text-foreground")}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-2 py-6")}>
          <div className={cn(BOTS_THEME.bubble, BOTS_THEME.bubbleUser, accent.bubble)}>
            Can you find a logo idea for the newsletter?
          </div>
          <div className={cn(BOTS_THEME.bubble, BOTS_THEME.bubbleBot)}>
            Here are three directions. Send me the ones you like and I will refine them.
          </div>
        </div>
      </div>
      <BotComposer bot={bot} chatRef={bot.chatRef as ScopedThreadRef} />
    </div>
  );
}

async function renderComposer(width = 1280, bot = SCOUT) {
  await page.viewport(width, width === 390 ? 844 : 720);
  return render(chatFrame(bot));
}

async function png(name: string, color: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, 64, 64);
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((result) => resolve(result!), "image/png"),
  );
  return new File([blob], name, { type: "image/png" });
}

function pickFiles(container: HTMLElement, files: ReadonlyArray<File>) {
  const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function field(screen: { getByRole: typeof page.getByRole }) {
  return screen.getByRole("textbox");
}

async function screenshotBothThemes(name: string, width: number) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      expect(root.scrollWidth).toBe(width);
      // Theme colors transition; a capture mid-way shows neither theme.
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${width}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** Alpha of a computed CSS color (`rgb(...)`, `rgba(...)`, `oklch(... / a)` or `color(... / a)`). */
function colorAlpha(color: string): number {
  if (color === "transparent") return 0;
  const slash = /\/\s*([\d.]+%?)\s*\)$/.exec(color);
  if (slash) return slash[1]!.endsWith("%") ? Number.parseFloat(slash[1]!) / 100 : Number(slash[1]);
  const rgba = /^rgba\([^)]*,\s*([\d.]+)\)$/.exec(color);
  return rgba ? Number(rgba[1]) : 1;
}

function setup() {
  state.setChat({ working: false, questions: [] });
  state.speechAvailable = true;
  state.readImage = null;
  state.startSpeech.mockReset();
  state.startTurn.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.interruptTurn.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.toast.mockReset();
  state.checkSkills.mockReset().mockResolvedValue({ quarantined: [], live: [] });
  useBotComposerDrafts.setState({ drafts: {} });
  state.setChat({ botModel: BOT_MODEL });
}

describe("BotComposer", () => {
  it("asks for a message to the bot, or a reply while a question is pending", async () => {
    setup();
    await using screen = await renderComposer();
    await expect.element(field(screen)).toHaveAttribute("placeholder", "Message Scout…");

    state.setChat({ questions: [{ questionId: "q1" } as Partial<BotPendingQuestion>] });
    await expect
      .element(field(screen))
      .toHaveAttribute("placeholder", "Answer above, or type a reply…");
  });

  it("sends trimmed text once on Enter, adds a newline on Shift+Enter and clears on success", async () => {
    setup();
    await using screen = await renderComposer();
    const textbox = field(screen);
    await textbox.click();
    await userEvent.keyboard("  hello");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await userEvent.keyboard("there  ");
    await expect.element(textbox).toHaveValue("  hello\nthere  ");
    expect(state.startTurn).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    await expect.element(textbox).toHaveValue("");
    expect(state.startTurn).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        environmentId: SCOUT_REF.environmentId,
        input: expect.objectContaining({
          threadId: SCOUT_REF.threadId,
          message: expect.objectContaining({ role: "user", text: "hello\nthere", attachments: [] }),
        }),
      }),
    );
    expect(state.startTurn.mock.calls[0]![0].input.modelSelection).toEqual(BOT_MODEL);
  });

  it("checks GitHub skills before the turn starts, and sends even when one was quarantined", async () => {
    setup();
    const order: string[] = [];
    state.checkSkills.mockImplementation(async () => {
      order.push("check");
      return { quarantined: ["pdf"], live: [] };
    });
    state.startTurn.mockImplementation(async () => {
      order.push("send");
      return AsyncResult.success(undefined);
    });
    await using screen = await renderComposer();
    await field(screen).click();
    await userEvent.keyboard("Fill the form{Enter}");

    await vi.waitFor(() => expect(order).toEqual(["check", "send"]));
    expect(state.startTurn.mock.calls[0]![0].input.message.text).toBe("Fill the form");
  });

  it("keeps the draft when a changed skill couldn't be switched off", async () => {
    setup();
    state.checkSkills.mockResolvedValue({ quarantined: [], live: ["pdf"] });
    await using screen = await renderComposer();
    await field(screen).fill("Fill the form");
    await screen.getByRole("button", { name: "Send" }).click();

    await vi.waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", title: "Message not sent" }),
      ),
    );
    expect(state.toast.mock.calls[0]![0].description).toContain("pdf");
    expect(state.startTurn).not.toHaveBeenCalled();
    await expect.element(field(screen)).toHaveValue("Fill the form");
    // Once it is switched off, the same draft goes out.
    state.checkSkills.mockResolvedValue({ quarantined: [], live: [] });
    await screen.getByRole("button", { name: "Send" }).click();
    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(1));
  });

  it("keeps the draft when the GitHub skills check can't run, and sends once it can", async () => {
    for (const failure of ["unreadable record", "thrown"] as const) {
      setup();
      if (failure === "thrown") state.checkSkills.mockRejectedValue(new Error("offline"));
      else state.checkSkills.mockResolvedValue({ quarantined: [], live: [], failed: true });
      await using screen = await renderComposer();
      await field(screen).fill("Hello");
      await screen.getByRole("button", { name: "Send" }).click();

      await vi.waitFor(() =>
        expect(state.toast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "error",
            title: "Message not sent",
            description:
              "Couldn't check this bot's GitHub skills, so the message wasn't sent. Try again.",
          }),
        ),
      );
      expect(state.startTurn).not.toHaveBeenCalled();
      await expect.element(field(screen)).toHaveValue("Hello");
      state.checkSkills.mockReset().mockResolvedValue({ quarantined: [], live: [] });
      await screen.getByRole("button", { name: "Send" }).click();
      await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(1));
    }
  });

  it("keeps the draft and shows the command's message when sending fails", async () => {
    setup();
    state.startTurn.mockResolvedValue(
      AsyncResult.failure(Cause.fail(new Error("Connection lost"))),
    );
    await using screen = await renderComposer();
    await field(screen).fill("keep this");
    await screen.getByRole("button", { name: "Send" }).click();

    await vi.waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", description: "Connection lost" }),
      ),
    );
    await expect.element(field(screen)).toHaveValue("keep this");
    expect(useBotComposerDrafts.getState().drafts[SCOUT_KEY]?.text).toBe("keep this");
  });

  it("starts a new draft while sending, and puts the unsent one back ahead of it on failure", async () => {
    setup();
    const image = await png("chart.png", "#22c55e");
    const sends = [
      Promise.withResolvers<unknown>(),
      Promise.withResolvers<unknown>(),
      Promise.withResolvers<unknown>(),
    ];
    for (const send of sends) state.startTurn.mockReturnValueOnce(send.promise);
    await using screen = await renderComposer();
    const textbox = field(screen);
    const attachments = (call: number) =>
      state.startTurn.mock.calls[call]![0].input.message.attachments.map(
        ({ name }: { name: string }) => name,
      );

    pickFiles(screen.container, [image]);
    await expect.element(screen.getByRole("img", { name: "chart.png" })).toBeVisible();
    await textbox.fill("first");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(1));
    expect(attachments(0)).toEqual(["chart.png"]);
    await expect.element(textbox).toHaveValue("");
    await textbox.fill("second");
    sends[0]!.resolve(AsyncResult.success(undefined));
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    expect(useBotComposerDrafts.getState().drafts[SCOUT_KEY]).toEqual({
      text: "second",
      images: [],
    });

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(2));
    expect(attachments(1)).toEqual([]);
    pickFiles(screen.container, [image]);
    await expect.element(screen.getByRole("img", { name: "chart.png" })).toBeVisible();
    await textbox.fill("third");
    sends[1]!.resolve(AsyncResult.failure(Cause.fail(new Error("Connection lost"))));
    await expect.element(textbox).toHaveValue("second\nthird");
    expect(
      useBotComposerDrafts.getState().drafts[SCOUT_KEY]?.images.map(({ name }) => name),
    ).toEqual(["chart.png"]);

    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledTimes(3));
    expect(attachments(2)).toEqual(["chart.png"]);
    sends[2]!.resolve(AsyncResult.success(undefined));
    await expect.element(textbox).toHaveValue("");
  });

  it("sends an image still being read with its caption, and keeps text typed meanwhile", async () => {
    setup();
    const image = await png("late.png", "#a855f7");
    const read = Promise.withResolvers<unknown>();
    const { readImageAttachment } =
      await vi.importActual<typeof import("./botComposerSend")>("./botComposerSend");
    state.readImage = () => read.promise;
    await using screen = await renderComposer();
    await field(screen).fill("look at this");
    pickFiles(screen.container, [image]);
    await userEvent.keyboard("{Enter}");
    await expect.element(field(screen)).toHaveValue("");
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.keyboard("and this later");
    await expect.element(field(screen)).toHaveValue("and this later");
    expect(state.startTurn).not.toHaveBeenCalled();

    read.resolve(await readImageAttachment(image));
    await vi.waitFor(() =>
      expect(state.startTurn).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          input: expect.objectContaining({
            message: expect.objectContaining({
              text: "look at this",
              attachments: [expect.objectContaining({ name: "late.png" })],
            }),
          }),
        }),
      ),
    );
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    await expect.element(field(screen)).toHaveValue("and this later");
    await expect.element(screen.getByRole("img", { name: "late.png" })).not.toBeInTheDocument();
    expect(useBotComposerDrafts.getState().drafts[SCOUT_KEY]).toEqual({
      text: "and this later",
      images: [],
    });
  });

  it("sends the bot's model and effort with every message, so a chat on another model moves to it", async () => {
    setup();
    // The chat was left on GPT while the bot is Claude Opus 5.5.
    const onGpt = makeBot({
      name: "Scout",
      shell: { modelSelection: createModelSelection(ProviderInstanceId.make("codex"), "gpt-5.4") },
    });
    await using screen = await renderComposer(1280, onGpt);
    expect(screen.container.textContent).not.toMatch(/Next message|model/i);

    for (const text of ["first", "second"]) {
      await field(screen).fill(text);
      await userEvent.keyboard("{Enter}");
      await expect.element(field(screen)).toHaveValue("");
    }
    expect(state.startTurn).toHaveBeenCalledTimes(2);
    for (const [call] of state.startTurn.mock.calls) {
      expect(call.input.modelSelection).toEqual(BOT_MODEL);
    }
  });

  it("sends the model the bot has when Enter is pressed", async () => {
    setup();
    await using screen = await renderComposer();
    const sonnet = createModelSelection(
      ProviderInstanceId.make("claudeAgent"),
      "claude-sonnet-5-5",
      [{ id: "effort", value: "low" }],
    );
    state.setChat({ botModel: sonnet });

    await field(screen).fill("hi");
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(state.startTurn).toHaveBeenCalledOnce());
    expect(state.startTurn.mock.calls[0]![0].input.modelSelection).toEqual(sonnet);
  });

  it("sends nothing for a bot without a model yet, keeps the draft and says why", async () => {
    setup();
    state.setChat({ botModel: null });
    await using screen = await renderComposer();

    await field(screen).fill("hi");
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "Message not sent",
          description: expect.stringMatching(/^Pick a model for .+ first\.$/),
        }),
      ),
    );
    expect(state.startTurn).not.toHaveBeenCalled();
    await expect.element(field(screen)).toHaveValue("hi");
  });

  it("adds images from +, removes one with its x and rejects other files", async () => {
    setup();
    await using screen = await renderComposer();
    const input = screen.container.querySelector<HTMLInputElement>("input[type=file]")!;
    expect(input.accept).toBe("image/*");
    expect(input.multiple).toBe(true);
    const openPicker = vi.spyOn(input, "click").mockImplementation(() => {});
    await screen.getByRole("button", { name: "Add images" }).click();
    expect(openPicker).toHaveBeenCalledOnce();

    pickFiles(screen.container, [await png("one.png", "#f97316"), await png("two.png", "#0ea5e9")]);
    await expect.element(screen.getByRole("img", { name: "one.png" })).toBeVisible();
    await expect.element(screen.getByRole("img", { name: "two.png" })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeEnabled();

    await screen.getByRole("button", { name: "Remove one.png" }).click();
    await expect.element(screen.getByRole("img", { name: "one.png" })).not.toBeInTheDocument();
    await expect.element(screen.getByRole("img", { name: "two.png" })).toBeVisible();

    pickFiles(screen.container, [new File(["notes"], "notes.txt", { type: "text/plain" })]);
    await vi.waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", title: "Only images can be added" }),
      ),
    );
    expect(useBotComposerDrafts.getState().drafts[SCOUT_KEY]?.images).toHaveLength(1);
  });

  it("draws + as the same soft circle in light and dark", async () => {
    setup();
    await using screen = await renderComposer();
    const add = screen.getByRole("button", { name: "Add images" }).element();
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    const looks: Array<{ alpha: number; size: string }> = [];
    try {
      for (const dark of [false, true]) {
        root.classList.toggle("dark", dark);
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
        const style = getComputedStyle(add);
        looks.push({ alpha: colorAlpha(style.backgroundColor), size: style.width });
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
    const [light, dark] = looks;
    expect(light!.alpha).toBeGreaterThan(0);
    expect(dark!.alpha).toBe(light!.alpha);
    expect(dark!.size).toBe(light!.size);
    expect(getComputedStyle(add).borderRadius).not.toBe("0px");
  });

  it("shows the mic when empty, Send with content and Stop while the bot works", async () => {
    setup();
    await using screen = await renderComposer();
    const mic = screen.getByRole("button", { name: "Start voice input" });
    await mic.click();
    expect(state.startSpeech).toHaveBeenCalledOnce();
    await expect.element(screen.getByRole("button", { name: "Send" })).not.toBeInTheDocument();

    await field(screen).fill("hi");
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeEnabled();
    await expect.element(mic).not.toBeInTheDocument();

    state.setChat({ working: true });
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeVisible();
    await field(screen).fill("");
    const stop = screen.getByRole("button", { name: "Stop" });
    await stop.click();
    expect(state.interruptTurn).toHaveBeenCalledExactlyOnceWith({
      environmentId: SCOUT_REF.environmentId,
      input: { threadId: SCOUT_REF.threadId },
    });
    expect(state.startTurn).not.toHaveBeenCalled();
  });

  it("shows a disabled Send when speech is unavailable", async () => {
    setup();
    state.speechAvailable = false;
    await using screen = await renderComposer();
    await expect.element(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await expect
      .element(screen.getByRole("button", { name: "Start voice input" }))
      .not.toBeInTheDocument();
  });

  it("keeps the disabled Send in the bot's hue: a white veil in light, a pill-tone veil in dark", async () => {
    setup();
    state.speechAvailable = false;
    const orange = makeBot({
      handle: "sunny",
      name: "Sunny",
      manifest: { avatar: { shape: "circle", color: "orange" } },
    });
    await using screen = await renderComposer(390, orange);
    const send = screen.getByRole("button", { name: "Send" });
    await expect.element(send).toBeDisabled();
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const dark of [false, true]) {
        root.classList.toggle("dark", dark);
        const style = getComputedStyle(send.element());
        expect(style.opacity).toBe("1");
        expect(style.backgroundColor).toBe("rgb(249, 115, 22)");
        expect(style.backgroundImage).toMatch(
          dark
            ? /^linear-gradient\(oklab\(0\.27\d* [^)]*\/ 0\.65\)/
            : /^linear-gradient\(oklab\(0\.99\d* [^)]*\/ 0\.45\)/,
        );
        expect(getComputedStyle(send.element().firstElementChild!).opacity).toBe("0.6");
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
    await screenshotBothThemes("orange-disabled-send", 390);
  });

  it("offers no mention, skill, slash command, mode or model controls", async () => {
    setup();
    await using screen = await renderComposer();
    await field(screen).fill("@ $ /");
    const names = [...screen.container.querySelectorAll("button")].map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(names).toEqual(["Add images", "Send"]);
    for (const role of ["combobox", "listbox", "menu", "option"] as const) {
      await expect.element(page.getByRole(role)).not.toBeInTheDocument();
    }
    await expect
      .element(page.getByRole("button", { name: /model|mode|skill|mention/i }))
      .not.toBeInTheDocument();
  });

  it("keeps each chat's own draft when switching bots", async () => {
    setup();
    await using screen = await renderComposer();
    await field(screen).fill("for scout");
    await screen.rerender(chatFrame(INBOX));
    await expect.element(field(screen)).toHaveValue("");
    await expect.element(field(screen)).toHaveAttribute("placeholder", "Message Inbox…");
    await field(screen).fill("for inbox");
    await screen.rerender(chatFrame(SCOUT));
    await expect.element(field(screen)).toHaveValue("for scout");
    await screen.rerender(chatFrame(INBOX));
    await expect.element(field(screen)).toHaveValue("for inbox");
    expect(scopedThreadKey(INBOX_REF)).not.toBe(SCOUT_KEY);
  });

  it("grows to 8 rows and then scrolls inside, without horizontal scroll at 390 px", async () => {
    setup();
    useBotComposerDrafts.getState().setText(SCOUT_KEY, "word ".repeat(400));
    await using screen = await renderComposer(390);
    const textarea = field(screen).element() as HTMLTextAreaElement;
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight);
    const padding =
      Number.parseFloat(getComputedStyle(textarea).paddingTop) +
      Number.parseFloat(getComputedStyle(textarea).paddingBottom);
    await vi.waitFor(() => expect(textarea.clientHeight).toBe(lineHeight * 8 + padding));
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
    expect(document.documentElement.scrollWidth).toBe(390);
  });

  it.each([1280, 390])("captures the empty, filled and working pill at %i px", async (width) => {
    setup();
    await using screen = await renderComposer(width);
    await expect.element(screen.getByRole("button", { name: "Start voice input" })).toBeVisible();
    await screenshotBothThemes("empty", width);

    await field(screen).fill("Can you compare these two?\nThe left one is the current logo.");
    pickFiles(screen.container, [
      await png("left.png", "#f97316"),
      await png("right.png", "#0ea5e9"),
    ]);
    await expect.element(screen.getByRole("img", { name: "right.png" })).toBeVisible();
    await screenshotBothThemes("draft-images", width);

    useBotComposerDrafts.getState().clear(SCOUT_KEY);
    state.setChat({ working: true });
    await expect.element(screen.getByRole("button", { name: "Stop" })).toBeVisible();
    await screenshotBothThemes("working", width);
  });
});
