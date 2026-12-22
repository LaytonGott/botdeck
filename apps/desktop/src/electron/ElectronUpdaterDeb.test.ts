import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { autoUpdater, DebUpdater } from "electron-updater";
import { vi } from "vite-plus/test";

// electron-updater requires Electron natively and picks its autoUpdater class from
// resources/package-type the first time the singleton is read.
const electronApp = vi.hoisted(() => {
  const NodeModule = process.getBuiltinModule("node:module");
  const NodeEvents = process.getBuiltinModule("node:events");
  const NodeHoistedFS = process.getBuiltinModule("node:fs");
  const NodeOs = process.getBuiltinModule("node:os");
  const NodePath = process.getBuiltinModule("node:path");
  const require = NodeModule.createRequire(import.meta.url);
  const electronPath = NodeModule.createRequire(require.resolve("electron-updater")).resolve(
    "electron",
  );
  const resourcesPath = NodeHoistedFS.mkdtempSync(
    NodePath.join(NodeOs.tmpdir(), "t3-deb-resources-"),
  );
  NodeHoistedFS.writeFileSync(NodePath.join(resourcesPath, "package-type"), "deb");
  Object.assign(process, { resourcesPath });
  const state = { relaunches: 0, onQuit: (): void => undefined };
  const electronModule = new NodeModule.Module(electronPath);
  electronModule.filename = electronPath;
  electronModule.loaded = true;
  electronModule.exports = {
    app: {
      getVersion: () => "1.0.0",
      getName: () => "T3 Code",
      isPackaged: true,
      relaunch: () => {
        state.relaunches += 1;
      },
      quit: () => state.onQuit(),
      once: () => undefined,
    },
    autoUpdater: new NodeEvents.EventEmitter(),
  };
  require.cache[electronPath] = electronModule;
  return state;
});

import * as ElectronUpdater from "./ElectronUpdater.ts";
import { UNVERIFIED_UPDATE_MESSAGE, UpdateNotVerifiedError } from "../updates/updateSignature.ts";

const inheritedPath = process.env.PATH ?? "";

describe("ElectronUpdater .deb install", () => {
  it.live("refuses to install a downloaded .deb, never runs dpkg, and keeps running", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-deb-install-" });
      const bin = path.join(dir, "bin");
      const ranPath = path.join(dir, "ran");
      yield* fileSystem.makeDirectory(bin);
      for (const name of ["pkexec", "dpkg", "apt-get"]) {
        yield* fileSystem.writeFileString(
          path.join(bin, name),
          `#!/bin/bash\necho ${name} >> '${ranPath}'\n`,
        );
        yield* fileSystem.chmod(path.join(bin, name), 0o755);
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => vi.stubEnv("PATH", `${bin}:${inheritedPath}`)),
        () => Effect.sync(() => vi.unstubAllEnvs()),
      );

      if (HostProcess.Platform.defaultValue() === "linux") {
        assert.instanceOf(autoUpdater, DebUpdater);
      }
      autoUpdater.logger = null;
      Object.assign(autoUpdater, {
        downloadedUpdateHelper: {
          file: path.join(dir, "t3-code_1.0.1_amd64.deb"),
          downloadedFileInfo: { isAdminRightsRequired: false },
        },
      });
      let quits = 0;
      electronApp.onQuit = () => {
        quits += 1;
      };

      const electronUpdater = yield* ElectronUpdater.ElectronUpdater;
      const error = yield* Effect.flip(
        electronUpdater.quitAndInstall({ isSilent: true, isForceRunAfter: true }),
      );

      assert.instanceOf(error.cause, UpdateNotVerifiedError);
      assert.strictEqual(error.message, UNVERIFIED_UPDATE_MESSAGE);
      assert.isFalse(yield* fileSystem.exists(ranPath));
      assert.strictEqual(quits, 0);
      assert.strictEqual(electronApp.relaunches, 0);
      assert.isTrue(yield* electronUpdater.manualOnly);
    }).pipe(Effect.provide([ElectronUpdater.layer, NodeServices.layer])),
  );
});
