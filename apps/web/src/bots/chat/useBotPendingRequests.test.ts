import { RegistryContext } from "@effect/atom-react";
import type {
  PendingThreadRequests,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { RuntimeRequestId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import { useEnvironmentScope } from "~/state/session";
import { environmentThreadDetails } from "~/state/threads";
import { makeBot } from "../testing/fixtures";
import { useBotPendingRequests, type BotPendingRequestsState } from "./useBotPendingRequests";

const { respondToUserInput, respondToApproval } = vi.hoisted(() => ({
  respondToUserInput: vi.fn(),
  respondToApproval: vi.fn(),
}));
vi.mock("~/state/threads", () => ({
  environmentThreadDetails: { pendingRequestsAtom: vi.fn() },
  threadEnvironment: { respondToUserInput, respondToApproval },
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: (command: unknown) => command }));
vi.mock("~/state/session", () => ({ useEnvironmentScope: vi.fn() }));

const oldest: ThreadPendingUserInput = {
  requestId: RuntimeRequestId.make("first"),
  responseCapability: "message",
  createdAt: "2026-12-01T00:00:00.000Z",
  dismissible: true,
  questions: [
    {
      id: "format",
      header: "Format",
      question: "Which format?",
      multiSelect: false,
      options: [{ label: "Markdown", description: "Formatted", value: "md" }],
    },
  ],
};
const newer = {
  ...oldest,
  requestId: RuntimeRequestId.make("second"),
  createdAt: "2026-12-02T00:00:00.000Z",
};
const approvalId = RuntimeRequestId.make("approval");
const requests: PendingThreadRequests = {
  userInputs: [newer, oldest],
  approvals: [
    {
      requestId: approvalId,
      responseCapability: "live",
      requestKind: "command",
      createdAt: oldest.createdAt,
    },
  ],
};
const picks = { format: { values: ["md"] } };

function setup() {
  const ref = makeBot({ environmentId: "remote" }).chatRef!;
  const registry = AtomRegistry.make();
  const pending = Atom.make<PendingThreadRequests | null>(requests);
  vi.mocked(environmentThreadDetails.pendingRequestsAtom).mockReturnValue(pending);
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  respondToUserInput.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  respondToApproval.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  function read(): BotPendingRequestsState {
    let state: BotPendingRequestsState | null = null;
    function Probe() {
      state = useBotPendingRequests(ref);
      return null;
    }
    renderToStaticMarkup(
      createElement(RegistryContext.Provider, { value: registry }, createElement(Probe)),
    );
    if (!state) throw new Error("Pending requests hook did not render");
    return state;
  }
  return {
    ref,
    read,
    setRequests: (value: PendingThreadRequests | null) => registry.set(pending, value),
    [Symbol.dispose]: () => registry.dispose(),
  };
}

it("shows only the oldest input and advances when the pending requests change", async () => {
  using hook = setup();
  const state = hook.read();
  expect(environmentThreadDetails.pendingRequestsAtom).toHaveBeenCalledWith(hook.ref);
  expect(state.questions.map((q) => q.requestId)).toEqual([oldest.requestId]);
  expect(state.approvals.map((a) => a.requestId)).toEqual([approvalId]);
  expect(await state.answer(newer.requestId, picks)).toBe(false);
  expect(await state.answer(oldest.requestId, {})).toBe(false);
  expect(await state.answer(oldest.requestId, { format: { values: ["unknown"] } })).toBe(false);
  expect(respondToUserInput).not.toHaveBeenCalled();
  hook.setRequests({ ...requests, userInputs: [newer] });
  expect(hook.read().questions.map((q) => q.requestId)).toEqual([newer.requestId]);
  hook.setRequests(null);
  expect(hook.read()).toMatchObject({ questions: [], approvals: [] });
});

it("sends the built answers once and tracks each concurrent response until it settles", async () => {
  using hook = setup();
  const input = Promise.withResolvers<ReturnType<typeof AsyncResult.success>>();
  const approval = Promise.withResolvers<ReturnType<typeof AsyncResult.success>>();
  respondToUserInput.mockReturnValueOnce(input.promise);
  respondToApproval.mockReturnValueOnce(approval.promise);
  const state = hook.read();
  const answering = state.answer(oldest.requestId, picks);
  const deciding = state.decide(approvalId, "accept");
  expect(hook.read().respondingIds).toEqual([oldest.requestId, approvalId]);
  expect(await state.answer(oldest.requestId, picks)).toBe(false);
  expect(respondToUserInput.mock.calls).toEqual([
    [
      {
        environmentId: hook.ref.environmentId,
        input: {
          threadId: hook.ref.threadId,
          requestId: oldest.requestId,
          answers: { format: "md" },
        },
      },
    ],
  ]);
  input.resolve(AsyncResult.success(undefined));
  expect(await answering).toBe(true);
  expect(hook.read().respondingIds).toEqual([approvalId]);
  approval.resolve(AsyncResult.success(undefined));
  expect(await deciding).toBe(true);
  expect(hook.read().respondingIds).toEqual([]);
});

it("reports a failed decision and clears the error after a successful retry", async () => {
  using hook = setup();
  respondToApproval.mockResolvedValueOnce(
    AsyncResult.failure(Cause.fail(new Error("Provider disconnected"))),
  );
  expect(await hook.read().decide(approvalId, "accept")).toBe(false);
  expect(hook.read()).toMatchObject({ error: "Provider disconnected", respondingIds: [] });
  expect(await hook.read().decide(approvalId, "decline")).toBe(true);
  expect(hook.read().error).toBeNull();
  expect(respondToApproval.mock.calls).toEqual(
    ["accept", "decline"].map((decision) => [
      {
        environmentId: hook.ref.environmentId,
        input: { threadId: hook.ref.threadId, requestId: approvalId, decision },
      },
    ]),
  );
});

it("keeps questions and approvals read-only when the client cannot operate the thread", async () => {
  using hook = setup();
  vi.mocked(useEnvironmentScope).mockReturnValue(false);
  const state = hook.read();
  expect(state.questions[0]?.answerable).toBe(false);
  expect(state.approvals[0]?.answerable).toBe(false);
  expect(await state.answer(oldest.requestId, picks)).toBe(false);
  expect(await state.decide(approvalId, "accept")).toBe(false);
  expect(respondToUserInput).not.toHaveBeenCalled();
  expect(respondToApproval).not.toHaveBeenCalled();
});
