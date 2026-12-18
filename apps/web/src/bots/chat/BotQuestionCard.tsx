import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowUpIcon, CheckIcon, PencilIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import type { Bot } from "../botRoster";
import { accentButtonClassName } from "../newBot/accentButton";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { EMPTY_BOT_COMPOSER_DRAFT, useBotComposerDrafts } from "./botComposerDrafts";
import { canSubmit, descriptionRepeatsLabel } from "./botPendingAnswers";
import type {
  BotPendingQuestion,
  BotQuestionOption,
  BotQuestionPick,
} from "./useBotPendingRequests";

type Picks = Readonly<Record<string, BotQuestionPick>>;

const ROW =
  "flex w-full min-w-0 items-start gap-3 rounded-xl px-2.5 py-2 text-left text-(length:--bots-text-body,0.9375rem) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60";
/** Only unpicked rows take the neutral fill, so a picked row keeps its accent tint. */
const ROW_IDLE = "hover:bg-foreground/5 focus-visible:bg-foreground/5";
const HINT = cn(
  "flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-medium tabular-nums",
  BOTS_THEME.optionKey,
);

const OPTION_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * One pending user-input request as tappable choices. A lone single-select question answers on
 * tap; anything else toggles picks and sends with Send. `keys` enables shortcuts outside the card.
 */
