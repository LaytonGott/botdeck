import type {
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { RuntimeRequestId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import {
  canSubmit,
  descriptionRepeatsLabel,
  toAnswerDrafts,
  toBotApprovals,
  toBotQuestions,
} from "./botPendingAnswers";

const first = {
  id: "format",
  header: "Format",
  question: "Which format?",
  multiSelect: false,
  options: [
    { label: "Plain text", description: "Simple" },
    { label: "Markdown", description: "Formatted", value: "md" },
  ],
};
const request: ThreadPendingUserInput = {
  requestId: RuntimeRequestId.make("question"),
  responseCapability: "message",
  createdAt: "2026-12-01T00:00:00.000Z",
  dismissible: true,
  questions: [
    first,
    { ...first, id: "extras", required: false, multiSelect: true, allowCustomAnswer: true },
  ],
};

it("keeps provider option values, falls back to labels and applies card defaults", () => {
  const questions = toBotQuestions(request);
  expect(questions).toEqual([
    {
      requestId: request.requestId,
      questionId: "format",
      header: first.header,
      question: first.question,
      options: [{ ...first.options[0], value: "Plain text" }, first.options[1]],
      multiSelect: false,
      allowCustomAnswer: false,
      required: true,
      answerable: true,
    },
    expect.objectContaining({
      questionId: "extras",
      multiSelect: true,
      required: false,
      allowCustomAnswer: true,
      answerable: true,
    }),
  ]);
  expect(
    toBotQuestions({ ...request, responseCapability: "not_resumable" }).map((q) => q.answerable),
  ).toEqual([false, false]);
});

it("exposes the approval summary and whether a decision can be sent", () => {
  const approval: ThreadPendingApproval = {
    requestId: RuntimeRequestId.make("approval"),
    createdAt: request.createdAt,
    requestKind: "command",
    responseCapability: "live",
  };
  const pathId = RuntimeRequestId.make("path");
  expect(
    toBotApprovals([
      { ...approval, detail: "git status" },
      { ...approval, requestId: pathId, responseCapability: "not_resumable" },
    ]),
  ).toEqual([
    { requestId: approval.requestId, kind: "command", detail: "git status", answerable: true },
    { requestId: pathId, kind: "command", detail: null, answerable: false },
  ]);
});

it("keeps multiple selections only for multi-select and gives a single custom answer precedence", () => {
  const questions = toBotQuestions({
    ...request,
    questions: [{ ...first, allowCustomAnswer: true }, request.questions[1]!],
  });
  const values = ["md", "Plain text"];
  expect(
    toAnswerDrafts(questions, { format: { values, custom: " " }, extras: { values } }),
  ).toEqual({
    format: { selectedOptionValues: ["md"] },
    extras: { selectedOptionValues: values },
  });
  expect(
    toAnswerDrafts(questions, { format: { values, custom: "PDF" }, obsolete: { values } }),
  ).toEqual({
    format: { customAnswer: "PDF" },
  });
});

it("requires a selection or allowed nonblank text for each required question", () => {
  const questions = toBotQuestions(request);
  expect(canSubmit(questions, {})).toBe(false);
  expect(canSubmit(questions, { extras: { values: ["md"] } })).toBe(false);
  expect(canSubmit(questions, { format: { values: [], custom: "PDF" } })).toBe(false);
  expect(canSubmit(questions, { format: { values: ["Plain text"] } })).toBe(true);
  const multi = toBotQuestions({ ...request, questions: [{ ...first, multiSelect: true }] });
  expect(canSubmit(multi, { format: { values: ["unknown"] } })).toBe(false);
  const custom = toBotQuestions({ ...request, questions: [{ ...first, allowCustomAnswer: true }] });
  expect(canSubmit(custom, { format: { values: [], custom: "  " } })).toBe(false);
  expect(canSubmit(custom, { format: { values: [], custom: "PDF" } })).toBe(true);
});

it.each([
  ["Strict schemas (Recommended)", " strict schemas (recommended) ", true],
  ["  Keep it ", "KEEP IT", true],
  ["Log out", "`logout`", false],
  ["Log out", "Logout", false],
  ["Log out", "Log out now", false],
  ["Strict schemas", "Strict schemas (Recommended)", false],
  ["Keep it", "Nothing changes.", false],
])("hides the description of %j only when %j repeats it exactly", (label, description, repeats) => {
  expect(descriptionRepeatsLabel({ label, description })).toBe(repeats);
});
