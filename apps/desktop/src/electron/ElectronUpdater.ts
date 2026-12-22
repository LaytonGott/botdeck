// @effect-diagnostics nodeBuiltinImport:off -- Locates the running macOS app bundle.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";

import * as NodePath from "node:path";
import * as Electron from "electron";
import {
  downloadMacUpdate,
  downloadSquirrelUpdate,
  macInstallMode,
} from "../updates/macSelfUpdate.ts";
import {
  downloadSignedUpdate,
  RELEASES_URL,
  UpdateNotVerifiedError,
  type UpdateVerifier,
} from "../updates/updateSignature.ts";
import { UPDATE_SIGNING_PUBLIC_KEY } from "../updates/updateSigningKey.ts";
import { autoUpdater, MacUpdater, NsisUpdater } from "electron-updater";

const verifier: UpdateVerifier = {
  publicKey: UPDATE_SIGNING_PUBLIC_KEY,
  fetch: (url) => Electron.net.fetch(url),
};

let installDownloaded: ((silent: boolean, forceRun: boolean) => Promise<void>) | undefined;

function quitAfterLaunch() {
  Electron.autoUpdater.emit("before-quit-for-update");
  Electron.app.quit();
}

function runningMacBundle() {
  const bundle = NodePath.resolve(process.execPath, "../../..");
  if (!bundle.endsWith(".app")) throw new Error("Cannot locate the running app bundle");
  return bundle;
}

function supportsSignedUpdates() {
  return (
    verifier.publicKey !== null &&
    ((HostProcess.Platform.defaultValue() === "darwin" && autoUpdater instanceof MacUpdater) ||
      (HostProcess.Platform.defaultValue() === "win32" && autoUpdater instanceof NsisUpdater))
  );
}

async function isManualOnly() {
  if (!supportsSignedUpdates()) return true;
  return (
    autoUpdater instanceof MacUpdater &&
    (await macInstallMode(runningMacBundle(), async () => {})) === "manual"
  );
}

async function downloadUpdate() {
  installDownloaded = undefined;
  const openExternal = (url: string) => Electron.shell.openExternal(url);
  if (!supportsSignedUpdates()) {
    await openExternal(RELEASES_URL);
    return "manual" as const;
  }
  if (autoUpdater instanceof MacUpdater) {
    const bundle = runningMacBundle();
    const mode = await macInstallMode(bundle, openExternal);
    if (mode === "manual") return "manual" as const;
    if (mode === "squirrel") {
      installDownloaded = await downloadSquirrelUpdate(autoUpdater, verifier);
      return;
    }
    const restart = await downloadMacUpdate(autoUpdater, bundle, verifier);
    installDownloaded = async () => {
      await restart();
      quitAfterLaunch();
    };
    return;
  }
  const launch = await downloadSignedUpdate(autoUpdater, verifier);
  installDownloaded = async (silent, forceRun) => {
    await launch(silent, forceRun);
    quitAfterLaunch();
  };
}

type AutoUpdater = typeof autoUpdater;
const isUpdateNotVerifiedError = Schema.is(UpdateNotVerifiedError);

export type ElectronUpdaterFeedUrl = Parameters<AutoUpdater["setFeedURL"]>[0];

