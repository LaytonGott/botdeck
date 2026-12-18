import type { MacUpdater, UpdateDownloadedEvent } from "electron-updater";
import { describe, expect, it, vi } from "vite-plus/test";
import { downloadMacUpdate, macInstallMode, quarantineArgs, swapScript } from "./macSelfUpdate.ts";

const bundle = "/Applications/Emma's BotDeck $(echo nope).app";

describe("BotDeck Mac updates", () => {
  it("retains the selected ZIP checksum through Restart and aborts before extraction on mismatch", async () => {
    const event = { downloadedFile: import.meta.filename, version: "1.1.0" };
    class TestUpdater {
      emit = vi.fn();
      async updateDownloaded(_file: unknown, _event: Partial<UpdateDownloadedEvent>) {
        throw new Error("Unexpected Squirrel handoff");
      }
      async downloadUpdate() {
        await this.updateDownloaded(
          {
            info: { sha512: "wrong" },
            url: new URL("https://example.org/BotDeck-1.1.0-arm64-mac.zip"),
          },
          event,
        );
      }
    }
    const updater = new TestUpdater();
    const restart = await downloadMacUpdate(updater as unknown as MacUpdater, bundle);
    expect(updater.emit).toHaveBeenCalledWith("update-downloaded", event);
    expect(updater.updateDownloaded).toBe(TestUpdater.prototype.updateDownloaded);
    await expect(restart()).rejects.toThrow("SHA-512 mismatch");
  });

  it("passes quarantine and swap paths as literal arguments", () => {
    expect(quarantineArgs(bundle)).toEqual(["-dr", "com.apple.quarantine", bundle]);
    expect(swapScript).toContain('kill -0 "$1"');
    expect(swapScript).toContain('/bin/mv "$2" "$old"');
    expect(swapScript).toContain('/bin/mv "$3" "$2"');
    expect(swapScript).toContain('/usr/bin/open -n "$2"');
    expect(swapScript).toContain('/bin/mv "$old" "$2"');
  });

  it.each(["", "Signature=adhoc"])("swaps a writable unsigned app (%s)", async (signature) => {
    const open = vi.fn();
    expect(
      await macInstallMode(
        bundle,
        open,
        async () => signature,
        async () => {},
      ),
    ).toBe("swap");
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the release page for a read-only installation", async () => {
    const open = vi.fn();
    const mode = await macInstallMode(
      bundle,
      open,
      async () => "",
      async () => {
        throw new Error("EROFS");
      },
    );
    expect(mode).toBe("manual");
    expect(open).toHaveBeenCalledWith("https://github.com/LaytonGott/botdeck/releases/latest");
  });

  it("leaves Developer ID builds on Squirrel", async () => {
    const writable = vi.fn();
    expect(
      await macInstallMode(
        bundle,
        vi.fn(),
        async () => "Authority=Developer ID Application: Example",
        writable,
      ),
    ).toBe("squirrel");
    expect(writable).not.toHaveBeenCalled();
  });
});