export function BotQuestionCard({
  bot,
  chatRef,
  questions,
  responding,
  keys,
  onAnswer,
}: {
  bot: Bot;
  chatRef: ScopedThreadRef;
  questions: ReadonlyArray<BotPendingQuestion>;
  responding: boolean;
  keys: boolean;
  onAnswer: (picks: Picks) => void;
}): React.ReactElement {
  const gt = useGT();
  const idPrefix = useId();
  const [picks, setPicks] = useState<Picks>({});
  const [otherOpen, setOtherOpen] = useState<Readonly<Record<string, boolean>>>({});
  const cardRef = useRef<HTMLElement>(null);
  const accent = botAccent(bot.manifest);
  const answerable = questions.every((question) => question.answerable);
  const immediate = questions.length === 1 && !questions[0]!.multiSelect;
  const showSend = !immediate || !questions[0]!.required;
  const locked = !answerable || responding;
  const ready = canSubmit(questions, picks);

  function submit(next: Picks) {
    if (locked || !canSubmit(questions, next)) return;
    onAnswer(next);
  }

  function pickOption(question: BotPendingQuestion, option: BotQuestionOption) {
    if (locked) return;
    const values = picks[question.questionId]?.values ?? [];
    // An offered option replaces a custom answer, as the answer resolver sends only one of them.
    const pick: BotQuestionPick = {
      values: !question.multiSelect
        ? [option.value]
        : values.includes(option.value)
          ? values.filter((value) => value !== option.value)
          : [...values, option.value],
    };
    setOtherOpen((open) => ({ ...open, [question.questionId]: false }));
    const next = { ...picks, [question.questionId]: pick };
    setPicks(next);
    if (immediate) submit(next);
  }

  function setCustom(question: BotPendingQuestion, custom: string) {
    const values = custom.trim() ? [] : (picks[question.questionId]?.values ?? []);
    setPicks({ ...picks, [question.questionId]: { values, custom } });
  }

  function closeOther(question: BotPendingQuestion) {
    setOtherOpen((open) => ({ ...open, [question.questionId]: false }));
    const values = picks[question.questionId]?.values ?? [];
    setPicks({ ...picks, [question.questionId]: { values } });
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for 1-9, A-Z and Enter on the window, where focus may sit outside the card
  useEffect(() => {
    if (locked) return;
    const chatKey = scopedThreadKey(chatRef);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (isEditable(event.target)) return;
      const inCard = event.target instanceof Node && cardRef.current?.contains(event.target);
      if (!inCard) {
        if (!keys) return;
        if (event.target !== document.body && event.target !== document.documentElement) return;
        const draft = useBotComposerDrafts.getState().drafts[chatKey] ?? EMPTY_BOT_COMPOSER_DRAFT;
        if (draft.text.trim().length > 0 || draft.images.length > 0) return;
      }
      if (event.key === "Enter") {
        const optionRow =
          event.target instanceof HTMLElement && event.target.dataset.optionRow !== undefined;
        // A focused option submits a ready card. Otherwise let the button activate natively.
        if (event.target instanceof HTMLButtonElement && (!optionRow || immediate || !ready))
          return;
        event.preventDefault();
        if (ready) submit(picks);
        return;
      }
      const digit = /^[1-9]$/.test(event.key);
      // Letters only while the card has focus, so they never steal keys from the rest of the page.
      const letter = inCard && /^[a-z]$/i.test(event.key);
      if (!digit && !letter) return;
      const group =
        event.target instanceof HTMLElement
          ? event.target.closest<HTMLElement>("[data-question-id]")
          : null;
      const question = group
        ? questions.find((item) => item.questionId === group.dataset.questionId)
        : questions.at(-1);
      if (!question) return;
      const option =
        question.options[
          digit ? Number(event.key) - 1 : OPTION_LETTERS.indexOf(event.key.toUpperCase())
        ];
      if (!option) return;
      event.preventDefault();
      pickOption(question, option);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <section
      ref={cardRef}
      aria-label={gt`Question from ${{ name: bot.manifest.name }}`}
      aria-busy={responding}
      className={cn(BOTS_THEME.chatCard, "flex min-w-0 flex-col gap-4 p-3 sm:p-4")}
    >
      {questions.map((question) => {
        const pick = picks[question.questionId];
        const custom = pick?.custom ?? "";
        const textOnly = question.options.length === 0;
        const open = textOnly || otherOpen[question.questionId];
        const showReplaceHint = question.multiSelect && !textOnly;
        const replaceHintId = `${idPrefix}-${question.questionId}-other-hint`;
        return (
          <div
            key={question.questionId}
            role="group"
            aria-label={question.question}
            tabIndex={-1}
            data-question-id={question.questionId}
            className="-m-1.5 flex min-w-0 flex-col gap-1.5 rounded-2xl p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <div className="flex min-w-0 flex-col gap-0.5 px-2.5 pt-1">
              {question.header ? (
                <p className="text-xs font-medium wrap-break-word text-muted-foreground">
                  {question.header}
                </p>
              ) : null}
              <p className="text-(length:--bots-text-body,0.9375rem) leading-6 font-semibold wrap-break-word text-foreground">
                {question.question}
              </p>
            </div>
            <ul className="flex min-w-0 flex-col gap-0.5" aria-label={question.question}>
              {question.options.map((option, index) => {
                const picked = question.multiSelect
                  ? (pick?.values.includes(option.value) ?? false)
                  : pick?.values[0] === option.value && !pick.custom?.trim();
                return (
                  <li key={option.value} className="min-w-0">
                    <button
                      type="button"
                      data-option-row
                      disabled={locked}
                      aria-pressed={immediate ? undefined : picked}
                      className={cn(ROW, picked ? accent.soft : ROW_IDLE)}
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true });
                        pickOption(question, option);
                      }}
                    >
                      <span aria-hidden data-option-hint className={HINT}>
                        {OPTION_LETTERS[index] ?? index + 1}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
                        <span className="wrap-break-word text-foreground">{option.label}</span>
                        {option.description && !descriptionRepeatsLabel(option) ? (
                          <span
                            data-option-description
                            className="text-xs wrap-break-word text-foreground/70"
                          >
                            {option.description}
                          </span>
                        ) : null}
                      </span>
                      {picked && responding && immediate ? (
                        <span className={cn("mt-1 shrink-0", accent.text)}>
                          <Spinner size="md" />
                        </span>
                      ) : picked ? (
                        <CheckIcon
                          aria-hidden
                          className={cn("mt-1 size-4 shrink-0", accent.text)}
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })}
              {question.allowCustomAnswer ? (
                <li className="min-w-0">
                  {open ? (
                    <>
                      <form
                        className={cn(
                          "flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-1.5",
                          custom.trim() ? accent.soft : "bg-foreground/5",
                        )}
                        onSubmit={(event) => {
                          event.preventDefault();
                          submit(picks);
                        }}
                      >
                        <span aria-hidden className={HINT}>
                          <PencilIcon className="size-3" />
                        </span>
                        <input
                          autoFocus={!textOnly}
                          type="text"
                          aria-label={gt`Your answer`}
                          aria-describedby={showReplaceHint ? replaceHintId : undefined}
                          placeholder={gt`Type your answer`}
                          disabled={locked}
                          value={custom}
                          className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                          onChange={(event) => setCustom(question, event.target.value)}
                          onKeyDown={(event) => {
                            if (textOnly || event.key !== "Escape") return;
                            event.preventDefault();
                            closeOther(question);
                          }}
                        />
                        {immediate ? (
                          <button
                            type="submit"
                            aria-label={gt`Send your answer`}
                            disabled={locked || !custom.trim() || !ready}
                            className={accentButtonClassName(accent, "icon-pill")}
                          >
                            {responding ? <Spinner aria-hidden /> : <ArrowUpIcon />}
                          </button>
                        ) : null}
                      </form>
                      {showReplaceHint ? (
                        <p
                          id={replaceHintId}
                          className="px-2.5 pt-1 text-xs wrap-break-word text-muted-foreground"
                        >
                          {gt`Typing a custom answer replaces selected options.`}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={locked}
                      className={cn(ROW, ROW_IDLE)}
                      onClick={() =>
                        setOtherOpen((current) => ({ ...current, [question.questionId]: true }))
                      }
                    >
                      <span aria-hidden className={HINT}>
                        <PencilIcon className="size-3" />
                      </span>
                      <span className="min-w-0 flex-1 py-0.5 text-muted-foreground">{gt`Other…`}</span>
                    </button>
                  )}
                </li>
              ) : null}
            </ul>
          </div>
        );
      })}
      {!answerable ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 px-2.5 pb-1 text-xs text-muted-foreground">
          <span>{gt`This question can't be answered here.`}</span>
        </div>
      ) : !showSend ? null : (
        <div className="flex justify-end px-1 pb-1">
          <button
            type="button"
            disabled={locked || !ready}
            className={accentButtonClassName(accent)}
            onClick={() => submit(picks)}
          >
            {responding ? <Spinner aria-hidden /> : null}
            {gt`Send`}
          </button>
        </div>
      )}
    </section>
  );
}
