import { it } from "@effect/vitest";
import {
  AuthStandardClientScopes,
  EnvironmentId,
  ORCHESTRATION_V2_WS_METHODS,
  ProjectId,
  ProjectWriteFileError,
  ProviderInstanceId,
  WS_METHODS,
  type FilesystemGetMetadataInput,
  type OrchestrationV2ThreadLaunchInput,
  type ProjectMutation,
  type ProjectReadFileInput,
  type ProjectWriteFileInput,
} from "@t3tools/contracts";
import {
  AVAILABLE_CONNECTION_STATE,
  BearerConnectionTarget,
  EnvironmentRegistry,
  EnvironmentSupervisor,
} from "@t3tools/client-runtime/connection";
import type { RpcSession } from "@t3tools/client-runtime/rpc";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, vi } from "vite-plus/test";

import * as entities from "~/state/entities";
import { removeLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import * as ids from "~/lib/utils";
import { appAtomRegistry, AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { environmentSession } from "~/state/session";
import { projectEnvironment } from "~/state/projects";
import { botManifestReadsAtom } from "../useBots";
import { BOT_MANIFEST_PATH } from "../botRoster";
import { BOTS_FOLDER_STORAGE_KEY } from "./botsFolder";
import { OWNER_NAME_KEY } from "./ownerName";
import { BOT_FIRST_MESSAGE } from "./createBot";
import { useCreateBot } from "./useCreateBot";

const environmentId = EnvironmentId.make("bot-test-remote");
const rpc = {
  [WS_METHODS.filesystemGetMetadata]: vi.fn<(input: FilesystemGetMetadataInput) => unknown>(),
  [WS_METHODS.projectsReadFile]: vi.fn<(input: ProjectReadFileInput) => unknown>(),
  [WS_METHODS.projectsWriteFile]: vi.fn<(input: ProjectWriteFileInput) => unknown>(),
  [WS_METHODS.projectsMutate]: vi.fn<(input: ProjectMutation) => unknown>(),
  [ORCHESTRATION_V2_WS_METHODS.launchThread]:
    vi.fn<(input: OrchestrationV2ThreadLaunchInput) => unknown>(),
};

vi.mock("~/connection/runtime", () => {
  const layer = Layer.effect(
    EnvironmentRegistry.EnvironmentRegistry,
    Effect.gen(function* () {
      const supervisor = {
        target: new BearerConnectionTarget({ environmentId, label: "Test", connectionId: "test" }),
        session: yield* SubscriptionRef.make(Option.some({ client: rpc } as unknown as RpcSession)),
        state: yield* SubscriptionRef.make({
          ...AVAILABLE_CONNECTION_STATE,
          phase: "connected" as const,
        }),
      } as EnvironmentSupervisor.EnvironmentSupervisor["Service"];
      return {
        run: (id, effect) => {
          expect(id).toBe(environmentId);
          return Effect.provideService(
            effect,
            EnvironmentSupervisor.EnvironmentSupervisor,
            supervisor,
          );
        },
        followStream: (_id, stream) =>
          Stream.provideService(stream, EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
      } as EnvironmentRegistry.EnvironmentRegistry["Service"];
    }),
  );
  return { connectionAtomRuntime: Atom.runtime(Layer.merge(layer, SecureRandom.layerWebCrypto)) };
});

it.effect.each(["create", "resume"] as const)(
  "%s finishes on the registered project and refreshes only its manifest",
  (operation) =>
    Effect.gen(function* () {
      vi.clearAllMocks();
      const projectId = ProjectId.make("scout");
      using _id = vi.spyOn(ids, "newProjectId").mockReturnValue(projectId);
      const ref = { environmentId, projectId };
      const workspaceRoot = "/workspace/scout";
      const otherRoot = "/workspace/render";
      const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "test-model" };
      const values = {
        name: "Scout",
        title: "Researcher",
        rules: "",
        description: "",
        environmentId,
        modelSelection,
      };
      const avatar = { shape: "diamond", color: "maroon" } as const;
      const files = new Map<string, string>();
      const reads: string[] = [];
      const writes: string[] = [];
      const folder = "~/Team Bots";
      const folderChecks: string[] = [];
      const dispatch = rpc[WS_METHODS.projectsMutate].mockImplementation(() => {
        expect(new Set(folderChecks)).toEqual(new Set([`${folder}/scout`]));
        return Effect.succeed(project);
      });
      rpc[WS_METHODS.filesystemGetMetadata].mockImplementation(({ paths }) =>
        Effect.succeed({
          entries: paths.map((path) => {
            if (path.startsWith(folder)) folderChecks.push(path);
            const data = files.get(path);
            return data === undefined ? null : { kind: "file", byteLength: data.length };
          }),
        }),
      );
      rpc[WS_METHODS.projectsReadFile].mockImplementation(({ cwd, relativePath }) => {
        reads.push(cwd);
        const data = files.get(`${cwd}/${relativePath}`);
        return Effect.succeed({
          relativePath,
          contents: data ?? "",
          byteLength: data?.length ?? 0,
          truncated: false,
          exists: data !== undefined,
        });
      });
      let failWrite = operation === "resume";
      const failure = new ProjectWriteFileError({
        cwd: workspaceRoot,
        relativePath: "MEMORY.md",
        failure: "operation_failed",
      });
      rpc[WS_METHODS.projectsWriteFile].mockImplementation(({ cwd, relativePath, contents }) => {
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(cwd).toBe(workspaceRoot);
        writes.push(relativePath);
        if (relativePath === "MEMORY.md" && failWrite) return Effect.fail(failure);
        files.set(`${cwd}/${relativePath}`, contents);
        return Effect.succeed({ relativePath });
      });
      const launch = rpc[ORCHESTRATION_V2_WS_METHODS.launchThread].mockImplementation(
        ({ threadId }) => {
          expect(writes.at(-1)).toBe(BOT_MANIFEST_PATH);
          return Effect.succeed({ threadId });
        },
      );
      const stamp = "2026-12-01T00:00:00.000Z";
      const project = {
        environmentId,
        id: projectId,
        title: values.name,
        workspaceRoot,
        defaultModelSelection: modelSelection,
        scripts: [],
        createdAt: stamp,
        updatedAt: stamp,
      };
      using wait = vi.spyOn(entities, "waitForProject").mockResolvedValue(project);
      const manifests = botManifestReadsAtom([
        project,
        { ...project, id: ProjectId.make("other"), workspaceRoot: otherRoot },
      ]);
      const registry = appAtomRegistry;
      const unmount = registry.mount(manifests);
      let hook!: ReturnType<typeof useCreateBot>;
      function Probe() {
        hook = useCreateBot();
        return null;
      }
      setLocalStorageItem(BOTS_FOLDER_STORAGE_KEY, folder, Schema.String);
      if (operation === "create") setLocalStorageItem(OWNER_NAME_KEY, "Sam", Schema.String);
      try {
        renderToStaticMarkup(createElement(AppAtomRegistryProvider, null, createElement(Probe)));
        using _session = vi.spyOn(environmentSession, "sessionStateAtom").mockReturnValue(
          Atom.make(
            AsyncResult.success({
              authenticated: true,
              auth: {
                policy: "loopback-browser" as const,
                bootstrapMethods: [],
                sessionMethods: [],
                sessionCookieName: "test",
              },
              scopes: AuthStandardClientScopes,
              permissions: AuthStandardClientScopes,
            }),
          ),
        );
        for (const cwd of [workspaceRoot, otherRoot]) {
          yield* AtomRegistry.getResult(
            registry,
            projectEnvironment.fileMetadata({
              environmentId,
              input: { path: `${cwd}/${BOT_MANIFEST_PATH}` },
            }),
          );
          yield* AtomRegistry.getResult(
            registry,
            projectEnvironment.readFile({
              environmentId,
              input: { cwd, relativePath: BOT_MANIFEST_PATH, allowMissing: true },
            }),
          );
        }
        expect(registry.get(manifests).map((read) => read.manifest)).toEqual([null, null]);
        const otherReads = reads.filter((cwd) => cwd === otherRoot).length;
        expect(otherReads).toBeGreaterThan(0);
        let result = yield* Effect.promise(() => hook.create(values, avatar));
        expect(wait).toHaveBeenCalledExactlyOnceWith(ref);
        if (operation === "resume") {
          expect(result).toEqual({
            ok: false,
            reason: "failed",
            step: "write-files",
            message: failure.message,
            ref,
            workspaceRoot,
          });
          expect(launch).not.toHaveBeenCalled();
          const previousChecks = folderChecks.length;
          const previousWrites = writes.length;
          failWrite = false;
          result = yield* Effect.promise(() => hook.resume());
          expect(folderChecks).toHaveLength(previousChecks);
          expect(writes[previousWrites]).toBe("MEMORY.md");
        }
        expect(dispatch).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            type: "project.create",
            projectId,
            title: values.name,
            workspaceRoot: `${folder}/scout`,
            createWorkspaceRootIfMissing: true,
            defaultModelSelection: modelSelection,
          }),
        );
        expect(result).toEqual({
          ok: true,
          ref,
          chatRef: { environmentId, threadId: expect.any(String) },
          handle: "scout",
        });
        expect(launch).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            projectId,
            threadId: result.ok && result.chatRef.threadId,
            title: "Bot Chat @scout",
            generateTitle: false,
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            workspaceStrategy: { type: "root" },
            initialMessage: {
              messageId: expect.any(String),
              text:
                operation === "create"
                  ? expect.stringContaining("introduce yourself to Sam")
                  : BOT_FIRST_MESSAGE,
              attachments: [],
            },
          }),
        );
        yield* AtomRegistry.toStream(registry, manifests).pipe(
          Stream.filter(([read]) => read?.manifest?.handle === "scout"),
          Stream.runHead,
        );
        expect(registry.get(manifests).map((read) => read.manifest?.handle)).toEqual([
          "scout",
          undefined,
        ]);
        // The picked face lands with the first and only manifest write, resumed or not.
        expect(registry.get(manifests)[0]?.manifest?.avatar).toEqual(avatar);
        expect(writes.filter((path) => path === BOT_MANIFEST_PATH)).toHaveLength(1);
        expect(reads.filter((cwd) => cwd === otherRoot)).toHaveLength(otherReads);
      } finally {
        unmount();
        registry.reset();
        removeLocalStorageItem(OWNER_NAME_KEY);
        removeLocalStorageItem(BOTS_FOLDER_STORAGE_KEY);
      }
    }),
);
