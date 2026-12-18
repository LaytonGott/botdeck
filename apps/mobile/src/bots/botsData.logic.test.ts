import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeRawThreadShell } from "../test-fixtures";
import {
  projectManifestReadKey,
  offShellRows,
  olderSettledTargets,
  olderSettledSearchInput,
} from "./botsData.logic";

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

const candidate = { project, manifest };
const archive = { environmentId, status: "loaded" as const, threads: [] };
const archivedChat = makeRawThreadShell({ projectId, title: "Bot Chat @main" });

describe("mobile bot lookups", () => {
  it("searches the bot's project for an omitted chat after an empty archive", () => {
    const targets = olderSettledTargets([candidate], [], [archive]);
    expect(targets).toEqual([{ environmentId, projectId, title: "Bot Chat @main" }]);
    expect(
      targets.map((target) => olderSettledSearchInput(target.projectId, target.title, createdAt)),
    ).toEqual([
      {
        query: "Bot Chat @main",
        projectIds: [projectId],
        olderSettledBefore: createdAt,
        titlesOnly: true,
      },
    ]);
    expect(olderSettledTargets([candidate], [], [{ ...archive, threads: [archivedChat] }])).toEqual(
      [],
    );
  });

  it("ignores the old title of an archived chat that is now live", () => {
    const other = makeRawThreadShell({ id: ThreadId.make("other") });
    const threads = offShellRows([archivedChat, other], () => [
      { environmentId, threadId: archivedChat.id },
    ]);
    expect(threads).toEqual([other]);
    expect(olderSettledTargets([candidate], [], [{ ...archive, threads }])).toHaveLength(1);
  });

  it("changes only the manifest read key for the affected path and environment", () => {
    const projects = [
      project,
      { ...project, environmentId: EnvironmentId.make("local") },
      { ...project, id: ProjectId.make("other"), workspaceRoot: "/bots/other" },
    ];
    const before = projects.map((p) => projectManifestReadKey(p, () => 0));
    const after = projects.map((p) =>
      projectManifestReadKey(p, (env, path) =>
        env === environmentId && path === "/bots/main/.bot/bot.json" ? 1 : 0,
      ),
    );
    expect(after[0]).not.toBe(before[0]);
    expect(after.slice(1)).toEqual(before.slice(1));
  });
});
