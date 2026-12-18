import type { Bot } from "@t3tools/client-runtime/bots/roster";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeThreadShellFixture } from "../test-fixtures";
import { botRowModel } from "./botRowModel";

const environmentId = EnvironmentId.make("remote");
const projectId = ProjectId.make("main-project");
const createdAt = "2026-12-01T00:00:00.000Z";
const project = {
  environmentId,
  id: projectId,
  title: "Workspace",
  workspaceRoot: "/bots/main",
  defaultModelSelection: null,
  scripts: [],
  createdAt,
  updatedAt: createdAt,
};
const manifest = {
  version: 1,
  name: "Main",
  handle: "main",
  title: "Assistant",
  description: "",
  provider: null,
  model: null,
  homeThreadTitle: "Bot Chat @main",
  createdAt,
} as const;

const bot: Bot = {
  ref: { environmentId, projectId },
  project,
  manifest,
  chat: null,
  chatRef: null,
  chatLookup: "resolved",
  working: false,
  lastActivityAt: null,
};

describe("botRowModel", () => {
  it("shows the manifest name and role even without a chat", () => {
    expect(botRowModel(bot)).toEqual({
      key: "remote:main-project",
      name: "Main",
      secondary: "Assistant",
      working: false,
      needsYou: null,
      hasChat: false,
      lastActivityAt: null,
    });
  });

  it.each([
    [true, true, true, "approval"],
    [false, true, true, "question"],
    [false, false, true, "mention"],
    [false, false, false, null],
  ] as const)(
    "maps approval %s, question %s and mention %s to %s",
    (hasPendingApprovals, hasPendingUserInput, mentionsUser, needsYou) => {
      const chat = makeThreadShellFixture({
        environmentId,
        projectId,
        hasPendingApprovals,
        hasPendingUserInput,
      });
      expect(
        botRowModel(
          {
            ...bot,
            chat,
            chatRef: { environmentId, threadId: chat.id },
            working: true,
            lastActivityAt: createdAt,
          },
          { text: "Review", fromUser: false, mentionsUser },
        ),
      ).toMatchObject({
        needsYou,
        working: true,
        hasChat: true,
        lastActivityAt: createdAt,
      });
    },
  );
});