export class ElectronUpdaterCheckForUpdatesError extends Schema.TaggedError<ElectronUpdaterCheckForUpdatesError>()(
  "ElectronUpdaterCheckForUpdatesError",
  {
    channel: Schema.NullOr(Schema.String),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Electron updater failed to check for updates on channel ${this.channel ?? "default"}.`;
  }
}

export class ElectronUpdaterDownloadUpdateError extends Schema.TaggedError<ElectronUpdaterDownloadUpdateError>()(
  "ElectronUpdaterDownloadUpdateError",
  {
    channel: Schema.NullOr(Schema.String),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    if (isUpdateNotVerifiedError(this.cause)) return this.cause.message;
    return `Electron updater failed to download the update on channel ${this.channel ?? "default"}.`;
  }
}

export class ElectronUpdaterQuitAndInstallError extends Schema.TaggedError<ElectronUpdaterQuitAndInstallError>()(
  "ElectronUpdaterQuitAndInstallError",
  {
    channel: Schema.NullOr(Schema.String),
    isSilent: Schema.Boolean,
    isForceRunAfter: Schema.Boolean,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    if (isUpdateNotVerifiedError(this.cause)) return this.cause.message;
    return `Electron updater failed to quit and install the update on channel ${this.channel ?? "default"} (silent: ${this.isSilent}, force run after: ${this.isForceRunAfter}).`;
  }
}

export const ElectronUpdaterError = Schema.Union([
  ElectronUpdaterCheckForUpdatesError,
  ElectronUpdaterDownloadUpdateError,
  ElectronUpdaterQuitAndInstallError,
]);
export type ElectronUpdaterError = typeof ElectronUpdaterError.Type;

export class ElectronUpdater extends Context.Service<
  ElectronUpdater,
  {
    readonly setFeedURL: (options: ElectronUpdaterFeedUrl) => Effect.Effect<void>;
    readonly setAutoDownload: (value: boolean) => Effect.Effect<void>;
    readonly setAutoInstallOnAppQuit: (value: boolean) => Effect.Effect<void>;
    readonly setChannel: (channel: string) => Effect.Effect<void>;
    readonly setAllowPrerelease: (value: boolean) => Effect.Effect<void>;
    readonly allowDowngrade: Effect.Effect<boolean>;
    readonly setAllowDowngrade: (value: boolean) => Effect.Effect<void>;
    readonly setFullChangelog: (value: boolean) => Effect.Effect<void>;
    readonly setDisableDifferentialDownload: (value: boolean) => Effect.Effect<void>;
    readonly checkForUpdates: Effect.Effect<void, ElectronUpdaterCheckForUpdatesError>;
    /** True when this machine can only get updates from the Releases page. */
    readonly manualOnly: Effect.Effect<boolean>;
    readonly downloadUpdate: Effect.Effect<void | "manual", ElectronUpdaterDownloadUpdateError>;
    readonly quitAndInstall: (options: {
      readonly isSilent: boolean;
      readonly isForceRunAfter: boolean;
    }) => Effect.Effect<void, ElectronUpdaterQuitAndInstallError>;
    readonly on: <Args extends ReadonlyArray<unknown>>(
      eventName: string,
      listener: (...args: Args) => void,
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("@t3tools/desktop/electron/ElectronUpdater") {}

/** @public */
export const make = ElectronUpdater.of({
  setFeedURL: Effect.fn("ElectronUpdater.setFeedURL")(function (options) {
    return Effect.suspend(() => {
      autoUpdater.setFeedURL(options);
      return Effect.void;
    });
  }),
  setAutoDownload: Effect.fn("ElectronUpdater.setAutoDownload")(function (value) {
    return Effect.suspend(() => {
      autoUpdater.autoDownload = value;
      return Effect.void;
    });
  }),
  setAutoInstallOnAppQuit: Effect.fn("ElectronUpdater.setAutoInstallOnAppQuit")(function (value) {
    return Effect.suspend(() => {
      autoUpdater.autoInstallOnAppQuit = value;
      return Effect.void;
    });
  }),
  setChannel: Effect.fn("ElectronUpdater.setChannel")(function (channel) {
    return Effect.suspend(() => {
      autoUpdater.channel = channel;
      return Effect.void;
    });
  }),
  setAllowPrerelease: Effect.fn("ElectronUpdater.setAllowPrerelease")(function (value) {
    return Effect.suspend(() => {
      autoUpdater.allowPrerelease = value;
      return Effect.void;
    });
  }),
  allowDowngrade: Effect.sync(() => autoUpdater.allowDowngrade),
  setAllowDowngrade: Effect.fn("ElectronUpdater.setAllowDowngrade")(function (value) {
    return Effect.suspend(() => {
      autoUpdater.allowDowngrade = value;
      return Effect.void;
    });
  }),
  setFullChangelog: Effect.fn("ElectronUpdater.setFullChangelog")(function (value) {
    return Effect.suspend(() => {
      autoUpdater.fullChangelog = value;
      return Effect.void;
    });
  }),
  setDisableDifferentialDownload: Effect.fn("ElectronUpdater.setDisableDifferentialDownload")(
    function (value) {
      return Effect.suspend(() => {
        autoUpdater.disableDifferentialDownload = value;
        return Effect.void;
      });
    },
  ),
  checkForUpdates: Effect.suspend(() => {
    const channel = autoUpdater.channel;
    return Effect.tryPromise({
      try: () => autoUpdater.checkForUpdates(),
      catch: (cause) => new ElectronUpdaterCheckForUpdatesError({ channel, cause }),
    }).pipe(Effect.asVoid);
  }),
  manualOnly: Effect.promise(() => isManualOnly().catch(() => true)),
  downloadUpdate: Effect.suspend(() => {
    const channel = autoUpdater.channel;
    return Effect.tryPromise({
      try: downloadUpdate,
      catch: (cause) => new ElectronUpdaterDownloadUpdateError({ channel, cause }),
    });
  }),
  quitAndInstall: Effect.fn("ElectronUpdater.quitAndInstall")(function ({
    isSilent,
    isForceRunAfter,
  }) {
    return Effect.suspend(() => {
      const channel = autoUpdater.channel;
      const install = installDownloaded;
      return Effect.tryPromise({
        try: async () => {
          if (!supportsSignedUpdates() || !install) {
            throw new UpdateNotVerifiedError({ reason: "no signed update is available" });
          }
          await install(isSilent, isForceRunAfter);
        },
        catch: (cause) =>
          new ElectronUpdaterQuitAndInstallError({
            channel,
            isSilent,
            isForceRunAfter,
            cause,
          }),
      });
    });
  }),
  on: Effect.fn("ElectronUpdater.on")(function (eventName, listener) {
    const eventTarget = autoUpdater as unknown as {
      on: (eventName: string, listener: (...args: Array<unknown>) => void) => void;
      removeListener: (eventName: string, listener: (...args: Array<unknown>) => void) => void;
    };
    const untypedListener = listener as unknown as (...args: Array<unknown>) => void;
    return Effect.acquireRelease(
      Effect.sync(() => {
        eventTarget.on(eventName, untypedListener);
      }),
      () =>
        Effect.sync(() => {
          eventTarget.removeListener(eventName, untypedListener);
        }),
    ).pipe(Effect.asVoid);
  }),
});

export const layer = Layer.succeed(ElectronUpdater, make);
