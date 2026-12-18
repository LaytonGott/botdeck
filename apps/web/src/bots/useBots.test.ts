import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type {
  EnvironmentShellStatus,
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  type OrchestrationV2ArchivedShellSnapshot,
  type OrchestrationV2ThreadShell,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import { makeThreadFixture } from "../test-fixtures";
import { removeLocalStorageItem, setLocalStorageItem } from "../hooks/useLocalStorage";
import { projectEnvironment } from "~/state/projects";
import { environmentShell } from "~/state/shell";

import type { Bot } from "./botRoster";
import {
  botManifestReadsAtom,
  useBots,
  useRetryBotChatLookup,
  useUnresolvedBotStatus,
  type BotsState,
} from "./useBots";
import { useSidebarVisibleProjects } from "./useSidebarVisibleProjects";

/** Files by `<environment>:<absolute path>`; a path with no entry is missing. */
const files = vi.hoisted(() => ({
  contents: new Map<string, string>(),
  loading: new Set<string>(),
  truncated: new Set<string>(),
  failed: new Set<string>(),
  reads: new Map<string, number>(),
  /** Bumps a file's revision as `projectsWriteFile` does; set by the `~/state/projects` mock. */
  refreshPath: (_registry: AtomRegistry.AtomRegistry, _file: string): void => {
    throw new Error("~/state/projects is not mocked");
  },
  /** Re-stats a file as the metadata atom does once a minute while it reads as missing. */
  restat: (_registry: AtomRegistry.AtomRegistry, _file: string): void => {
    throw new Error("~/state/projects is not mocked");
  },
}));

type ArchiveResult = AsyncResult.AsyncResult<OrchestrationV2ArchivedShellSnapshot, Error>;

interface OlderSettled {
  readonly before: string;
  readonly beforeMs: number;
  readonly counts: ReadonlyMap<string, number>;
}

const entities = vi.hoisted(() => ({
  projects: [] as ReadonlyArray<EnvironmentProject>,
  shells: [] as ReadonlyArray<EnvironmentThreadShell>,
  shellRefs: [] as ReadonlyArray<ScopedProjectRef>,
  archives: new Map<string, ArchiveResult>(),
  hiddenTags: null as ReadonlyArray<string> | null,
  // Where each environment's shell cut older settled threads, and the rows it left out.
  olderSettled: new Map<string, OlderSettled>(),
  olderThreads: new Map<string, ReadonlyArray<OrchestrationV2ThreadShell>>(),
  searches: new Set<string>(),
  searchReads: 0,
  searchFails: false,
  /** The shell sequence the older settled search read at. */
  searchSequence: 5,
  /** Thread removals each environment's shell applied since its snapshot, by sequence. */
  removedAt: new Map<string, ReadonlyMap<string, number>>(),
}));

vi.mock("~/state/orchestration", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const archivedShellSnapshot = Atom.family((environmentId: string) =>
    Atom.make(() => entities.archives.get(environmentId) ?? AsyncResult.initial(true)),
  );
  return {
    orchestrationEnvironment: {
      archivedShellSnapshot: (target: { environmentId: string }) =>
        archivedShellSnapshot(target.environmentId),
    },
  };
});

// The Archive screen's settings. Only a lookup that goes through its hook reads them, and it
// then loses every archived thread carrying one of `hiddenTags`.
vi.mock("~/state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  const hiddenThreadTagsAtom = Atom.make(() => entities.hiddenTags);
  return { serverEnvironment: { hiddenThreadTagsAtom: () => hiddenThreadTagsAtom } };
});
vi.mock("~/state/threads", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  // Every live thread of the environment, in any project.
  const environmentThreadRefsAtom = Atom.family((environmentId: string) =>
    Atom.make(() =>
      entities.shells
        .filter((shell) => shell.environmentId === environmentId)
        .map((shell) => ({ environmentId, threadId: shell.id })),
    ),
  );
  const olderSettledAtom = Atom.family((environmentId: string) =>
    Atom.make(() => entities.olderSettled.get(environmentId) ?? null),
  );
  // The server scopes the search to `projectIds` and ranks titles loosely, so near matches come back.
  const searchRead = Atom.family((key: string) => {
    const [environmentId, input] = JSON.parse(key) as [string, { projectIds: string[] }];
    return Atom.make(() => {
      entities.searches.add(key);
      entities.searchReads += 1;
      if (entities.searchFails) return AsyncResult.fail(new Error("search failed"));
      return AsyncResult.success({
        matches: [],
        snapshotSequence: entities.searchSequence,
        threads: (entities.olderThreads.get(environmentId) ?? []).filter((thread) =>
          input.projectIds.includes(thread.projectId),
        ),
      });
    });
  });
  // Derived like the real search, so refreshing it alone reuses the request's cached answer.
  const search = Atom.family((key: string) => Atom.make((get) => get(searchRead(key))));
  return {
    environmentThreadShells: {
      hiddenThreadKeysAtom: Atom.make(new Set<string>()),
      threadRefsAtom: Atom.make([]),
      anyEnvironmentHidingAtom: Atom.make(() => entities.hiddenTags !== null),
      environmentThreadRefsAtom,
    },
    olderSettledThreads: {
      olderSettledAtom,
      searchAtom: (environmentId: string, input: unknown) =>
        search(JSON.stringify([environmentId, input])),
    },
  };
});

