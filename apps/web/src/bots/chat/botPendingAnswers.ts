import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import type {
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";

import type {
  BotPendingApproval,
  BotPendingQuestion,
  BotQuestionOption,
  BotQuestionPick,
} from "./useBotPendingRequests";

/** True only when the description is the label again, ignoring outer whitespace and case. */
export function descriptionRepeatsLabel({
  label,
  description,
}: Pick<BotQuestionOption, "label" | "description">): boolean {
  return description.trim().toLowerCase() === label.trim().toLowerCase();
}

export function toBotQuestions(
  request: ThreadPendingUserInput,
  canOperate = true,
): BotPendingQuestion[] {
  return request.questions.map((question) => {
    const options = question.options.map(({ label, description, value }) => ({
      label,
      description,
      value: value ?? label,
    }));
    const textOnly =
      options.length === 0 ||
      new Set(options.map((option) => option.value)).size !== options.length;
    return {
      requestId: request.requestId,
      questionId: question.id,
      header: question.header,
      question: question.question,
      options: textOnly ? [] : options,
      multiSelect: question.multiSelect ?? false,
      allowCustomAnswer: textOnly || (question.allowCustomAnswer ?? false),
      required: question.required ?? true,
      answerable: canOperate && request.responseCapability !== "not_resumable",
    };
  });
}

export function toBotApprovals(
  approvals: ReadonlyArray<ThreadPendingApproval>,
  canOperate = true,
): BotPendingApproval[] {
  return approvals.map((approval) => ({
    requestId: approval.requestId,
    kind: approval.requestKind,
    detail: approval.detail ?? approval.reason ?? null,
    answerable: canOperate && approval.responseCapability === "live",
  }));
}

type Picks = Readonly<Record<string, BotQuestionPick>>;

export function toAnswerDrafts(
  questions: ReadonlyArray<BotPendingQuestion>,
  picks: Picks,
): Record<string, PendingUserInputDraftAnswer> {
  const entries: Array<[string, PendingUserInputDraftAnswer]> = [];
  for (const question of questions) {
    if (!Object.hasOwn(picks, question.questionId)) continue;
    const pick = picks[question.questionId]!;
    const customAnswer =
      question.allowCustomAnswer && pick.custom?.trim() ? pick.custom : undefined;
    const values = question.multiSelect ? pick.values : pick.values.slice(0, 1);
    entries.push([
      question.questionId,
      {
        ...(customAnswer !== undefined && { customAnswer }),
        ...((question.multiSelect || customAnswer === undefined) && {
          selectedOptionValues: values,
        }),
      },
    ]);
  }
  return Object.fromEntries(entries);
}

export function canSubmit(questions: ReadonlyArray<BotPendingQuestion>, picks: Picks): boolean {
  return questions.every((question) => {
    if (!question.required) return true;
    if (!Object.hasOwn(picks, question.questionId)) return false;
    const pick = picks[question.questionId]!;
    if (question.allowCustomAnswer && pick.custom?.trim()) return true;
    return question.options.some(({ value }) =>
      question.multiSelect ? pick.values.includes(value) : pick.values[0] === value,
    );
  });
}
