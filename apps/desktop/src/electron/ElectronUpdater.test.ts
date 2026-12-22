// @effect-diagnostics nodeBuiltinImport:off -- Intercepts the spawn electron-updater requires natively.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { autoUpdater } from "electron-updater";
import type * as NodeChildProcess from "node:child_process";
import * as NodeModule from "node:module";
import { vi } from "vite-plus/test";

// electron-updater requires Electron natively, outside vi.mock's reach, and builds its
// autoUpdater singleton as soon as it is imported.
vi.hoisted(() => {
  const NodeModule = process.getBuiltinModule("node:module");
  const NodeEvents = process.getBuiltinModule("node:events");
  const require = NodeModule.createRequire(import.meta.url);
  const electronPath = NodeModule.createRequire(require.resolve("electron-updater")).resolve(
    "electron",
  );
  const electronModule = new NodeModule.Module(electronPath);
  electronModule.filename = electronPath;
  electronModule.loaded = true;
  electronModule.exports = {
    app: {
      getVersion: () => "1.0.0",
      getName: () => "T3 Code",
      isPackaged: true,
      quit: () => undefined,
      once: () => undefined,
    },
    autoUpdater: new NodeEvents.EventEmitter(),
  };
  require.cache[electronPath] = electronModule;
});

import * as ElectronUpdater from "./ElectronUpdater.ts";
import { UNVERIFIED_UPDATE_MESSAGE, UpdateNotVerifiedError } from "../updates/updateSignature.ts";

const childProcess = NodeModule.createRequire(import.meta.url)("node:child_process") as {
  spawn: (
    command: string,
    args: ReadonlyArray<string>,
    options: NodeChildProcess.SpawnOptions,
  ) => NodeChildProcess.ChildProcess;
};

describe("ElectronUpdater AppImage install", () => {
  it.live("refuses to install a downloaded AppImage and never relaunches", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-appimage-install-" });
      const appImagePath = path.join(dir, "T3-Code.AppImage");
      const stagedPath = path.join(dir, "T3-Code-1.0.1.AppImage");
      yield* fileSystem.writeFileString(appImagePath, "old AppImage");
      yield* fileSystem.writeFileString(stagedPath, "#!/bin/sh\nexit 0\n");
      yield* fileSystem.chmod(stagedPath, 0o755);

      yield* Effect.acquireRelease(
        Effect.sync(() => vi.stubEnv("APPIMAGE", appImagePath)),
        () => Effect.sync(() => vi.unstubAllEnvs()),
      );

      autoUpdater.logger = null;
      Object.assign(autoUpdater, {
        downloadedUpdateHelper: {
          file: stagedPath,
          downloadedFileInfo: { isAdminRightsRequired: false },
        },
      });

      const spawned: Array<string> = [];
      const realSpawn = childProcess.spawn;
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          childProcess.spawn = (command, args, options) => {
            spawned.push(command);
            return realSpawn(command, args, options);
          };
          NodeModule.syncBuiltinESMExports();
        }),
        () =>
          Effect.sync(() => {
            childProcess.spawn = realSpawn;
            NodeModule.syncBuiltinESMExports();
          }),
      );

      const electronUpdater = yield* ElectronUpdater.ElectronUpdater;
      const error = yield* Effect.flip(
        electronUpdater.quitAndInstall({ isSilent: true, isForceRunAfter: true }),
      );

      assert.instanceOf(error, ElectronUpdater.ElectronUpdaterQuitAndInstallError);
      assert.instanceOf(error.cause, UpdateNotVerifiedError);
      assert.strictEqual(error.message, UNVERIFIED_UPDATE_MESSAGE);
      assert.deepStrictEqual(spawned, []);
      assert.strictEqual(yield* fileSystem.readFileString(appImagePath), "old AppImage");
      assert.isTrue(yield* electronUpdater.manualOnly);
    }).pipe(Effect.provide([ElectronUpdater.layer, NodeServices.layer])),
  );
});
