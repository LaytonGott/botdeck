import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { makeRawThreadShell } from "../test-fixtures";
import { useBots } from "./useBots";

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

const registry = AtomRegistry.make();
const omitted = makeRawThreadShell({ projectId, title: "Bot Chat @main" });
const search = vi.fn(() =>
  Atom.make(AsyncResult.success({ threads: [omitted], snapshotSequence: 1 })),
);

vi.mock("@effect/atom-react", () => ({
  useAtomValue: <T>(atom: Atom.Atom<T>) => registry.get(atom),
}));
vi.mock("../state/projects", () => ({
  environmentProjects: {
    get projectsAtom() {
      return Atom.make([project]);
    },
  },
  projectEnvironment: {
    fileMetadata: () => Atom.make(AsyncResult.success(null)),
    readFile: () => Atom.make(AsyncResult.success({ contents: JSON.stringify(manifest) })),
  },
}));
vi.mock("../state/shell", () => ({
  environmentShell: { stateAtom: () => Atom.make(AsyncResult.success({ removedAt: new Map() })) },
}));
vi.mock("../state/orchestration", () => ({
  orchestrationEnvironment: {
    archivedShellSnapshot: () => Atom.make(AsyncResult.success({ threads: [] })),
  },
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadShellsForProjectRefsAtom: () => Atom.make([]),
    environmentThreadRefsAtom: () => Atom.make([]),
  },
  olderSettledThreads: {
    olderSettledAtom: () => Atom.make({ counts: new Map([[projectId, 1]]), before: createdAt }),
    get searchAtom() {
      return search;
    },
  },
}));

describe("useBots", () => {
  it("resolves Main's chat from its project search when the live shell and archive are empty", () => {
    try {
      const result = useBots();
      expect(search).toHaveBeenCalledWith(environmentId, {
        query: omitted.title,
        projectIds: [projectId],
        olderSettledBefore: createdAt,
        titlesOnly: true,
      });
      expect(result).toMatchObject({
        bots: [
          { manifest, chatRef: { environmentId, threadId: omitted.id }, chatLookup: "resolved" },
        ],
        isPending: false,
        hasFailedReads: false,
      });
    } finally {
      registry.dispose();
    }
  });
});
