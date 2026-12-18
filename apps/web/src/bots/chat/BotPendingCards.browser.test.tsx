import { RuntimeRequestId, type ProviderRequestKind } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { accentButtonClassName } from "../newBot/accentButton";
import { BOT_ACCENT_CLASSES, BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import { BotPendingCards } from "./BotPendingCards";
import type {
  BotPendingApproval,
  BotPendingQuestion,
  BotPendingRequestsState,
} from "./useBotPendingRequests";

const pending = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let version = 0;
  const state = {
    questions: [] as ReadonlyArray<unknown>,
    approvals: [] as ReadonlyArray<unknown>,
    respondingIds: [] as ReadonlyArray<unknown>,
    error: null as string | null,
  };
  return {
    state,
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    answer: vi.fn(async () => true),
    decide: vi.fn(async () => true),
  };
});

vi.mock(import("./useBotPendingRequests"), async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBotPendingRequests: () => {
      useSyncExternalStore(pending.subscribe, pending.version);
      return {
        ...pending.state,
        answer: pending.answer,
        decide: pending.decide,
      } as unknown as BotPendingRequestsState;
    },
  };
});

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.23";
const Z1AV_SCREENSHOTS = "../../../../../.t3/screenshots/bot-z1av";
const RED_BOT = makeBot({
  handle: "scout",
  name: "Scout",
  manifest: { avatar: { shape: "circle", color: "red" } },
});
const BLUE_BOT = makeBot({
  handle: "scout",
  name: "Scout",
  manifest: { avatar: { shape: "circle", color: "blue" } },
});
const PL2R_SCREENSHOTS = "../../../../../.t3/screenshots/bot-pl2r";
const BOT = makeBot({ handle: "scout", name: "Scout" });
const CHAT_REF = BOT.chatRef!;
const QUESTION_ID = RuntimeRequestId.make("question-1");
const UNAVAILABLE_APPROVAL = "This approval can't be answered here.";

const APPROVAL_VARIANTS: ReadonlyArray<{
  kind: ProviderRequestKind;
  detail: string | null;
  title: string;
  decline: string;
  accept: string;
}> = [
  {
    kind: "command",
    detail: "pnpm install --frozen-lockfile",
    title: "Scout wants to run a command",
    decline: "Don't allow",
    accept: "Allow",
  },
  {
    kind: "file-change",
    detail: "src/inbox/rules.ts",
    title: "Scout wants to change files",
    decline: "Don't allow",
    accept: "Allow",
  },
  {
    kind: "file-read",
    detail: null,
    title: "Scout wants to read files",
    decline: "Don't allow",
    accept: "Allow",
  },
  {
    kind: "mcp-elicitation",
    detail: "Connect calendar MCP",
    title: "Scout wants to use a tool",
    decline: "Decline",
    accept: "Approve",
  },
  {
    kind: "permission",
    detail: "Read the shared calendar",
    title: "Scout wants to use a tool",
    decline: "Decline",
    accept: "Approve",
  },
];

function question(overrides: Partial<BotPendingQuestion> = {}): BotPendingQuestion {
  return {
    requestId: QUESTION_ID,
    questionId: "q1",
    header: "Calendar",
    question: "The 4:30 sync is optional. Should I decline it?",
    options: [
      { label: "Decline it", description: "Your day ends at 4:00.", value: "decline" },
      { label: "Keep it", description: "Nothing changes.", value: "keep" },
      { label: "Move it to tomorrow", description: "I will suggest 10:00.", value: "move" },
      { label: "Ask the organizer", description: "I will send a short note.", value: "ask" },
    ],
    multiSelect: false,
    allowCustomAnswer: false,
    required: true,
    answerable: true,
    ...overrides,
  };
}

const MULTI = question({
  questionId: "q-multi",
  header: "Inbox",
  question: "Which folders should I sort today?",
  options: [
    { label: "Receipts", description: "Label and archive.", value: "receipts" },
    { label: "Newsletters", description: "Skim and summarize.", value: "news" },
    { label: "Team updates", description: "Flag anything for you.", value: "team" },
  ],
  multiSelect: true,
  allowCustomAnswer: true,
});

function approval(
  kind: ProviderRequestKind,
  detail: string | null,
  overrides: Partial<BotPendingApproval> = {},
): BotPendingApproval {
  return {
    requestId: RuntimeRequestId.make(`approval-${kind}`),
    kind,
    detail,
    answerable: true,
    ...overrides,
  };
}

function setPending(patch: Partial<typeof pending.state>) {
  Object.assign(pending.state, { questions: [], approvals: [], respondingIds: [], error: null });
  Object.assign(pending.state, patch);
  pending.answer.mockClear();
  pending.decide.mockClear();
}

