import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { buildPendingUserInputAnswers } from "@t3tools/client-runtime/state/pending-user-input";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type ProviderRequestKind,
  type RuntimeRequestId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useContext } from "react";

import { derivePendingUserInputs } from "~/session-logic";
import { formatEnvironmentQueryError } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadDetails, threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { canSubmit, toAnswerDrafts, toBotApprovals, toBotQuestions } from "./botPendingAnswers";

export interface BotQuestionOption {
  readonly label: string;
  readonly description: string;
  readonly value: string;
}

export interface BotPendingQuestion {
  readonly requestId: RuntimeRequestId;
  readonly questionId: string;
  readonly header: string;
  readonly question: string;
  readonly options: ReadonlyArray<BotQuestionOption>;
  readonly multiSelect: boolean;
  readonly allowCustomAnswer: boolean;
  readonly required: boolean;
  readonly answerable: boolean;
}

export interface BotPendingApproval {
  readonly requestId: RuntimeRequestId;
  readonly kind: ProviderRequestKind;
  readonly detail: string | null;
  readonly answerable: boolean;
}

export interface BotQuestionPick {
  readonly values: ReadonlyArray<string>;
  readonly custom?: string;
}

export interface BotPendingRequestsState {
  /** The questions of the oldest pending user-input request. */
  readonly questions: ReadonlyArray<BotPendingQuestion>;
  readonly approvals: ReadonlyArray<BotPendingApproval>;
  readonly respondingIds: ReadonlyArray<RuntimeRequestId>;
  readonly error: string | null;
  answer(
    requestId: RuntimeRequestId,
    picks: Readonly<Record<string, BotQuestionPick>>,
  ): Promise<boolean>;
  decide(requestId: RuntimeRequestId, decision: "accept" | "decline"): Promise<boolean>;
}

const responseStateAtom = Atom.family((key: string) =>
  Atom.make<Pick<BotPendingRequestsState, "respondingIds" | "error">>({
    respondingIds: [],
    error: null,
  }).pipe(Atom.withLabel(`bot-pending-responses:${key}`)),
);

/** @public Used by the shell-10 pending cards. */
export function useBotPendingRequests(chatRef: ScopedThreadRef): BotPendingRequestsState {
  const { environmentId, threadId } = chatRef;
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(chatRef));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const oldest = pending && derivePendingUserInputs(pending.userInputs)[0];
  const questions = oldest ? toBotQuestions(oldest, canOperate) : [];
  const approvals = toBotApprovals(pending?.approvals ?? [], canOperate);
  const respondToInput = useAtomCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const respondToApproval = useAtomCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const registry = useContext(RegistryContext);
  const stateAtom = responseStateAtom(scopedThreadKey(chatRef));
  const state = useAtomValue(stateAtom);

  async function respond(
    requestId: RuntimeRequestId,
    send: () => Promise<AtomCommandResult<unknown, unknown>>,
  ) {
    const current = registry.get(stateAtom);
    if (current.respondingIds.includes(requestId)) return false;
    const release = registry.mount(stateAtom);
    registry.set(stateAtom, { ...current, respondingIds: [...current.respondingIds, requestId] });
    const result = await send();
    registry.update(stateAtom, ({ respondingIds }) => ({
      respondingIds: respondingIds.filter((id) => id !== requestId),
      error: result._tag === "Failure" ? formatEnvironmentQueryError(result.cause) : null,
    }));
    release();
    return result._tag === "Success";
  }

  return {
    questions,
    approvals,
    ...state,
    async answer(requestId, picks) {
      if (
        oldest?.requestId !== requestId ||
        !questions[0]?.answerable ||
        !canSubmit(questions, picks)
      )
        return false;
      const answers = buildPendingUserInputAnswers(
        oldest.questions.map((question, index) => ({
          ...question,
          allowCustomAnswer: questions[index]!.allowCustomAnswer,
        })),
        toAnswerDrafts(questions, picks),
      );
      if (!answers) return false;
      return respond(requestId, () =>
        respondToInput({ environmentId, input: { threadId, requestId, answers } }),
      );
    },
    async decide(requestId, decision) {
      if (!approvals.some((approval) => approval.requestId === requestId && approval.answerable))
        return false;
      return respond(requestId, () =>
        respondToApproval({ environmentId, input: { threadId, requestId, decision } }),
      );
    },
  };
}
