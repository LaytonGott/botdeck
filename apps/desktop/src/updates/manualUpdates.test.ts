import * as Effect from "effect/Effect";
import { it } from "@effect/vitest";
import { expect, vi } from "vite-plus/test";
import { RELEASES_URL, UNVERIFIED_UPDATE_MESSAGE } from "./updateSignature.ts";

const mocks = vi.hoisted(() => ({
  key: "configured" as string | null,
  openExternal: vi.fn(async () => {}),
  downloadUpdate: vi.fn(),
  quitAndInstall: vi.fn(),
}));
vi.mock("electron", () => ({ shell: { openExternal: mocks.openExternal } }));
vi.mock("electron-updater", () => ({
  autoUpdater: { channel: null, ...mocks },
  MacUpdater: vi.fn(),
  get NsisUpdater() {
    return mocks.key === null ? Object : vi.fn();
  },
}));
vi.mock("./updateSigningKey.ts", () => ({
  get UPDATE_SIGNING_PUBLIC_KEY() {
    return mocks.key;
  },
}));

it.effect.each(["configured", null])(
  "uses Releases for an unsupported updater or missing key (%s)",
  (key) =>
    Effect.gen(function* () {
      vi.clearAllMocks();
      mocks.key = key;
      vi.resetModules();
      const { make } = yield* Effect.promise(() => import("../electron/ElectronUpdater.ts"));
      expect(yield* make.manualOnly).toBe(true);
      expect(mocks.openExternal).not.toHaveBeenCalled();
      expect(yield* make.downloadUpdate).toBe("manual");
      expect(mocks.openExternal).toHaveBeenCalledWith(RELEASES_URL);
      const error = yield* Effect.flip(
        make.quitAndInstall({ isSilent: true, isForceRunAfter: true }),
      );
      expect(error.message).toBe(UNVERIFIED_UPDATE_MESSAGE);
      expect(mocks.downloadUpdate).not.toHaveBeenCalled();
      expect(mocks.quitAndInstall).not.toHaveBeenCalled();
    }),
);
