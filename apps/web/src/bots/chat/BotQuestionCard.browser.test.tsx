import { RuntimeRequestId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { BOTS_THEME } from "../screen/botsTheme";
import { makeBot } from "../testing/fixtures";
import type { BotChatDetailsItem, BotChatMessageItem } from "./botChatItems";
import { BotMessageBubble } from "./BotMessageBubble";
import { BotApprovalCard } from "./BotApprovalCard";
import { BotQuestionCard } from "./BotQuestionCard";
import { BotWorkDetails } from "./BotWorkDetails";
import type { BotPendingQuestion, BotQuestionOption } from "./useBotPendingRequests";

const SCREENSHOTS = "../../../../../.t3/screenshots/bot-b8c.35";
const QFDS_SCREENSHOTS = "../../../../../.t3/screenshots/bot-qfds";
const REPLACE_HINT = "Typing a custom answer replaces selected options.";
const BOT = makeBot({ handle: "scout", name: "Scout", shell: { hasPendingUserInput: true } });
const CHAT_REF = BOT.chatRef!;
const REQUEST_ID = RuntimeRequestId.make("question-1");
const AT = "2026-12-05T09:00:00.000Z";
const QUESTION_TEXT = "The 4:30 sync is optional. Should I decline it?";

const TWO_OPTIONS: ReadonlyArray<BotQuestionOption> = [
  { label: "Decline it", description: "Your day ends at 4:00.", value: "decline" },
  { label: "Keep it", description: "", value: "keep" },
];

const MULTI_CUSTOM: BotPendingQuestion = question({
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

function question(overrides: Partial<BotPendingQuestion> = {}): BotPendingQuestion {
  return {
    requestId: REQUEST_ID,
    questionId: "q1",
    header: "Calendar",
    question: QUESTION_TEXT,
    options: TWO_OPTIONS,
    multiSelect: false,
    allowCustomAnswer: false,
    required: true,
    answerable: true,
    ...overrides,
  };
}

function Card({
  questions,
  onAnswer,
}: {
  questions: ReadonlyArray<BotPendingQuestion>;
  onAnswer: (picks: unknown) => void;
}) {
  return (
    <BotQuestionCard
      bot={BOT}
      chatRef={CHAT_REF}
      questions={questions}
      responding={false}
      keys
      onAnswer={onAnswer}
    />
  );
}

async function renderCard(
  questions: ReadonlyArray<BotPendingQuestion>,
  width = 1280,
  locale?: string,
) {
  const onAnswer = vi.fn();
  await page.viewport(width, 800);
  const screen = await render(
    <div className={cn(BOTS_THEME.chatColumn, "flex flex-col bg-background py-4")}>
      <Card questions={questions} onAnswer={onAnswer} />
    </div>,
    locale ? { locale } : undefined,
  );
  return Object.assign(screen, { onAnswer });
}

function hints(container: Element) {
  return [...container.querySelectorAll("[data-option-hint]")].map((hint) => hint.textContent);
}

describe("BotQuestionCard", () => {
  it("letters the options A and B and shows the question in bold", async () => {
    await using screen = await renderCard([question()]);
    await expect.element(screen.getByText("Calendar")).toBeVisible();
    expect(hints(screen.container)).toEqual(["A", "B"]);
    const text = screen.getByText(QUESTION_TEXT).element();
    expect(Number(getComputedStyle(text).fontWeight)).toBeGreaterThanOrEqual(600);
    const header = screen.getByText("Calendar").element();
    expect(Number(getComputedStyle(header).fontWeight)).toBeLessThan(600);
  });

  it.each(["b", "2"])("picks the second option with %j while the card has focus", async (key) => {
    await using screen = await renderCard([question()]);
    screen
      .getByRole("button", { name: /Decline it/ })
      .element()
      .focus();
    await userEvent.keyboard(key);
    expect(screen.onAnswer).toHaveBeenCalledExactlyOnceWith({ q1: { values: ["keep"] } });
  });

  it("leaves letter keys alone outside the card but keeps digits working there", async () => {
    await using screen = await renderCard([question()]);
    await expect.element(screen.getByText("Calendar")).toBeVisible();
    await userEvent.keyboard("b");
    expect(screen.onAnswer).not.toHaveBeenCalled();
    await userEvent.keyboard("2");
    expect(screen.onAnswer).toHaveBeenCalledExactlyOnceWith({ q1: { values: ["keep"] } });
  });

  it("activates the focused option with Enter until the card is ready to submit", async () => {
    await using screen = await renderCard([
      question({ multiSelect: true }),
      question({
        questionId: "q2",
        header: "Notes",
        question: "What should I tell the team?",
        options: [],
        allowCustomAnswer: true,
      }),
    ]);
    const first = screen.getByRole("button", { name: /Decline it/ });
    const second = screen.getByRole("button", { name: /Keep it/ });
    const input = screen.getByRole("textbox");
    screen.getByRole("group", { name: QUESTION_TEXT }).element().focus();
    await userEvent.tab();
    await expect.element(first).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(first).toHaveAttribute("aria-pressed", "true");
    await expect.element(second).toHaveAttribute("aria-pressed", "false");
    expect(screen.onAnswer).not.toHaveBeenCalled();

    await userEvent.keyboard(" ");
    await expect.element(first).toHaveAttribute("aria-pressed", "false");
    await userEvent.keyboard("2");
    await expect.element(second).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(input, "2 pm");
    await expect.element(input).toHaveValue("2 pm");
    expect(screen.onAnswer).not.toHaveBeenCalled();
    first.element().focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.onAnswer).toHaveBeenCalledExactlyOnceWith({
      q1: { values: ["keep"] },
      q2: { values: [], custom: "2 pm" },
    });
    await expect.element(first).toHaveAttribute("aria-pressed", "false");
  });

  it("routes letters to the focused group of a multi-question card", async () => {
    await using screen = await renderCard([
      question({ multiSelect: true }),
      question({
        questionId: "q2",
        header: "Inbox",
        question: "Which folders should I sort?",
        multiSelect: true,
        options: [
          { label: "Receipts", description: "", value: "receipts" },
          { label: "Newsletters", description: "", value: "news" },
          { label: "Team updates", description: "", value: "team" },
        ],
      }),
    ]);
    expect(hints(screen.container)).toEqual(["A", "B", "A", "B", "C"]);
    screen.getByRole("group", { name: "Which folders should I sort?" }).element().focus();
    await userEvent.keyboard("c");
    await expect
      .element(screen.getByRole("button", { name: /Team updates/ }))
      .toHaveAttribute("aria-pressed", "true");
    await expect
      .element(screen.getByRole("button", { name: /Keep it/ }))
      .toHaveAttribute("aria-pressed", "false");
    // A letter past the last option does nothing.
    await userEvent.keyboard("z");
    expect(screen.onAnswer).not.toHaveBeenCalled();
  });

  it("rings a focused question group inside the card, clear of its options", async () => {
    await using screen = await renderCard([
      question({ multiSelect: true }),
      question({ questionId: "q2", question: "Which folders should I sort?", multiSelect: true }),
    ]);
    const group = screen.getByRole("group", { name: "Which folders should I sort?" }).element();
    (group as HTMLElement).focus();
    await userEvent.keyboard("a");
    expect(group.matches(":focus-visible")).toBe(true);
    const style = getComputedStyle(group);
    expect(style.outlineStyle).toBe("none");
    expect(style.boxShadow).toContain("inset");
    expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThan(0);
    const card = screen.getByRole("region", { name: "Question from Scout" }).element();
    const box = group.getBoundingClientRect();
    const option = group.querySelector("[data-option-row]")!.getBoundingClientRect();
    // The 2 px ring keeps clear of the option rows and stays inside the card.
    expect(option.left - box.left).toBeGreaterThanOrEqual(4);
    expect(box.right - option.right).toBeGreaterThanOrEqual(4);
    expect(box.left).toBeGreaterThanOrEqual(card.getBoundingClientRect().left);
  });

  it.each([
    ["Strict schemas (Recommended)", " strict schemas (recommended) ", 1],
    ["Log out", "`logout`", 2],
    ["Log out", "Logout", 2],
  ])("shows label %j with description %j as %i line(s)", async (label, description, lines) => {
    await using screen = await renderCard([
      question({
        options: [
          { label, description, value: "first" },
          { label: "Keep it", description: "Nothing changes.", value: "keep" },
        ],
      }),
    ]);
    const row = screen.getByRole("button", { name: new RegExp(label.replace(/[()]/g, "\\$&")) });
    await expect.element(row).toBeVisible();
    const texts = [...row.element().querySelectorAll("span > span")].map((span) =>
      span.textContent?.trim().toLowerCase(),
    );
    expect(texts).toHaveLength(lines);
    expect(texts[0]).toBe(label.toLowerCase());
    if (lines === 2) expect(texts[1]).toBe(description.trim().toLowerCase());
    await expect.element(screen.getByText("Nothing changes.")).toBeVisible();
  });

  it("explains that Other replaces selected options on multi-select before typing clears them", async () => {
    await using screen = await renderCard([MULTI_CUSTOM]);
    const receipts = screen.getByRole("button", { name: /Receipts/ });
    const newsletters = screen.getByRole("button", { name: /Newsletters/ });
    const team = screen.getByRole("button", { name: /Team updates/ });

    await expect.element(screen.getByText(REPLACE_HINT)).not.toBeInTheDocument();
    await receipts.click();
    await newsletters.click();
    await expect.element(receipts).toHaveAttribute("aria-pressed", "true");
    await expect.element(newsletters).toHaveAttribute("aria-pressed", "true");

    await screen.getByRole("button", { name: "Other…" }).click();
    const input = screen.getByRole("textbox", { name: "Your answer" });
    const hint = screen.getByText(REPLACE_HINT);
    await expect.element(input).toHaveFocus();
    await expect.element(hint).toBeVisible();
    expect(input.element().getAttribute("aria-describedby")).toBe(hint.element().id);
    await expect.element(receipts).toHaveAttribute("aria-pressed", "true");
    await expect.element(newsletters).toHaveAttribute("aria-pressed", "true");

    await userEvent.type(input, "Travel");
    await expect.element(receipts).toHaveAttribute("aria-pressed", "false");
    await expect.element(newsletters).toHaveAttribute("aria-pressed", "false");
    // A multi-select card keeps its one Send; Enter in the field submits too.
    await expect
      .element(screen.getByRole("button", { name: "Send your answer" }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(screen.onAnswer).toHaveBeenCalledExactlyOnceWith({
      "q-multi": { values: [], custom: "Travel" },
    });

    await team.click();
    await expect.element(team).toHaveAttribute("aria-pressed", "true");
    await expect.element(input).not.toBeInTheDocument();
    await expect.element(hint).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Send", exact: true }).click();
    expect(screen.onAnswer).toHaveBeenCalledTimes(2);
    expect(screen.onAnswer).toHaveBeenLastCalledWith({ "q-multi": { values: ["team"] } });

    await screen.getByRole("button", { name: "Other…" }).click();
    await expect.element(screen.getByRole("textbox", { name: "Your answer" })).toHaveValue("");
  });

  it("omits the replace hint on single-select and text-only questions", async () => {
    {
      await using screen = await renderCard([question({ allowCustomAnswer: true })]);
      await screen.getByRole("button", { name: "Other…" }).click();
      const input = screen.getByRole("textbox", { name: "Your answer" });
      await expect.element(input).toBeVisible();
      expect(input.element().getAttribute("aria-describedby")).toBeNull();
      await expect.element(screen.getByText(REPLACE_HINT)).not.toBeInTheDocument();
    }
    {
      await using screen = await renderCard([
        question({ multiSelect: true, options: [], allowCustomAnswer: true }),
      ]);
      const input = screen.getByRole("textbox", { name: "Your answer" });
      await expect.element(input).toBeVisible();
      expect(input.element().getAttribute("aria-describedby")).toBeNull();
      await expect.element(screen.getByText(REPLACE_HINT)).not.toBeInTheDocument();
    }
  });

  it("localizes the replace hint when rendered in another locale", async () => {
    await using screen = await renderCard([MULTI_CUSTOM], 1280, "de");
    await screen.getByRole("button", { name: /Receipts/ }).click();
    await screen.getByRole("button", { name: "Andere…" }).click();
    await expect
      .element(screen.getByText("Eine eigene Antwort ersetzt die ausgewählten Optionen."))
      .toBeVisible();
  });

  it.each([1280, 390])(
    "screenshots the multi-select Other replace hint at %i px",
    async (width) => {
      await using screen = await renderCard([MULTI_CUSTOM], width);
      await screen.getByRole("button", { name: /Receipts/ }).click();
      await screen.getByRole("button", { name: /Newsletters/ }).click();
      await screen.getByRole("button", { name: "Other…" }).click();
      await expect.element(screen.getByText(REPLACE_HINT)).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"]) {
          root.classList.toggle("dark", theme === "dark");
          await page.screenshot({
            path: `${QFDS_SCREENSHOTS}/multi-other-hint-${width}-${theme}.png`,
            element: screen.container.firstElementChild!,
          });
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
    },
  );

  it.each([1440, 390])(
    "screenshots a chat with fallback requests and expanded work details at %i px",
    async (width) => {
      const userMessage: BotChatMessageItem = {
        kind: "message",
        id: "m1",
        role: "user",
        source: "you",
        text: "Can you clear my afternoon? I want to leave at 4.",
        at: AT,
        streaming: false,
        attachments: [],
      };
      const botMessage: BotChatMessageItem = {
        ...userMessage,
        id: "m2",
        role: "bot",
        source: "bot",
        text: "Moved the design review to tomorrow at 10:00. One thing is left.",
      };
      const details: BotChatDetailsItem = {
        kind: "details",
        id: "d1",
        at: AT,
        steps: [
          {
            id: "s1",
            kind: "work",
            label: "Read calendar",
            detail: "today",
            tone: "tool",
            status: "done",
            changedFiles: [],
          },
        ],
        filesChanged: ["calendar/afternoon.md"],
        running: true,
        failed: false,
      };
      await page.viewport(width, 900);
      await using screen = await render(
        <div className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-3 bg-background py-6")}>
          <BotMessageBubble item={userMessage} bot={BOT} chatRef={CHAT_REF} cwd="/home/u" />
          <BotMessageBubble item={botMessage} bot={BOT} chatRef={CHAT_REF} cwd="/home/u" />
          <BotWorkDetails item={details} bot={BOT} chatRef={CHAT_REF} />
          <BotApprovalCard
            bot={BOT}
            approval={{
              requestId: RuntimeRequestId.make("approval"),
              kind: "permission",
              detail: "Read the shared calendar",
              answerable: true,
            }}
            responding={false}
            onDecide={() => {}}
          />
          <Card
            questions={[question({ options: [], allowCustomAnswer: true })]}
            onAnswer={() => {}}
          />
        </div>,
      );
      await expect.element(screen.getByText(QUESTION_TEXT)).toBeVisible();
      await expect.element(screen.getByText("Your turn")).toBeVisible();
      await expect.element(screen.getByText("Working…")).not.toBeInTheDocument();
      await screen.getByRole("button", { name: "Your turn" }).click();
      await expect.element(screen.getByText("afternoon.md")).toBeVisible();
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"]) {
          root.classList.toggle("dark", theme === "dark");
          await page.screenshot({
            path: `${SCREENSHOTS}/question-chat-${width}-${theme}.png`,
            element: screen.container.firstElementChild!,
          });
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
    },
  );
});
