import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { sortBots } from "../botRoster";
import {
  makeBot,
  makeBotChatShell,
  makeBotManifest,
  makeBotProject,
  makeScheduledTask,
} from "./fixtures";

describe("makeBot", () => {
  it("defaults to a resolved idle Scout with its Bot Chat", () => {
    const bot = makeBot();
    expect(bot.manifest).toEqual(makeBotManifest());
    expect(bot.chat?.title).toBe("Bot Chat @scout");
    expect(bot.chatRef).toEqual({
      environmentId: bot.project.environmentId,
      threadId: "thread-scout",
    });
    expect(bot.working).toBe(false);
    expect(bot.chatLookup).toBe("resolved");
  });

  it("marks a working chat so isThreadWorking holds", () => {
    const bot = makeBot({ chat: "working" });
    expect(bot.working).toBe(true);
    expect(bot.chat && isThreadWorking(bot.chat)).toBe(true);
  });

  it("models a bot with no chat, resolved or still pending", () => {
    expect(makeBot({ chat: "none" })).toMatchObject({
      chat: null,
      chatRef: null,
      chatLookup: "resolved",
    });
    expect(makeBot({ chat: "pending" })).toMatchObject({ chat: null, chatLookup: "pending" });
  });

  it("applies name, title, environment, manifest and shell overrides", () => {
    const bot = makeBot({
      handle: "ada",
      name: "Ada",
      title: "Researcher",
      environmentId: "env-2",
      manifest: { description: "Digs" },
      shell: { title: "Bot Chat @ada" },
    });
    expect(bot.manifest).toMatchObject({
      handle: "ada",
      name: "Ada",
      title: "Researcher",
      description: "Digs",
      homeThreadTitle: "Bot Chat @ada",
    });
    expect(bot.project.environmentId).toBe("env-2");
    expect(bot.chat?.environmentId).toBe("env-2");
  });

  it("gives different handles different ids and sorts them by lastActivityAt", () => {
    const old = makeBot({ handle: "old", lastActivityAt: "2026-12-01T00:00:00.000Z" });
    const recent = makeBot({ handle: "recent", lastActivityAt: "2026-12-03T00:00:00.000Z" });
    const lonely = makeBot({ handle: "lonely", chat: "none" });

    expect(old.project.id).not.toBe(recent.project.id);
    expect(old.chat?.id).not.toBe(recent.chat?.id);
    expect(recent.lastActivityAt).toBe("2026-12-03T00:00:00.000Z");
    expect(sortBots([lonely, old, recent]).map((bot) => bot.manifest.handle)).toEqual([
      "recent",
      "old",
      "lonely",
    ]);
  });
});

describe("makeBotProject and makeBotChatShell", () => {
  it("build a project and a Bot Chat shell in the same environment and project", () => {
    const project = makeBotProject();
    expect(project).toMatchObject({
      environmentId: "env-1",
      id: "project-scout",
      title: "Scout",
      workspaceRoot: "/home/u/Bots/scout",
    });
    const shell = makeBotChatShell({ project, manifest: makeBotManifest() });
    expect(shell).toMatchObject({
      environmentId: project.environmentId,
      projectId: project.id,
      title: "Bot Chat @scout",
    });
    expect(makeBotChatShell({ project, manifest: makeBotManifest() }, { title: "x" }).title).toBe(
      "x",
    );
  });
});

describe("makeScheduledTask", () => {
  it("defaults to an enabled 21:00 routine with no thread, and takes overrides", () => {
    expect(makeScheduledTask()).toMatchObject({
      enabled: true,
      schedule: { type: "fixed_time", timeOfDay: "21:00" },
      threadId: null,
    });
    const threadId = ThreadId.make("thread-scout");
    expect(makeScheduledTask({ threadId }).threadId).toBe(threadId);
  });
});
