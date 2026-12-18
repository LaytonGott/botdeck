import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";

import type { Bot } from "../botRoster";
import { botPreviewStore } from "../preview/useBotChatPreviews";
import { makeBot } from "../testing/fixtures";
import type { NeedsYouReason } from "./needsYou";
import { useBotNeedsYou } from "./useBotNeedsYou";

vi.mock("../preview/useBotChatPreviews", () => ({
  botPreviewStore: { subscribe: vi.fn(), getSnapshot: vi.fn() },
}));

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useSyncExternalStore: (subscribe, getSnapshot) =>
      react.useSyncExternalStore(subscribe, getSnapshot, getSnapshot),
  } satisfies typeof react;
});

function expectReason(bot: Bot, reason: NeedsYouReason | null) {
  const observed = vi.fn();
  function Probe() {
    observed(useBotNeedsYou(bot));
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  expect(observed).toHaveBeenCalledWith({ reason });
}

it.each([
  { shell: { hasPendingApprovals: true }, expected: "approval" },
  { shell: { hasPendingUserInput: true }, expected: "question" },
] as const)("reads $expected from the shell before a preview is cached", ({ shell, expected }) => {
  vi.mocked(botPreviewStore.getSnapshot).mockReturnValue(new Map());
  expectReason(makeBot({ shell }), expected);
});

it("reads a mention only from the matching chat and clears it after a reply", () => {
  const bot = makeBot({ environmentId: "remote" });
  const key = scopedThreadKey(bot.chatRef!);
  const preview = {
    role: "assistant",
    text: "Draft ready.\n@user please review.",
    at: null,
  } as const;
  vi.mocked(botPreviewStore.getSnapshot).mockReturnValue(new Map([[key, preview]]));

  expectReason(bot, "mention");
  expectReason(makeBot(), null);
  expectReason(makeBot({ chat: "none" }), null);

  vi.mocked(botPreviewStore.getSnapshot).mockReturnValue(
    new Map([[key, { role: "user", text: "Reviewed.", at: null }]]),
  );
  expectReason(bot, null);
});