const linkedEnvironment = vi.hoisted(() => ({
  phase: null as EnvironmentConnectionPhase | null,
  unreachable: false,
  shell: "live" as EnvironmentShellStatus,
}));

vi.mock("~/state/presentation", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    environmentUnreachableAtom: Atom.family((_id: EnvironmentId | null) =>
      Atom.make(() => linkedEnvironment.unreachable),
    ),
    useEnvironmentPresentation: () => ({
      isReady: true,
      presentation: linkedEnvironment.phase && { connection: { phase: linkedEnvironment.phase } },
    }),
  };
});

vi.mock("~/state/shell", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const stateAtom = Atom.family((environmentId: string) =>
    Atom.make(() =>
      AsyncResult.success({ removedAt: entities.removedAt.get(environmentId) ?? new Map() }),
    ),
  );
  return {
    environmentShell: { stateAtom },
    useEnvironmentShellStatus: () => linkedEnvironment.shell,
  };
});

vi.mock("~/state/entities", () => ({
  useProjects: () => entities.projects,
  useProject: (ref: ScopedProjectRef | null) =>
    entities.projects.find(
      (project) => project.environmentId === ref?.environmentId && project.id === ref.projectId,
    ) ?? null,
  useThreadShellsForProjectRefs: (refs: ReadonlyArray<ScopedProjectRef>) => {
    entities.shellRefs = refs;
    return entities.shells.filter((shell) =>
      refs.some(
        (ref) => ref.environmentId === shell.environmentId && ref.projectId === shell.projectId,
      ),
    );
  },
}));
vi.mock("~/state/projects", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const { isNetworkPath, resolveWorkspaceFilePath } = await import("@t3tools/shared/path");
  const readFile = Atom.family((key: string) => {
    const { environmentId, input } = JSON.parse(key) as {
      environmentId: string;
      input: { cwd: string; relativePath: string; allowMissing?: boolean };
    };
    const file = `${environmentId}:${resolveWorkspaceFilePath(input.relativePath, input.cwd)}`;
    return Atom.make(() => {
      files.reads.set(file, (files.reads.get(file) ?? 0) + 1);
      if (files.failed.has(file)) return AsyncResult.fail(new Error("read failed"));
      if (files.loading.has(file)) return AsyncResult.initial();
      const contents = files.contents.get(file);
      if (contents === undefined) {
        // The server reports a missing file as an error unless the read allows it.
        return input.allowMissing === true
          ? AsyncResult.success({
              relativePath: input.relativePath,
              contents: "",
              byteLength: 0,
              truncated: false,
              exists: false,
            })
          : AsyncResult.fail(new Error(`no such file: ${input.relativePath}`));
      }
      return AsyncResult.success({
        relativePath: input.relativePath,
        contents,
        byteLength: contents.length,
        truncated: files.truncated.has(file),
        exists: true,
      });
    });
  });
  const stat = (file: string) => {
    const contents = files.contents.get(file);
    // As the server does, which never touches a network path to stat it.
    const statable = !isNetworkPath(file.slice(file.indexOf(":") + 1));
    return AsyncResult.success(
      contents === undefined || !statable
        ? null
        : { kind: "file" as const, byteLength: contents.length },
    );
  };
  // As in T3: `projectsWriteFile` bumps a path revision, which only the public metadata atom
  // follows; the query it wraps (its `initialValueTarget`) never sees the write.
  const revision = Atom.family((_file: string) => Atom.make(0));
  const restats = Atom.family((_file: string) => Atom.make(0));
  const query = Atom.family((file: string) => Atom.make(() => stat(file)));
  const fileMetadata = Atom.family((file: string) =>
    Atom.transform(
      query(file),
      (get) => {
        get(revision(file));
        get(restats(file));
        return stat(file);
      },
      { initialValueTarget: query(file) },
    ),
  );
  files.refreshPath = (registry, file) =>
    registry.set(revision(file), registry.get(revision(file)) + 1);
  files.restat = (registry, file) => registry.set(restats(file), registry.get(restats(file)) + 1);
  return {
    projectEnvironment: {
      readFile: (target: unknown) => readFile(JSON.stringify(target)),
      fileMetadata: (target: { environmentId: string; input: { path: string } }) =>
        fileMetadata(`${target.environmentId}:${target.input.path}`),
    },
  };
});