async function renderCards(patch: Partial<typeof pending.state>, width = 1280, bot = BOT) {
  setPending(patch);
  await page.viewport(width, 800);
  return render(
    <div data-testid="chat-surface" className={cn(BOTS_THEME.chatSurface, "h-auto")}>
      <div className={cn(BOTS_THEME.chatColumn, "flex flex-col py-4")}>
        <BotPendingCards bot={bot} chatRef={CHAT_REF} />
      </div>
    </div>,
  );
}

async function screenshotBothThemes(element: Element, name: string, dir = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({ path: `${dir}/${name}-${theme}.png`, element });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

/** Paints CSS colors over each other, bottom first, and reads the resulting sRGB pixel. */
function paint(...colors: ReadonlyArray<string>): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

function contrast(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const luminance = (rgb: ReadonlyArray<number>) => {
    const [red = 0, green = 0, blue = 0] = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Every background from the page down to `element`, outermost first, for `paint`. */
function backgroundStack(element: Element): string[] {
  const stack: string[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    stack.unshift(getComputedStyle(node).backgroundColor);
  }
  return ["#fff", ...stack];
}

describe("BotPendingCards", () => {
  it("renders nothing while nothing is pending", async () => {
    await using screen = await renderCards({});
    expect(screen.container.querySelector("section")).toBeNull();
    expect(screen.container.textContent).toBe("");
  });

  it("shows a single question with lettered options and answers on tap", async () => {
    await using screen = await renderCards({ questions: [question()] });
    await expect.element(screen.getByText("Calendar")).toBeVisible();
    await expect
      .element(screen.getByText("The 4:30 sync is optional. Should I decline it?"))
      .toBeVisible();
    await expect.element(screen.getByText("I will suggest 10:00.")).toBeVisible();
    const hints = [...screen.container.querySelectorAll("[data-option-hint]")].map(
      (hint) => hint.textContent,
    );
    expect(hints).toEqual(["A", "B", "C", "D"]);

    await screen.getByRole("button", { name: /Keep it/ }).click();
    expect(pending.answer).toHaveBeenCalledTimes(1);
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, { q1: { values: ["keep"] } });
  });

  it("picks an option with its digit key when one question is pending", async () => {
    await using screen = await renderCards({ questions: [question()] });
    await expect.element(screen.getByText("Calendar")).toBeVisible();
    await userEvent.keyboard("3");
    expect(pending.answer).toHaveBeenCalledTimes(1);
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, { q1: { values: ["move"] } });
  });

  it("locks the rows while the answer is being sent", async () => {
    await using screen = await renderCards({
      questions: [question()],
      respondingIds: [QUESTION_ID],
    });
    await expect.element(screen.getByRole("button", { name: /Keep it/ })).toBeDisabled();
    await expect
      .element(screen.getByRole("region", { name: "Question from Scout" }))
      .toHaveAttribute("aria-busy", "true");
  });

  it("toggles multi-select rows and sends once the picks can be submitted", async () => {
    await using screen = await renderCards({ questions: [MULTI] });
    const send = screen.getByRole("button", { name: "Send", exact: true });
    await expect.element(send).toBeDisabled();

    const receipts = screen.getByRole("button", { name: /Receipts/ });
    const team = screen.getByRole("button", { name: /Team updates/ });
    await receipts.click();
    await team.click();
    await expect.element(receipts).toHaveAttribute("aria-pressed", "true");
    await expect.element(send).toBeEnabled();
    await receipts.click();
    await expect.element(receipts).toHaveAttribute("aria-pressed", "false");
    expect(pending.answer).not.toHaveBeenCalled();

    await send.click();
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, { "q-multi": { values: ["team"] } });
  });

  it("opens Other… as an input whose send passes the custom answer", async () => {
    await using screen = await renderCards({
      questions: [question({ allowCustomAnswer: true })],
    });
    await screen.getByRole("button", { name: "Other…" }).click();
    const input = screen.getByRole("textbox", { name: "Your answer" });
    await expect.element(input).toHaveFocus();
    const sendCustom = screen.getByRole("button", { name: "Send your answer" });
    await expect.element(sendCustom).toBeDisabled();

    await userEvent.type(input, "Shorten it to 15 minutes");
    await sendCustom.click();
    expect(pending.answer).toHaveBeenCalledTimes(1);
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, {
      q1: { values: [], custom: "Shorten it to 15 minutes" },
    });
  });

  it("keeps a custom answer and offered options exclusive, both ways", async () => {
    await using screen = await renderCards({ questions: [MULTI] });
    const newsletters = screen.getByRole("button", { name: /Newsletters/ });
    await newsletters.click();
    await screen.getByRole("button", { name: "Other…" }).click();
    await userEvent.type(screen.getByRole("textbox", { name: "Your answer" }), "Travel");
    await expect.element(newsletters).toHaveAttribute("aria-pressed", "false");

    const receipts = screen.getByRole("button", { name: /Receipts/ });
    await receipts.click();
    await expect.element(receipts).toHaveAttribute("aria-pressed", "true");
    await expect
      .element(screen.getByRole("textbox", { name: "Your answer" }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Send", exact: true }).click();
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, {
      "q-multi": { values: ["receipts"] },
    });
  });

  it("drops the typed Other answer when it is closed with Escape", async () => {
    await using screen = await renderCards({ questions: [MULTI] });
    await screen.getByRole("button", { name: "Other…" }).click();
    await userEvent.type(screen.getByRole("textbox", { name: "Your answer" }), "Travel");
    await userEvent.keyboard("{Escape}");
    const send = screen.getByRole("button", { name: "Send", exact: true });
    await expect.element(send).toBeDisabled();

    await screen.getByRole("button", { name: /Team updates/ }).click();
    await send.click();
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, { "q-multi": { values: ["team"] } });
  });

  it("sends with Enter while a picked option row has focus", async () => {
    await using screen = await renderCards({ questions: [MULTI] });
    const receipts = screen.getByRole("button", { name: /Receipts/ });
    await receipts.click();
    await expect.element(receipts).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(pending.answer).toHaveBeenCalledTimes(1);
    expect(pending.answer).toHaveBeenCalledWith(QUESTION_ID, {
      "q-multi": { values: ["receipts"] },
    });
    await expect.element(receipts).toHaveAttribute("aria-pressed", "true");
  });

  it("lets a lone optional question be sent without a pick", async () => {
    await using screen = await renderCards({ questions: [question({ required: false })] });
    const send = screen.getByRole("button", { name: "Send", exact: true });
    await expect.element(send).toBeEnabled();
    await userEvent.keyboard("{Enter}");
    expect(pending.answer).toHaveBeenCalledTimes(1);
    expect(pending.answer).toHaveBeenLastCalledWith(QUESTION_ID, {});
    await send.click();
    expect(pending.answer).toHaveBeenCalledTimes(2);

    await screen.getByRole("button", { name: /Keep it/ }).click();
    expect(pending.answer).toHaveBeenLastCalledWith(QUESTION_ID, { q1: { values: ["keep"] } });
  });

  it("shows an error under the card and keeps the picks", async () => {
    await using screen = await renderCards({
      questions: [MULTI],
      error: "The bot stopped before your answer arrived.",
    });
    await screen.getByRole("button", { name: /Newsletters/ }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("The bot stopped before your answer arrived.");
    await expect
      .element(screen.getByRole("button", { name: /Newsletters/ }))
      .toHaveAttribute("aria-pressed", "true");
  });

  it.each([1280, 390])("routes digits to the focused group at %i px", async (width) => {
    await using screen = await renderCards({ questions: [question(), MULTI] }, width);
    const receipts = screen.getByRole("button", { name: /Receipts/ });
    const newsletters = screen.getByRole("button", { name: /Newsletters/ });
    const keep = screen.getByRole("button", { name: /Keep it/ });
    const move = screen.getByRole("button", { name: /Move it/ });
    await receipts.click();
    await userEvent.keyboard("2");
    await expect.element(newsletters).toHaveAttribute("aria-pressed", "true");
    await expect.element(keep).toHaveAttribute("aria-pressed", "false");

    screen.getByRole("group", { name: question().question }).element().focus();
    await userEvent.keyboard("3");
    await expect.element(move).toHaveAttribute("aria-pressed", "true");
    await expect.element(newsletters).toHaveAttribute("aria-pressed", "true");
    await screenshotBothThemes(screen.container, `focused-group-${width}`);
    await userEvent.keyboard("{Enter}");
    expect(pending.answer).toHaveBeenCalledExactlyOnceWith(QUESTION_ID, {
      q1: { values: ["move"] },
      "q-multi": { values: ["receipts", "news"] },
    });
  });

  it("uses the latest question outside the cards and submits only when ready", async () => {
    await using screen = await renderCards({ questions: [question(), MULTI] });
    await userEvent.keyboard("2{Enter}");
    await expect
      .element(screen.getByRole("button", { name: /Newsletters/ }))
      .toHaveAttribute("aria-pressed", "true");
    await expect
      .element(screen.getByRole("button", { name: /Keep it/ }))
      .toHaveAttribute("aria-pressed", "false");
    expect(pending.answer).not.toHaveBeenCalled();

    const move = screen.getByRole("button", { name: /Move it/ });
    await move.click();
    move.element().blur();
    await userEvent.keyboard("{Enter}");
    expect(pending.answer).toHaveBeenCalledExactlyOnceWith(QUESTION_ID, {
      q1: { values: ["move"] },
      "q-multi": { values: ["news"] },
    });
  });

  it("isolates focused and unfocused shortcuts between requests with the same question id", async () => {
    const second = RuntimeRequestId.make("request-2");
    await using screen = await renderCards({
      questions: [
        question({ multiSelect: true }),
        { ...MULTI, questionId: "q1", requestId: second },
      ],
    });
    await userEvent.keyboard("2{Enter}");
    expect(pending.answer).toHaveBeenCalledExactlyOnceWith(second, { q1: { values: ["news"] } });
    const keep = screen.getByRole("button", { name: /Keep it/ });
    await expect.element(keep).toHaveAttribute("aria-pressed", "false");
    await keep.click();
    await userEvent.keyboard("3{Enter}");
    expect(pending.answer).toHaveBeenCalledTimes(2);
    expect(pending.answer).toHaveBeenLastCalledWith(QUESTION_ID, {
      q1: { values: ["keep", "move"] },
    });
    await expect
      .element(screen.getByRole("button", { name: /Team updates/ }))
      .toHaveAttribute("aria-pressed", "false");
  });

  it("words each approval kind and decides with Allow or Don't allow", async () => {
    const command = approval("command", "pnpm install --frozen-lockfile");
    await using screen = await renderCards({
      approvals: [
        command,
        approval("file-change", "src/inbox/rules.ts"),
        approval("file-read", null),
        approval("mcp-elicitation", null),
      ],
    });
    await expect.element(screen.getByText("Scout wants to run a command")).toBeVisible();
    await expect.element(screen.getByText("Scout wants to change files")).toBeVisible();
    await expect.element(screen.getByText("Scout wants to read files")).toBeVisible();
    await expect.element(screen.getByText("Scout wants to use a tool")).toBeVisible();
    await expect.element(screen.getByText("pnpm install --frozen-lockfile")).toBeVisible();
    await expect.element(screen.getByText(UNAVAILABLE_APPROVAL)).not.toBeInTheDocument();

    const card = screen.getByRole("region", { name: "Scout wants to run a command" });
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    expect(pending.decide).toHaveBeenCalledWith(command.requestId, "accept");
    await card.getByRole("button", { name: "Don't allow" }).click();
    expect(pending.decide).toHaveBeenCalledWith(command.requestId, "decline");
  });

  it("explains unavailable approvals for every variant and disables both buttons", async () => {
    for (const variant of APPROVAL_VARIANTS) {
      await using screen = await renderCards({
        approvals: [approval(variant.kind, variant.detail, { answerable: false })],
      });
      const card = screen.getByRole("region", { name: variant.title });
      await expect.element(card).toBeVisible();
      await expect.element(card).toHaveAttribute("aria-busy", "false");
      const explanation = card.getByText(UNAVAILABLE_APPROVAL);
      await expect.element(explanation).toBeVisible();
      const explanationId = explanation.element().getAttribute("id");
      expect(explanationId).toBeTruthy();

      const decline = card.getByRole("button", { name: variant.decline, exact: true });
      const accept = card.getByRole("button", { name: variant.accept, exact: true });
      await expect.element(decline).toBeDisabled();
      await expect.element(accept).toBeDisabled();
      await expect.element(decline).toHaveAttribute("aria-describedby", explanationId!);
      await expect.element(accept).toHaveAttribute("aria-describedby", explanationId!);
      expect(pending.decide).not.toHaveBeenCalled();
    }
  });

  it("keeps an in-flight live approval busy without showing an unavailable explanation", async () => {
    const command = approval("command", "pnpm install --frozen-lockfile");
    const permission = approval("permission", "Read the shared calendar");
    await using screen = await renderCards({
      approvals: [command, permission],
      respondingIds: [command.requestId, permission.requestId],
    });

    const commandCard = screen.getByRole("region", { name: "Scout wants to run a command" });
    await expect.element(commandCard).toHaveAttribute("aria-busy", "true");
    await expect.element(commandCard.getByRole("button", { name: "Don't allow" })).toBeDisabled();
    await expect
      .element(commandCard.getByRole("button", { name: "Allow", exact: true }))
      .toBeDisabled();

    const permissionCard = screen.getByRole("region", { name: "Scout wants to use a tool" });
    await expect.element(permissionCard).toHaveAttribute("aria-busy", "true");
    await expect.element(permissionCard.getByRole("button", { name: "Decline" })).toBeDisabled();
    await expect.element(permissionCard.getByRole("button", { name: "Approve" })).toBeDisabled();

    await expect.element(screen.getByText(UNAVAILABLE_APPROVAL)).not.toBeInTheDocument();
  });

  it("never scrolls sideways at 390 px for an unavailable approval with a long detail", async () => {
    const long =
      "pnpm run verify --filter=@t3tools/web --reporter=verbose --very-long-unbroken-flag-past-phone-edge";
    await using screen = await renderCards(
      { approvals: [approval("command", long, { answerable: false })] },
      390,
    );
    const card = screen.getByRole("region", { name: "Scout wants to run a command" });
    await expect.element(card.getByText(UNAVAILABLE_APPROVAL)).toBeVisible();
    const element = card.element();
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it("never scrolls sideways at 390 px with five long options", async () => {
    const long = "a-very-long-unbroken-option-name-that-keeps-going-past-the-edge-of-a-phone";
    await using screen = await renderCards(
      {
        questions: [
          question({
            question: `Pick one of these, they are all long on purpose: ${long}`,
            options: Array.from({ length: 5 }, (_, index) => ({
              label: `${index + 1} ${long}`,
              description: `A long description for this option that wraps over several lines ${long}`,
              value: `long-${index}`,
            })),
          }),
        ],
      },
      390,
    );
    const card = screen.getByRole("region", { name: "Question from Scout" });
    await expect.element(card).toBeVisible();
    const element = card.element();
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it.each([1280, 390])(
    "sets the question card, its keys and its text apart in both themes at %i px",
    async (width) => {
      await using screen = await renderCards({ questions: [question()] }, width);
      const card = screen.getByRole("region", { name: "Question from Scout" }).element();
      const chat = screen.getByTestId("chat-surface").element();
      const key = card.querySelector("[data-option-hint]")!;
      const header = screen.getByText("Calendar").element();
      const bubble = document.createElement("p");
      bubble.className = cn(BOTS_THEME.bubble, BOTS_THEME.bubbleBot);
      chat.append(bubble);
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"] as const) {
          root.classList.toggle("dark", theme === "dark");
          const surface = paint(...backgroundStack(card));
          const page = paint(...backgroundStack(chat));
          const edge = paint(...backgroundStack(chat), getComputedStyle(card).borderTopColor);
          const keyFill = paint(...backgroundStack(key));
          const keyEdge = paint(...backgroundStack(card), getComputedStyle(key).borderTopColor);
          const muted = paint(...backgroundStack(card), getComputedStyle(header).color);
          const keyText = paint(...backgroundStack(key), getComputedStyle(key).color);
          expect(contrast(edge, page), `${theme} card edge`).toBeGreaterThanOrEqual(1.1);
          expect(contrast(surface, page), `${theme} card fill`).toBeGreaterThan(1.03);
          expect(
            contrast(keyEdge, surface) >= 1.25 || contrast(keyFill, surface) >= 1.25,
            `${theme} key boundary`,
          ).toBe(true);
          expect(contrast(keyText, keyFill), `${theme} key text`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(muted, surface), `${theme} muted text`).toBeGreaterThanOrEqual(4.5);
          if (theme === "light") {
            expect(contrast(edge, page)).toBeGreaterThan(
              contrast(paint(...backgroundStack(bubble)), page),
            );
          } else {
            expect(paint(...backgroundStack(bubble))).toEqual(surface);
          }
        }
      } finally {
        bubble.remove();
        root.classList.toggle("dark", wasDark);
      }
      await screenshotBothThemes(
        screen.container,
        `question-card-${width}`,
        "../../../../../.t3/screenshots/bot-eoui",
      );
    },
  );

  it.each([1280, 390])(
    "keeps option descriptions readable on hovered, focused and selected rows at %i px",
    async (width) => {
      await using screen = await renderCards({ questions: [MULTI] }, width);
      const row = (name: string) => screen.getByRole("button", { name: new RegExp(name) });
      const description = (name: string) =>
        row(name).element().querySelector("[data-option-description]")!;
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      const measure = async (name: string, state: string) => {
        for (const theme of ["light", "dark"] as const) {
          root.classList.toggle("dark", theme === "dark");
          await Promise.all(document.getAnimations().map((animation) => animation.finished));
          const text = description(name);
          const fill = paint(...backgroundStack(text));
          const ink = paint(...backgroundStack(text), getComputedStyle(text).color);
          expect(contrast(ink, fill), `${theme} ${state}`).toBeGreaterThanOrEqual(4.5);
        }
        root.classList.toggle("dark", wasDark);
      };
      try {
        await row("Receipts").hover();
        await measure("Receipts", "hovered");

        await screen.getByText(MULTI.question, { exact: true }).hover();
        await userEvent.keyboard("{Tab}");
        await expect.element(row("Receipts")).toHaveFocus();
        await userEvent.keyboard("{Tab}");
        await expect.element(row("Newsletters")).toHaveFocus();
        expect(row("Newsletters").element().matches(":focus-visible")).toBe(true);
        await measure("Newsletters", "focused");

        await row("Team updates").click();
        await expect.element(row("Team updates")).toHaveAttribute("aria-pressed", "true");
        await measure("Team updates", "selected and hovered");
        await screen.getByText(MULTI.question, { exact: true }).hover();
        await measure("Team updates", "selected");
      } finally {
        root.classList.toggle("dark", wasDark);
      }
    },
  );

  it.each([1280, 390])("takes design screenshots at %i px", async (width) => {
    {
      await using screen = await renderCards({ questions: [question()] }, width);
      await expect.element(screen.getByText("Calendar")).toBeVisible();
      await screenshotBothThemes(screen.container, `question-4-options-${width}`);
    }
    {
      await using screen = await renderCards({ questions: [MULTI] }, width);
      await screen.getByRole("button", { name: /Newsletters/ }).click();
      await screen.getByRole("button", { name: "Other…" }).click();
      await expect.element(screen.getByRole("textbox", { name: "Your answer" })).toHaveFocus();
      await screenshotBothThemes(screen.container, `question-multi-other-${width}`);
    }
    {
      await using screen = await renderCards(
        { approvals: [approval("command", "pnpm install --frozen-lockfile && pnpm test")] },
        width,
      );
      await expect.element(screen.getByText("Scout wants to run a command")).toBeVisible();
      await screenshotBothThemes(screen.container, `approval-${width}`);
    }
    {
      const responding = approval("file-change", "src/inbox/rules.ts");
      await using screen = await renderCards(
        {
          approvals: [
            approval("command", "pnpm install --frozen-lockfile && pnpm test"),
            responding,
            approval("command", "pnpm install --frozen-lockfile && pnpm test", {
              requestId: RuntimeRequestId.make("approval-command-unavailable"),
              answerable: false,
            }),
            approval("permission", "Read the shared calendar", { answerable: false }),
          ],
          respondingIds: [responding.requestId],
        },
        width,
      );
      await expect.element(screen.getByText("Scout wants to change files")).toBeVisible();
      await screenshotBothThemes(screen.container, `approval-states-${width}`, PL2R_SCREENSHOTS);
    }
  });

  it("keeps a picked row's tint while it is hovered or focused, in both themes", async () => {
    await using screen = await renderCards({ questions: [MULTI] });
    const receipts = screen.getByRole("button", { name: /Receipts/ });
    const newsletters = screen.getByRole("button", { name: /Newsletters/ });
    await receipts.click();
    await expect.element(receipts).toHaveAttribute("aria-pressed", "true");
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    const fills = async () => {
      const fill: Record<string, string> = {};
      for (const theme of ["light", "dark"] as const) {
        root.classList.toggle("dark", theme === "dark");
        fill[theme] = getComputedStyle(receipts.element()).backgroundColor;
      }
      root.classList.toggle("dark", wasDark);
      return fill;
    };
    try {
      await screen.getByText(MULTI.question, { exact: true }).hover();
      const resting = await fills();
      expect(resting.light).not.toBe("rgba(0, 0, 0, 0)");
      await receipts.hover();
      expect(await fills()).toEqual(resting);
      await screen.getByText(MULTI.question, { exact: true }).hover();
      newsletters.element().focus();
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
      await expect.element(receipts).toHaveFocus();
      expect(receipts.element().matches(":focus-visible")).toBe(true);
      expect(await fills()).toEqual(resting);
      // Unpicked rows still get the neutral hover fill.
      const idle = getComputedStyle(newsletters.element()).backgroundColor;
      await newsletters.hover();
      expect(getComputedStyle(newsletters.element()).backgroundColor).not.toBe(idle);
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("offers one submit action on a multi-select card with Other open", async () => {
    await using screen = await renderCards({ questions: [MULTI] });
    await screen.getByRole("button", { name: "Other…" }).click();
    const input = screen.getByRole("textbox", { name: "Your answer" });
    await expect.element(input).toHaveFocus();
    await userEvent.type(input, "Travel");
    const card = screen.getByRole("region", { name: "Question from Scout" }).element();
    const submits = [...card.querySelectorAll("button")].filter((button) =>
      /send/i.test(button.textContent + (button.getAttribute("aria-label") ?? "")),
    );
    expect(submits.map((button) => button.textContent)).toEqual(["Send"]);
    await screen.getByRole("button", { name: "Send", exact: true }).click();
    expect(pending.answer).toHaveBeenCalledExactlyOnceWith(QUESTION_ID, {
      "q-multi": { values: [], custom: "Travel" },
    });
  });

  it("gives picks, Send, Other submit and Allow one bot accent, softened for red", async () => {
    for (const bot of [RED_BOT, BLUE_BOT]) {
      const color = bot === RED_BOT ? "red" : "blue";
      const accent = BOT_ACCENT_CLASSES[color];
      const hasClasses = (element: Element, classes: string) =>
        classes.split(" ").every((name) => element.classList.contains(name));
      {
        await using screen = await renderCards(
          {
            questions: [MULTI],
            approvals: [approval("command", "pnpm install --frozen-lockfile")],
          },
          1280,
          bot,
        );
        const receipts = screen.getByRole("button", { name: /Receipts/ });
        await receipts.click();
        expect(hasClasses(receipts.element(), accent.soft), color).toBe(true);
        const send = screen.getByRole("button", { name: "Send", exact: true }).element();
        const allow = screen.getByRole("button", { name: "Allow", exact: true }).element();
        const decline = screen.getByRole("button", { name: "Don't allow" }).element();
        expect(send.className, color).toBe(accentButtonClassName(accent));
        expect(allow.className, color).toBe(accentButtonClassName(accent));
        expect(hasClasses(allow, accent.solid), color).toBe(color === "blue");
        // Decline keeps its own neutral outline, apart from the accent and from destructive red.
        const declineFill = getComputedStyle(decline).backgroundColor;
        expect(declineFill).not.toBe(getComputedStyle(allow).backgroundColor);
        expect(decline.className).not.toContain("destructive");
      }
      {
        await using screen = await renderCards(
          { questions: [question({ allowCustomAnswer: true })] },
          1280,
          bot,
        );
        await screen.getByRole("button", { name: "Other…" }).click();
        const arrow = screen.getByRole("button", { name: "Send your answer" }).element();
        expect(arrow.className, color).toBe(accentButtonClassName(accent, "icon-pill"));
      }
    }
  });

  it("opens long and multiline commands in full from the keyboard without changing the decision", async () => {
    const long = `pnpm run verify --filter=@t3tools/web ${"--a-very-long-flag ".repeat(12)}--last`;
    const multiline = "cat <<'EOF' > notes.txt\n\tfirst line\u001b[31m\nrm -rf build\u202E\nEOF";
    const longApproval = approval("command", long);
    const multilineApproval = approval("command", multiline, {
      requestId: RuntimeRequestId.make("approval-command-multiline"),
    });
    const short = approval("file-change", "src/inbox/rules.ts");
    await using screen = await renderCards(
      { approvals: [longApproval, multilineApproval, short] },
      390,
    );
    const cards = screen.getByRole("region", { name: "Scout wants to run a command" });
    await expect.element(cards.nth(0)).toBeVisible();
    const shortCard = screen.getByRole("region", { name: "Scout wants to change files" });
    await expect
      .element(shortCard.getByRole("button", { name: "Full details" }))
      .not.toBeInTheDocument();

    for (const [index, item] of [longApproval, multilineApproval].entries()) {
      const card = cards.nth(index);
      const toggle = card.getByRole("button", { name: "Full command" });
      await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
      toggle.element().focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
      const full = card.element().querySelector<HTMLElement>("[data-approval-full-detail]")!;
      expect(toggle.element().getAttribute("aria-controls")).toBe(full.id);
      // The one-line preview steps aside, so the command shows once.
      expect(card.element().querySelector("[data-approval-detail]")).not.toBeVisible();
      await userEvent.keyboard("{Tab}");
      expect(document.activeElement).toBe(full);
      if (item === longApproval) {
        expect(full.textContent).toBe(long);
      } else {
        expect(full.textContent).toBe(
          "cat <<'EOF' > notes.txt\n\u2409first line\u241b[31m\nrm -rf build<U+202E>\nEOF",
        );
        const line = card.element().querySelector("[data-approval-detail]")!;
        expect(line.textContent).not.toMatch(/[\n\t\u001b\u202E]/);
      }
      expect(full.scrollWidth).toBeLessThanOrEqual(full.clientWidth);
      await card.getByRole("button", { name: "Allow", exact: true }).click();
      expect(pending.decide).toHaveBeenLastCalledWith(item.requestId, "accept");
    }
    expect(longApproval.detail).toBe(long);
    expect(multilineApproval.detail).toBe(multiline);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it("shows repeated spaces in a quoted argument as they are, in the line and when expanded", async () => {
    const command = 'cp "quarterly  report.pdf" ~/Archive';
    const short = approval("command", command);
    {
      await using screen = await renderCards({ approvals: [short] });
      const card = screen.getByRole("region", { name: "Scout wants to run a command" });
      const line = card.element().querySelector<HTMLElement>("[data-approval-detail]")!;
      await expect.element(card).toBeVisible();
      // innerText follows CSS white-space, so collapsed spaces would read as one here.
      expect(line.innerText).toBe(command);
      expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
      await expect
        .element(card.getByRole("button", { name: "Full command" }))
        .not.toBeInTheDocument();
    }
    {
      const long = `${command} ${"--keep-going ".repeat(8)}--done`;
      await using screen = await renderCards({ approvals: [approval("command", long)] }, 390);
      const card = screen.getByRole("region", { name: "Scout wants to run a command" });
      const line = card.element().querySelector<HTMLElement>("[data-approval-detail]")!;
      await card.getByRole("button", { name: "Full command" }).click();
      const full = card.element().querySelector<HTMLElement>("[data-approval-full-detail]")!;
      expect(full.innerText).toBe(long);
      expect(line.innerText.startsWith('cp "quarterly  report.pdf"')).toBe(true);
    }
  });

  it("keeps focus on the toggle when a still-cut-off command collapses from the keyboard", async () => {
    const command = `pnpm install ${"--frozen-lockfile ".repeat(6)}--prefer-offline`;
    await using screen = await renderCards({ approvals: [approval("command", command)] }, 390);
    const card = screen.getByRole("region", { name: "Scout wants to run a command" });
    const toggle = card.getByRole("button", { name: "Full command" });
    const line = card.element().querySelector<HTMLElement>("[data-approval-detail]")!;
    await expect.poll(() => line.scrollWidth > line.clientWidth).toBe(true);
    await expect.element(toggle).toBeVisible();

    // The card's own observer came first, so it has seen the hidden preview once this one has.
    const hiddenSeen = new Promise<void>((resolve) => {
      const observer = new ResizeObserver(([entry]) => {
        if (entry?.contentRect.width !== 0) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(line);
    });
    toggle.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    expect(line).not.toBeVisible();
    await hiddenSeen;

    await userEvent.keyboard("{Enter}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(line).toBeVisible();
    await expect.poll(() => line.scrollWidth > line.clientWidth).toBe(true);
    expect(document.activeElement).toBe(toggle.element());
  });

  it("keeps the collapse action when a widened chat no longer cuts the command off", async () => {
    const command = "pnpm run verify --filter=@t3tools/web --watch";
    await using screen = await renderCards({ approvals: [approval("command", command)] }, 390);
    const card = screen.getByRole("region", { name: "Scout wants to run a command" });
    const toggle = card.getByRole("button", { name: "Full command" });
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");

    await page.viewport(1280, 800);
    const line = card.element().querySelector<HTMLElement>("[data-approval-detail]")!;
    await expect.poll(() => line.scrollWidth <= line.clientWidth).toBe(true);
    await expect.element(toggle).toBeVisible();
    await toggle.click();
    await expect.poll(() => card.element().querySelector("[data-approval-full-detail]")).toBeNull();
    await expect.element(line).toBeVisible();
    // Collapsed and fitting, nothing is left to expand.
    await expect.element(toggle).not.toBeInTheDocument();
  });

  it.each([1280, 390])("takes bot-z1av screenshots at %i px", async (width) => {
    for (const bot of [RED_BOT, BLUE_BOT]) {
      const color = bot === RED_BOT ? "red" : "blue";
      await using screen = await renderCards(
        {
          questions: [MULTI],
          approvals: [
            approval(
              "command",
              "cat <<'EOF' > notes.txt\nfirst line\tsecond\nEOF && pnpm install --frozen-lockfile",
            ),
          ],
        },
        width,
        bot,
      );
      await screen.getByRole("button", { name: /Receipts/ }).click();
      await screen.getByRole("button", { name: "Full command" }).click();
      await screen.getByRole("button", { name: /Receipts/ }).hover();
      await screenshotBothThemes(screen.container, `pending-${color}-${width}`, Z1AV_SCREENSHOTS);
    }
  });
});
