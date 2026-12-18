import { expect, it } from "vite-plus/test";

import { botNeedsYou, type NeedsYouInput, type NeedsYouReason } from "./needsYou.ts";

const chat = { hasPendingApprovals: false, hasPendingUserInput: false, latestUserMessageAt: null };
const latest = {
  text: "Update\r\n  @UsEr, please review.",
  role: "assistant",
  at: "2026-12-01T12:00:00Z",
} as const;

const cases: Array<[string, NeedsYouInput, NeedsYouReason | null]> = [
  [
    "approval before question and mention",
    { chat: { ...chat, hasPendingApprovals: true, hasPendingUserInput: true }, latest },
    "approval",
  ],
  [
    "subagent approval before question",
    {
      chat: { ...chat, hasPendingUserInput: true, pendingSubagentRequest: "approval" },
      latest: null,
    },
    "approval",
  ],
  ["question before mention", { chat: { ...chat, hasPendingUserInput: true }, latest }, "question"],
  [
    "subagent question",
    { chat: { ...chat, pendingSubagentRequest: "user_input" }, latest: null },
    "question",
  ],
  ["indented mixed-case mention", { chat, latest }, "mention"],
  ["end of line", { chat, latest: { ...latest, text: "@user\nNext line" } }, "mention"],
  [
    "whitespace after mention",
    { chat, latest: { ...latest, text: "@user please review" } },
    "mention",
  ],
  ["unicode punctuation", { chat, latest: { ...latest, text: "@user—ready?" } }, "mention"],
  [
    "earlier reply",
    { chat: { ...chat, latestUserMessageAt: "2026-12-01T12:30:00+01:00" }, latest },
    "mention",
  ],
  ["later reply", { chat: { ...chat, latestUserMessageAt: "2026-12-01T12:01:00Z" }, latest }, null],
  ["simultaneous reply", { chat: { ...chat, latestUserMessageAt: latest.at }, latest }, null],
  [
    "undated mention",
    { chat: { ...chat, latestUserMessageAt: latest.at }, latest: { ...latest, at: null } },
    "mention",
  ],
  ["user-authored mention", { chat, latest: { ...latest, role: "user" } }, null],
  ["longer handle", { chat, latest: { ...latest, text: "@username" } }, null],
  ["mid-line mention", { chat, latest: { ...latest, text: "Hello @user" } }, null],
  ["no message", { chat, latest: null }, null],
  ["no chat", { chat: null, latest }, null],
];

it.each(cases)("%s", (_label, input, expected) => {
  expect(botNeedsYou(input)).toBe(expected);
});
