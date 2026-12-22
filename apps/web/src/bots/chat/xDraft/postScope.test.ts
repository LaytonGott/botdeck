import { MessageId, ProviderInstanceId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { buildBotMessageInput } from "../botComposerSend";
import { expect, it, vi } from "vite-plus/test";
import { makeBot } from "../../testing/fixtures";
import { postRef, legacyPostRef, postTurn, postMessage } from "./postScope";

vi.mock("~/i18n/messages", () => ({ m: () => "Translated title" }));

it("translates the thread title while keeping the writer prefix readable by both parsers", () => {
  const bot = makeBot();
  const chatRef = postRef(bot, { account: "team", batch: "launch" });
  const turn = buildBotMessageInput(
    chatRef,
    { text: "Shorter", images: [] },
    { messageId: MessageId.make("edit"), createdAt: "2026-12-18T00:00:00Z" },
    createModelSelection(ProviderInstanceId.make("codex"), "gpt-test"),
  )!;
  const { input } = postTurn(turn, { bot, chatRef, run: "team/launch-a1", existing: false });
  expect(input.bootstrap?.createThread?.title).toBe("Translated title");
  expect(input.message.text).toBe("X post chat [team/launch-a1]\nShorter");
  expect(postMessage(input.message.text)).toBe("Shorter");
});

it("separates hyphenated posts and only reopens the matching legacy chat", () => {
  const bot = makeBot();
  const first = { account: "team", batch: "us-launch" };
  const second = { account: "team-us", batch: "launch" };
  expect(postRef(bot, first)).not.toEqual(postRef(bot, second));
  const old = legacyPostRef(bot, first);
  expect(old.threadId).toBe(`xpost-${bot.ref.projectId}-team-us-launch`);
  const saved = { title: "X · team/us-launch", projectId: bot.ref.projectId };
  expect(postRef(bot, first, saved)).toEqual(old);
  expect(postRef(bot, second, saved)).toEqual(postRef(bot, second));
  expect(postRef(bot, first, { ...saved, title: "Renamed" })).toEqual(postRef(bot, first));
  const simple = { account: "team", batch: "launch" };
  expect(postRef(bot, simple, { ...saved, title: "Renamed" })).toEqual(legacyPostRef(bot, simple));
});
