import type { ScopedThreadRef } from "@t3tools/contracts";

import type { Bot } from "../botRoster";
import { BotApprovalCard } from "./BotApprovalCard";
import { BotQuestionCard } from "./BotQuestionCard";
import { type BotPendingQuestion, useBotPendingRequests } from "./useBotPendingRequests";

/** The bot's pending questions and approvals, as cards at the end of the chat. */
export function BotPendingCards({
  bot,
  chatRef,
}: {
  bot: Bot;
  chatRef: ScopedThreadRef;
}): React.ReactElement | null {
  const { questions, approvals, respondingIds, error, answer, decide } =
    useBotPendingRequests(chatRef);
  if (questions.length === 0 && approvals.length === 0) return null;
  const requests = new Map<BotPendingQuestion["requestId"], BotPendingQuestion[]>();
  for (const question of questions) {
    const group = requests.get(question.requestId);
    if (group) group.push(question);
    else requests.set(question.requestId, [question]);
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {approvals.map((approval) => (
        <BotApprovalCard
          key={approval.requestId}
          bot={bot}
          approval={approval}
          responding={respondingIds.includes(approval.requestId)}
          onDecide={(decision) => void decide(approval.requestId, decision)}
        />
      ))}
      {Array.from(requests, ([requestId, requestQuestions]) => (
        <BotQuestionCard
          key={requestId}
          bot={bot}
          chatRef={chatRef}
          questions={requestQuestions}
          responding={respondingIds.includes(requestId)}
          keys={requestId === questions.at(-1)?.requestId}
          onAnswer={(picks) => void answer(requestId, picks)}
        />
      ))}
      {error ? (
        <p role="alert" className="px-1 text-xs wrap-break-word text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