const environmentId = EnvironmentId.make("environment-test");
const remoteEnvironmentId = EnvironmentId.make("environment-remote");

function project(
  id: string,
  updatedAt = "2026-12-01T00:00:00.000Z",
  env: EnvironmentId = environmentId,
): EnvironmentProject {
  return {
    environmentId: env,
    id: ProjectId.make(id),
    title: id,
    workspaceRoot: `/projects/${id}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt,
  };
}

const manifest = {
  version: 1,
  name: "Desk",
  handle: "desk",
  title: "Researcher",
  description: "",
  provider: null,
  model: null,
  homeThreadTitle: "Bot Chat @desk",
  createdAt: "2026-12-01T00:00:00.000Z",
};

/** The fixture key of a project's manifest. */
const manifestFile = (id: string, env: EnvironmentId = environmentId) =>
  `${env}:/projects/${id}/.bot/bot.json`;

function resetFiles() {
  files.contents.clear();
  files.loading.clear();
  files.truncated.clear();
  files.failed.clear();
  files.reads.clear();
}

describe("botManifestReadsAtom", () => {
  it("decodes bot projects, skips missing or invalid files, and reports pending reads", () => {
    resetFiles();
    files.contents.set(manifestFile("bot"), JSON.stringify(manifest));
    files.contents.set(manifestFile("broken"), "{ not json");
    files.loading.add(manifestFile("loading"));
    const registry = AtomRegistry.make();
    const projects = ["bot", "plain", "broken", "loading"].map((id) => project(id));

    const reads = registry.get(botManifestReadsAtom(projects));
    expect(reads.map((read) => read.manifest?.handle ?? null)).toEqual(["desk", null, null, null]);
    expect(reads.map((read) => read.pending)).toEqual([false, false, false, true]);
    expect(reads.map((read) => read.failed)).toEqual([false, false, false, false]);
    registry.dispose();
  });

  it("rejects a manifest cut off at the read limit, even when the part that arrived decodes", () => {
    resetFiles();
    const prefix = `${JSON.stringify(manifest)}\n`;
    expect(JSON.parse(prefix)).toMatchObject({ handle: "desk" });
    files.contents.set(manifestFile("whole"), prefix);
    files.contents.set(manifestFile("oversized"), prefix);
    files.truncated.add(manifestFile("oversized"));
    const registry = AtomRegistry.make();

    const reads = registry.get(botManifestReadsAtom([project("whole"), project("oversized")]));
    expect(reads).toEqual([
      { manifest: expect.objectContaining({ handle: "desk" }), pending: false, failed: false },
      { manifest: null, pending: false, failed: false },
    ]);
    registry.dispose();
  });

  it("reports a failed read apart from a project that has no manifest", () => {
    resetFiles();
    files.failed.add(manifestFile("unreadable"));
    const registry = AtomRegistry.make();

    const reads = registry.get(botManifestReadsAtom([project("plain"), project("unreadable")]));
    expect(reads).toEqual([
      { manifest: null, pending: false, failed: false },
      { manifest: null, pending: false, failed: true },
    ]);
    registry.dispose();
  });

  it("reuses a project's read until that project changes", async () => {
    resetFiles();
    files.contents.set(manifestFile("bot"), JSON.stringify(manifest));
    const registry = AtomRegistry.make();
    const before = [project("bot"), project("plain")];

    const atom = botManifestReadsAtom(before);
    const unmount = registry.mount(atom);
    expect(botManifestReadsAtom([...before])).toBe(atom);
    registry.get(atom);
    expect(Object.fromEntries(files.reads)).toEqual({
      [manifestFile("bot")]: 1,
      [manifestFile("plain")]: 1,
    });

    const after = [project("bot", "2026-12-02T00:00:00.000Z"), project("plain")];
    const unmountAfter = registry.mount(botManifestReadsAtom(after));
    unmount();
    await Promise.resolve();
    registry.get(botManifestReadsAtom(after));
    expect(Object.fromEntries(files.reads)).toEqual({
      [manifestFile("bot")]: 2,
      [manifestFile("plain")]: 1,
    });

    unmountAfter();
    registry.dispose();
  });

  it("re-reads only the manifest a write changed, while the project's timestamp stays put", async () => {
    resetFiles();
    files.contents.set(manifestFile("bot"), JSON.stringify(manifest));
    const registry = AtomRegistry.make();
    const atom = botManifestReadsAtom([project("bot"), project("plain")]);
    const unmount = registry.mount(atom);
    const names = () => registry.get(atom).map((read) => read.manifest?.name ?? null);
    // As `projectsWriteFile` does: write, then refresh the written path's metadata query.
    const write = async (id: string, contents: string) => {
      files.contents.set(manifestFile(id), contents);
      files.refreshPath(registry, manifestFile(id));
      registry.get(atom);
      await Promise.resolve();
    };
    expect(names()).toEqual(["Desk", null]);

    // The same length as before, so nothing but the write itself tells the edit apart.
    await write("bot", JSON.stringify({ ...manifest, name: "Dusk" }));
    expect(names()).toEqual(["Dusk", null]);
    expect(Object.fromEntries(files.reads)).toEqual({
      [manifestFile("bot")]: 2,
      [manifestFile("plain")]: 1,
    });

    await write("plain", JSON.stringify({ ...manifest, name: "Plain", handle: "plain" }));
    expect(names()).toEqual(["Dusk", "Plain"]);
    expect(Object.fromEntries(files.reads)).toEqual({
      [manifestFile("bot")]: 2,
      [manifestFile("plain")]: 2,
    });

    unmount();
    registry.dispose();
  });

  it("re-reads a manifest written on a network share, whose metadata stays null", async () => {
    resetFiles();
    const path = String.raw`\\server\share\bot\.bot\bot.json`;
    const file = `${environmentId}:${path}`;
    const metadata = projectEnvironment.fileMetadata({ environmentId, input: { path } });
    const registry = AtomRegistry.make();
    const atom = botManifestReadsAtom([
      { ...project("share"), workspaceRoot: String.raw`\\server\share\bot` },
    ]);
    const unmount = registry.mount(atom);
    expect(registry.get(atom)).toEqual([{ manifest: null, pending: false, failed: false }]);

    files.contents.set(file, JSON.stringify(manifest));
    files.refreshPath(registry, file);
    registry.get(atom);
    await Promise.resolve();
    expect(AsyncResult.getOrElse(registry.get(metadata), () => undefined)).toBeNull();
    expect(registry.get(atom).map((read) => read.manifest?.handle ?? null)).toEqual(["desk"]);
    expect(files.reads.get(file)).toBe(2);

    unmount();
    registry.dispose();
  });

  it("re-reads a missing manifest only once a re-stat finds it", async () => {
    resetFiles();
    const file = manifestFile("plain");
    const registry = AtomRegistry.make();
    const atom = botManifestReadsAtom([project("plain")]);
    const unmount = registry.mount(atom);
    const restat = async () => {
      files.restat(registry, file);
      registry.get(atom);
      await Promise.resolve();
    };
    registry.get(atom);

    await restat();
    expect(files.reads.get(file)).toBe(1);

    // Created outside this client, so no write signal; the next re-stat finds it.
    files.contents.set(file, JSON.stringify(manifest));
    await restat();
    expect(registry.get(atom).map((read) => read.manifest?.handle ?? null)).toEqual(["desk"]);
    expect(files.reads.get(file)).toBe(2);

    unmount();
    registry.dispose();
  });
});

function chatShell(env: EnvironmentId, projectId: string, id: string, title: string) {
  return makeThreadFixture({
    environmentId: env,
    projectId: ProjectId.make(projectId),
    id: ThreadId.make(id),
    title,
    updatedAt: "2026-12-03T00:00:00.000Z",
  });
}

function archive(threads: ReadonlyArray<OrchestrationV2ThreadShell>): ArchiveResult {
  return AsyncResult.success({ schemaVersion: 1, snapshotSequence: 0, projects: [], threads });
}

function botFile(env: EnvironmentId, projectId: string, handle: string) {
  files.contents.set(manifestFile(projectId, env), JSON.stringify({ ...manifest, handle }));
}

describe("useSidebarVisibleProjects", () => {
  it("hides only identified bots by default and shows every project when switched off", () => {
    resetFiles();
    const bot = project("shared");
    const plain = project("shared", bot.updatedAt, remoteEnvironmentId);
    const invalid = project("invalid");
    const pending = project("pending");
    const projects = [bot, plain, invalid, pending];
    botFile(environmentId, "shared", "desk");
    files.contents.set(manifestFile("invalid"), "{ invalid json");
    files.loading.add(manifestFile("pending"));

    const registry = AtomRegistry.make();
    function Probe() {
      const visible = useSidebarVisibleProjects(projects);
      return visible.map((item) => `${item.environmentId}:${item.id}`).join(", ");
    }
    const render = () =>
      renderToStaticMarkup(
        createElement(RegistryContext.Provider, { value: registry }, createElement(Probe)),
      );

    const storageKey = "bots:hideFromProjectList";
    try {
      expect(render()).toBe(
        "environment-remote:shared, environment-test:invalid, environment-test:pending",
      );
      setLocalStorageItem(storageKey, false, Schema.Boolean);
      expect(render()).toBe(
        "environment-test:shared, environment-remote:shared, environment-test:invalid, environment-test:pending",
      );
    } finally {
      removeLocalStorageItem(storageKey);
      registry.dispose();
    }
  });
});

/** Renders in a registry of its own, so no atom value outlives the test that set it up. */
function renderBots(): BotsState {
  const registry = AtomRegistry.make();
  const state = renderBotsIn(registry);
  registry.dispose();
  return state;
}

function renderBotsIn(registry: AtomRegistry.AtomRegistry): BotsState {
  let state: BotsState | null = null;
  function Probe() {
    state = useBots();
    return null;
  }
  renderToStaticMarkup(
    createElement(RegistryContext.Provider, { value: registry }, createElement(Probe)),
  );
  if (state === null) throw new Error("useBots did not render");
  return state;
}

function resetEntities() {
  resetFiles();
  entities.shells = [];
  entities.shellRefs = [];
  entities.archives.clear();
  entities.archives.set(environmentId, archive([]));
  entities.archives.set(remoteEnvironmentId, archive([]));
  entities.hiddenTags = null;
  entities.olderSettled.clear();
  entities.olderThreads.clear();
  entities.searches.clear();
  entities.searchReads = 0;
  entities.searchFails = false;
  entities.searchSequence = 5;
  entities.removedAt.clear();
}

describe("useUnresolvedBotStatus", () => {
  const ref = { environmentId, projectId: ProjectId.make("linked") };

  function status(
    phase: EnvironmentConnectionPhase | null,
    shell: EnvironmentShellStatus = "live",
    unreachable = false,
  ) {
    Object.assign(linkedEnvironment, { phase, shell, unreachable });
    const registry = AtomRegistry.make();
    function Probe() {
      return useUnresolvedBotStatus(ref);
    }
    try {
      return renderToStaticMarkup(
        createElement(RegistryContext.Provider, { value: registry }, createElement(Probe)),
      );
    } finally {
      registry.dispose();
    }
  }

  it("waits for primary discovery before treating an unknown environment as unreachable", () => {
    entities.projects = [];
    expect(status(null)).toBe("pending");
    expect(status(null, "live", true)).toBe("failed");
  });

  it.each(["available", "offline", "error", "unsupported", "reconnecting"] as const)(
    "reports an unavailable bot when the connection phase is %s",
    (phase) => {
      entities.projects = [];
      expect(status(phase)).toBe("failed");
    },
  );

  it("waits for the connection and a live shell before confirming an absent project", () => {
    entities.projects = [];
    expect(status("connecting")).toBe("pending");
    expect(status("connected", "cached")).toBe("pending");
    expect(status("connected", "synchronizing")).toBe("pending");
    expect(status("connected")).toBe("missing");
  });

  it("distinguishes pending and failed manifest reads from missing and invalid manifests", () => {
    resetFiles();
    entities.projects = [project(ref.projectId)];
    const file = manifestFile(ref.projectId);
    files.loading.add(file);
    expect(status("connected")).toBe("pending");
    files.loading.delete(file);
    files.failed.add(file);
    expect(status("connected")).toBe("failed");
    files.failed.delete(file);
    expect(status("connected")).toBe("missing");
    files.contents.set(file, "{ invalid");
    expect(status("connected")).toBe("missing");
  });
});

describe("useBots", () => {
  it("lists only bot projects, with their Bot Chat, latest activity first", () => {
    resetEntities();
    botFile(environmentId, "quiet", "quiet");
    botFile(environmentId, "busy", "busy");
    entities.projects = [project("quiet"), project("plain"), project("busy")];
    entities.shells = [
      chatShell(environmentId, "busy", "busy-chat", "Bot Chat @busy"),
      chatShell(environmentId, "plain", "plain-chat", "Bot Chat @quiet"),
    ];

    const result = renderBots();
    expect(result.isPending).toBe(false);
    expect(result.hasFailedReads).toBe(false);
    expect(
      result.bots.map((bot) => [bot.manifest.handle, bot.chat?.id ?? null, bot.chatLookup]),
    ).toEqual([
      ["busy", "busy-chat", "resolved"],
      ["quiet", null, "resolved"],
    ]);
    expect(entities.shellRefs).toEqual([
      { environmentId, projectId: ProjectId.make("quiet") },
      { environmentId, projectId: ProjectId.make("busy") },
    ]);
  });

  it("reports unread and unreadable manifests", () => {
    resetEntities();
    botFile(environmentId, "bot", "desk");
    files.failed.add(manifestFile("unreadable"));
    files.loading.add(manifestFile("loading"));
    entities.projects = [project("bot"), project("unreadable"), project("loading")];

    const result = renderBots();
    expect(result.bots.map((bot) => bot.manifest.handle)).toEqual(["desk"]);
    expect(result.isPending).toBe(true);
    expect(result.hasFailedReads).toBe(true);
  });

  it("keeps bots apart across environments that share a project id and path", () => {
    resetEntities();
    botFile(environmentId, "bot", "alpha");
    botFile(remoteEnvironmentId, "bot", "beta");
    botFile(remoteEnvironmentId, "remote-only", "gamma");
    entities.projects = [
      project("bot"),
      project("bot", "2026-12-01T00:00:00.000Z", remoteEnvironmentId),
      project("remote-only", "2026-12-01T00:00:00.000Z", remoteEnvironmentId),
    ];
    entities.shells = [
      chatShell(environmentId, "bot", "alpha-chat", "Bot Chat @alpha"),
      chatShell(environmentId, "bot", "beta-decoy", "Bot Chat @beta"),
      chatShell(remoteEnvironmentId, "bot", "beta-chat", "Bot Chat @beta"),
      chatShell(remoteEnvironmentId, "bot", "alpha-decoy", "Bot Chat @alpha"),
      chatShell(remoteEnvironmentId, "remote-only", "gamma-chat", "Bot Chat @gamma"),
      chatShell(environmentId, "remote-only", "gamma-decoy", "Bot Chat @gamma"),
    ];

    const { bots } = renderBots();
    expect(entities.shellRefs).toEqual([
      { environmentId, projectId: ProjectId.make("bot") },
      { environmentId: remoteEnvironmentId, projectId: ProjectId.make("bot") },
      { environmentId: remoteEnvironmentId, projectId: ProjectId.make("remote-only") },
    ]);
    expect(
      Object.fromEntries(bots.map((bot) => [bot.manifest.handle, [bot.ref, bot.chatRef]])),
    ).toEqual({
      alpha: [
        { environmentId, projectId: ProjectId.make("bot") },
        { environmentId, threadId: ThreadId.make("alpha-chat") },
      ],
      beta: [
        { environmentId: remoteEnvironmentId, projectId: ProjectId.make("bot") },
        { environmentId: remoteEnvironmentId, threadId: ThreadId.make("beta-chat") },
      ],
      gamma: [
        { environmentId: remoteEnvironmentId, projectId: ProjectId.make("remote-only") },
        { environmentId: remoteEnvironmentId, threadId: ThreadId.make("gamma-chat") },
      ],
    });
  });

  it("uses an archived Bot Chat when the live shells have none", () => {
    resetEntities();
    botFile(environmentId, "archived", "desk");
    botFile(environmentId, "live", "live");
    entities.projects = [project("archived"), project("live")];
    entities.shells = [chatShell(environmentId, "live", "live-chat", "Bot Chat @live")];
    entities.archives.set(
      environmentId,
      archive([
        chatShell(environmentId, "archived", "archived-chat", "Bot Chat @desk").source,
        chatShell(environmentId, "live", "older-live-chat", "Bot Chat @live").source,
      ]),
    );

    const result = renderBots();
    expect(
      Object.fromEntries(
        result.bots.map((bot) => [bot.manifest.handle, [bot.chatRef, bot.chatLookup]]),
      ),
    ).toEqual({
      desk: [{ environmentId, threadId: ThreadId.make("archived-chat") }, "resolved"],
      live: [{ environmentId, threadId: ThreadId.make("live-chat") }, "resolved"],
    });
    expect(result.isPending).toBe(false);
  });

  it("finds an archived Bot Chat whose tag is hidden from the Archive screen", () => {
    resetEntities();
    botFile(environmentId, "tagged", "desk");
    entities.projects = [project("tagged")];
    entities.hiddenTags = ["private"];
    entities.archives.set(
      environmentId,
      archive([
        {
          ...chatShell(environmentId, "tagged", "tagged-chat", "Bot Chat @desk").source,
          tags: ["private"],
        },
      ]),
    );

    const [bot] = renderBots().bots;
    expect(bot?.chatRef).toEqual({ environmentId, threadId: ThreadId.make("tagged-chat") });
    expect(bot?.chatLookup).toBe("resolved");
  });

  it("does not report a missing chat when the archive that may hold it failed to load", () => {
    resetEntities();
    botFile(environmentId, "local", "local");
    botFile(remoteEnvironmentId, "remote", "remote");
    entities.projects = [
      project("local"),
      project("remote", "2026-12-01T00:00:00.000Z", remoteEnvironmentId),
    ];
    entities.archives.set(remoteEnvironmentId, AsyncResult.fail(new Error("offline")));

    const result = renderBots();
    expect(
      Object.fromEntries(
        result.bots.map((bot) => [bot.manifest.handle, [bot.chatRef, bot.chatLookup]]),
      ),
    ).toEqual({
      local: [null, "resolved"],
      remote: [null, "failed"],
    });
    expect(result.isPending).toBe(false);
  });

  describe("retrying a failed chat lookup", () => {
    function renderWithRetry(registry: AtomRegistry.AtomRegistry) {
      let state: { bots: BotsState; retry: (bot: Bot) => void } | null = null;
      function Probe() {
        state = { bots: useBots(), retry: useRetryBotChatLookup() };
        return null;
      }
      renderToStaticMarkup(
        createElement(RegistryContext.Provider, { value: registry }, createElement(Probe)),
      );
      if (state === null) throw new Error("useBots did not render");
      return state as { bots: BotsState; retry: (bot: Bot) => void };
    }

    function setupOlderChat() {
      resetEntities();
      botFile(environmentId, "older", "desk");
      entities.projects = [project("older")];
      const before = "2026-11-01T00:00:00.000Z";
      entities.olderSettled.set(environmentId, {
        before,
        beforeMs: Date.parse(before),
        counts: new Map([["older", 1]]),
      });
      entities.olderThreads.set(environmentId, [
        chatShell(environmentId, "older", "older-chat", "Bot Chat @desk").source,
      ]);
    }

    const found = [[{ environmentId, threadId: ThreadId.make("older-chat") }, "resolved"]];

    it("reads the archive again after it failed and finds the same bot's chat", () => {
      resetEntities();
      botFile(environmentId, "archived", "desk");
      entities.projects = [project("archived")];
      entities.archives.set(environmentId, AsyncResult.fail(new Error("offline")));
      const registry = AtomRegistry.make();
      try {
        const failed = renderWithRetry(registry);
        expect(failed.bots.bots.map((bot) => [bot.chatRef, bot.chatLookup])).toEqual([
          [null, "failed"],
        ]);
        entities.archives.set(
          environmentId,
          archive([chatShell(environmentId, "archived", "older-chat", "Bot Chat @desk").source]),
        );
        failed.retry(failed.bots.bots[0]!);
        const recovered = renderWithRetry(registry).bots.bots;
        expect(recovered.map((bot) => bot.manifest.handle)).toEqual(["desk"]);
        expect(recovered.map((bot) => [bot.chatRef, bot.chatLookup])).toEqual(found);
      } finally {
        registry.dispose();
      }
    });

    it("sends the older settled search again after it failed and finds the same bot's chat", () => {
      setupOlderChat();
      entities.searchFails = true;
      const registry = AtomRegistry.make();
      try {
        const failed = renderWithRetry(registry);
        expect(failed.bots.bots.map((bot) => [bot.chatRef, bot.chatLookup])).toEqual([
          [null, "failed"],
        ]);
        const reads = entities.searchReads;
        entities.searchFails = false;
        failed.retry(failed.bots.bots[0]!);
        const recovered = renderWithRetry(registry).bots.bots;
        expect(entities.searchReads).toBe(reads + 1);
        expect(recovered.map((bot) => bot.manifest.handle)).toEqual(["desk"]);
        expect(recovered.map((bot) => [bot.chatRef, bot.chatLookup])).toEqual(found);
      } finally {
        registry.dispose();
      }
    });
  });

  it("keeps the chat lookup pending while the archive loads", () => {
    resetEntities();
    botFile(environmentId, "waiting", "desk");
    entities.projects = [project("waiting")];
    entities.archives.delete(environmentId);

    const result = renderBots();
    expect(result.bots.map((bot) => [bot.chatRef, bot.chatLookup])).toEqual([[null, "pending"]]);
    expect(result.isPending).toBe(true);
  });

  it("finds a Bot Chat the shell leaves out as an older settled thread, by its exact title", () => {
    resetEntities();
    botFile(environmentId, "older", "desk");
    botFile(environmentId, "settled", "quiet");
    entities.projects = [project("older"), project("settled")];
    const before = "2026-11-01T00:00:00.000Z";
    entities.olderSettled.set(environmentId, {
      before,
      beforeMs: Date.parse(before),
      counts: new Map([["older", 2]]),
    });
    entities.olderThreads.set(environmentId, [
      chatShell(environmentId, "older", "near-chat", "Bot Chat @desk2").source,
      chatShell(environmentId, "older", "older-chat", "Bot Chat @desk").source,
      chatShell(environmentId, "settled", "quiet-chat", "Bot Chat @quiet").source,
    ]);

    const result = renderBots();
    expect(
      Object.fromEntries(
        result.bots.map((bot) => [bot.manifest.handle, [bot.chatRef, bot.chatLookup]]),
      ),
    ).toEqual({
      desk: [{ environmentId, threadId: ThreadId.make("older-chat") }, "resolved"],
      quiet: [null, "resolved"],
    });
    expect(result.isPending).toBe(false);
    // Only the project whose older settled threads the shell left out is searched.
    expect([...entities.searches].map((key) => JSON.parse(key))).toEqual([
      [
        environmentId,
        {
          query: "Bot Chat @desk",
          olderSettledBefore: before,
          projectIds: ["older"],
          titlesOnly: true,
        },
      ],
    ]);
  });

  it("drops an older settled Bot Chat deleted after the search read it", () => {
    resetEntities();
    botFile(environmentId, "older", "desk");
    entities.projects = [project("older")];
    const before = "2026-11-01T00:00:00.000Z";
    // Another older settled thread stays, so the count and the search key do not change.
    entities.olderSettled.set(environmentId, {
      before,
      beforeMs: Date.parse(before),
      counts: new Map([["older", 2]]),
    });
    entities.olderThreads.set(environmentId, [
      chatShell(environmentId, "older", "older-chat", "Bot Chat @desk").source,
      chatShell(environmentId, "older", "notes", "Notes").source,
    ]);
    const registry = AtomRegistry.make();
    const chatOf = () => renderBotsIn(registry).bots.map((bot) => [bot.chatRef, bot.chatLookup]);
    try {
      expect(chatOf()).toEqual([
        [{ environmentId, threadId: ThreadId.make("older-chat") }, "resolved"],
      ]);

      // A removal the shell applied before the search read is already reflected in its rows.
      entities.removedAt.set(environmentId, new Map([["older-chat", 4]]));
      registry.refresh(environmentShell.stateAtom(environmentId));
      expect(chatOf()).toEqual([
        [{ environmentId, threadId: ThreadId.make("older-chat") }, "resolved"],
      ]);

      entities.removedAt.set(environmentId, new Map([["older-chat", 7]]));
      registry.refresh(environmentShell.stateAtom(environmentId));
      expect(chatOf()).toEqual([[null, "resolved"]]);
      expect(entities.searches.size).toBe(1);
    } finally {
      registry.dispose();
    }
  });

  it("ignores looked-up rows of a Bot Chat that is live again, renamed or moved", () => {
    resetEntities();
    botFile(environmentId, "renamed", "desk");
    botFile(environmentId, "moved", "mover");
    entities.projects = [project("renamed"), project("moved"), project("elsewhere")];
    // Another client unarchived both chats, renaming one and moving the other out of its bot.
    entities.shells = [
      chatShell(environmentId, "renamed", "desk-chat", "Desk notes"),
      chatShell(environmentId, "elsewhere", "mover-chat", "Bot Chat @mover"),
    ];
    entities.archives.set(
      environmentId,
      archive([
        chatShell(environmentId, "renamed", "desk-chat", "Bot Chat @desk").source,
        chatShell(environmentId, "moved", "mover-chat", "Bot Chat @mover").source,
      ]),
    );
    const before = "2026-11-01T00:00:00.000Z";
    entities.olderSettled.set(environmentId, {
      before,
      beforeMs: Date.parse(before),
      counts: new Map([["renamed", 1]]),
    });
    entities.olderThreads.set(environmentId, [
      chatShell(environmentId, "renamed", "desk-chat", "Bot Chat @desk").source,
    ]);

    const result = renderBots();
    expect(
      Object.fromEntries(
        result.bots.map((bot) => [bot.manifest.handle, [bot.chatRef, bot.chatLookup]]),
      ),
    ).toEqual({
      desk: [null, "resolved"],
      mover: [null, "resolved"],
    });
    expect(entities.searches.size).toBe(1);
    expect(result.hasFailedReads).toBe(false);
  });

  it("reads no archive for an environment whose bots all have a live Bot Chat", () => {
    resetEntities();
    botFile(environmentId, "live", "live");
    entities.projects = [project("live")];
    entities.shells = [chatShell(environmentId, "live", "live-chat", "Bot Chat @live")];
    entities.archives.delete(environmentId);

    const result = renderBots();
    expect(result.bots.map((bot) => bot.chatLookup)).toEqual(["resolved"]);
    expect(result.isPending).toBe(false);
  });
});
