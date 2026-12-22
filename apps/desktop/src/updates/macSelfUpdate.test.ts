// @effect-diagnostics nodeBuiltinImport:off -- Builds throwaway Ed25519 keys and update archives.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { MacUpdater, UpdateDownloadedEvent } from "electron-updater";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vite-plus/test";
import {
  downloadMacUpdate,
  downloadSquirrelUpdate,
  type FolderCheck,
  macInstallMode,
  privateInstallPath,
  quarantineArgs,
  swapScript,
} from "./macSelfUpdate.ts";
import {
  sha512File,
  signatureUrl,
  signUpdateDigest,
  UNVERIFIED_UPDATE_MESSAGE,
  UpdateNotVerifiedError,
} from "./updateSignature.ts";

const bundle = "/Applications/Emma's BotDeck $(echo nope).app";
const signer = NodeCrypto.generateKeyPairSync("ed25519");
const stranger = NodeCrypto.generateKeyPairSync("ed25519");
const publicKey = signer.publicKey.export({ type: "spki", format: "pem" }).toString();
const zipUrl = new URL(
  "https://github.com/LaytonGott/botdeck/releases/download/v1.2.0/BotDeck-1.2.0-arm64-mac.zip",
);
const me = 501;
type Owner = { readonly uid: number; readonly mode: number; readonly acl?: string };
const mallory = " 0: user:mallory allow list,add_file,search,delete,add_subdirectory,delete_child";

// Every folder is the user's, private and without ACL entries unless `owners` says otherwise (by
// path, or ".botdeck-" for the staging folder).
function folderCheck(
  owners: Record<string, Owner> = {},
): FolderCheck & { readonly stat: Mock<FolderCheck["stat"]> } {
  return {
    uid: me,
    stat: vi.fn<FolderCheck["stat"]>(async (path) => {
      const owner = ownerOf(path);
      return { uid: owner.uid, mode: 0o40000 | owner.mode, isDirectory: () => true };
    }),
    realpath: async (path) => path,
    writable: async () => {},
    acl: async (path) =>
      [
        `drwx------${ownerOf(path).acl ? "+" : ""} 2 emma staff 64 Dec 20 10:00 ${path}`,
        ownerOf(path).acl,
      ]
        .filter(Boolean)
        .join("\n"),
  };
  function ownerOf(path: string): Owner {
    const name = NodePath.basename(path).startsWith(".botdeck-") ? ".botdeck-" : path;
    return owners[name] ?? { uid: me, mode: 0o700 };
  }
}

const serveSignature = (body: string | null) =>
  vi.fn(async (url: string) =>
    body !== null && url === signatureUrl(zipUrl)
      ? new Response(body)
      : new Response("Not Found", { status: 404 }),
  );

describe("BotDeck Mac update signatures", () => {
  let dir: string;
  let archive: string;
  let installedBundle: string;

  beforeEach(async () => {
    dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-mac-signature-"));
    archive = NodePath.join(dir, "BotDeck-1.2.0-arm64-mac.zip");
    installedBundle = NodePath.join(dir, "BotDeck.app");
    await NodeFSP.writeFile(archive, "BotDeck 1.2.0 archive");
  });

  afterEach(async () => {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  });

  const sign = async (key = signer.privateKey) => signUpdateDigest(await sha512File(archive), key);

  async function restartWith(
    signature: string | null,
    key: string | null = publicKey,
    check = folderCheck(),
  ) {
    const sha512 = (await sha512File(archive)).toString("base64");
    class TestUpdater {
      emit = vi.fn();
      async updateDownloaded(_file: unknown, _event: Partial<UpdateDownloadedEvent>) {
        throw new Error("Unexpected Squirrel handoff");
      }
      async downloadUpdate() {
        await this.updateDownloaded(
          { info: { sha512 }, url: zipUrl },
          { downloadedFile: archive, version: "1.2.0" },
        );
      }
    }
    const run = vi.fn(async (command: string, _args: Array<string>, fd?: number) => {
      await NodeFSP.writeFile(archive, "replaced after verification");
      expect(NodeFS.readFileSync(fd!, "utf8")).toBe("BotDeck 1.2.0 archive");
      throw new Error(`stopped at ${command}`);
    });
    const restart = await downloadMacUpdate(
      new TestUpdater() as unknown as MacUpdater,
      installedBundle,
      { publicKey: key, fetch: serveSignature(signature) },
      run,
      check,
    );
    return { restart, run };
  }

  it("extracts an archive signed with the bundled key", async () => {
    const { restart, run } = await restartWith(await sign());
    await expect(restart()).rejects.toThrow("stopped at /usr/bin/ditto");
    expect(run).toHaveBeenCalledWith(
      "/usr/bin/ditto",
      expect.arrayContaining(["-x", "/dev/fd/3"]),
      expect.any(Number),
    );
  });

  it("extracts into an owner-only staging folder beside the app", async () => {
    const check = folderCheck();
    const { restart, run } = await restartWith(await sign(), publicKey, check);
    await expect(restart()).rejects.toThrow("stopped at /usr/bin/ditto");
    const stage = run.mock.calls[0]![1].at(-1)!;
    expect(NodePath.dirname(stage)).toBe(dir);
    expect(NodePath.basename(stage)).toMatch(/^\.botdeck-/);
    expect(check.stat).toHaveBeenCalledWith(stage);
    expect(NodeFS.existsSync(stage)).toBe(false);
  });

  it("refuses to extract into a staging folder others can open", async () => {
    const check = folderCheck({ ".botdeck-": { uid: me, mode: 0o755 } });
    const { restart, run } = await restartWith(await sign(), publicKey, check);
    await expect(restart()).rejects.toThrow("staging is not private");
    expect(run).not.toHaveBeenCalled();
    expect((await NodeFSP.readdir(dir)).filter((name) => name.startsWith(".botdeck-"))).toEqual([]);
  });

  it("refuses to extract into a staging folder that inherits another account's access", async () => {
    const check = folderCheck({
      ".botdeck-": {
        uid: me,
        mode: 0o700,
        acl: " 0: user:mallory inherited allow list,add_file,delete_child,file_inherit,directory_inherit",
      },
    });
    const { restart, run } = await restartWith(await sign(), publicKey, check);
    await expect(restart()).rejects.toThrow("staging is not private");
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["writable by others", { uid: me, mode: 0o777 }],
    ["owned by someone else", { uid: 0, mode: 0o755 }],
    ["writable by another account through an ACL", { uid: me, mode: 0o755, acl: mallory }],
  ])("refuses to extract when the install folder is %s", async (_case, owner) => {
    const { restart, run } = await restartWith(
      await sign(),
      publicKey,
      folderCheck({ [dir]: owner }),
    );
    await expect(restart()).rejects.toThrow("install folder is shared");
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing .sig", async () => null],
    ["a bad signature", async () => NodeCrypto.randomBytes(64).toString("base64")],
    ["a signature from another key", () => sign(stranger.privateKey)],
  ])("refuses to extract with %s", async (_case, signature) => {
    const { restart, run } = await restartWith(await signature());
    const refused = restart();
    await expect(refused).rejects.toBeInstanceOf(UpdateNotVerifiedError);
    await expect(refused).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses to extract an archive changed after signing", async () => {
    const { restart, run } = await restartWith(await sign());
    await NodeFSP.appendFile(archive, " tampered");
    await expect(restart()).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(run).not.toHaveBeenCalled();
  });

  function squirrelDownload(signature: string | null) {
    const handoff = vi.fn(async (_file: unknown, _event: { downloadedFile: string }) => {});
    const server = new NodeEvents.EventEmitter();
    const quitAndInstall = vi.fn(() => server.emit("close"));
    class SquirrelUpdater {
      server = server;
      updateDownloaded = handoff;
      quitAndInstall = quitAndInstall;
      async downloadUpdate() {
        await this.updateDownloaded(
          { url: zipUrl, info: { sha512: (await sha512File(archive)).toString("base64") } },
          { downloadedFile: archive },
        );
      }
    }
    const download = downloadSquirrelUpdate(new SquirrelUpdater() as unknown as MacUpdater, {
      publicKey,
      fetch: serveSignature(signature),
    });
    return { download, handoff, quitAndInstall };
  }

  it("hands Squirrel a ZIP signed with the bundled key", async () => {
    const { download, handoff, quitAndInstall } = squirrelDownload(await sign());
    const restart = await download;
    await NodeFSP.writeFile(archive, "replacement");
    const path = handoff.mock.calls[0]![1].downloadedFile;
    expect(path).toMatch(/^\/dev\/fd\/\d+$/);
    expect(NodeFS.readFileSync(Number(NodePath.basename(path)), "utf8")).toBe(
      "BotDeck 1.2.0 archive",
    );
    await restart();
    expect(quitAndInstall).toHaveBeenCalledOnce();
    expect(handoff).toHaveBeenCalledOnce();
  });

  it.each([
    ["a missing .sig", async (): Promise<string | null> => null],
    ["a signature from another key", (): Promise<string | null> => sign(stranger.privateKey)],
  ])("never hands Squirrel a ZIP with %s", async (_case, signature) => {
    const { download, handoff } = squirrelDownload(await signature());
    await expect(download).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(handoff).not.toHaveBeenCalled();
  });

  it("refuses to extract while the signing key is a placeholder", async () => {
    const { restart, run } = await restartWith(await sign(), null);
    await expect(restart()).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(run).not.toHaveBeenCalled();
  });
});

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
    const signature = signUpdateDigest(await sha512File(event.downloadedFile), signer.privateKey);
    const restart = await downloadMacUpdate(updater as unknown as MacUpdater, bundle, {
      publicKey,
      fetch: async () => new Response(signature),
    });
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
    const guard = swapScript.indexOf('[ "$(/usr/bin/stat -f %Lp "$4")" = 700 ] || refuse');
    expect(guard).toBeGreaterThan(swapScript.indexOf('kill -0 "$1"'));
    expect(guard).toBeLessThan(swapScript.indexOf('/bin/mv "$3" "$2"'));
    expect(swapScript).toContain('[ -O "$4" ] || refuse');
    const replace = swapScript.indexOf('/bin/mv "$2" "$old"');
    for (const check of [
      'acl_grants "$4" && refuse',
      '[ -O "$folder" ] || refuse',
      'mode="$(/usr/bin/stat -f %Lp "$folder")" || refuse',
      "in [0-7][0145][0145]) ;; *) refuse ;; esac",
      'acl_grants "$folder" && refuse',
    ]) {
      expect(swapScript.indexOf(check)).toBeGreaterThan(swapScript.indexOf('kill -0 "$1"'));
      expect(swapScript.indexOf(check)).toBeLessThan(replace);
    }
    expect(swapScript).toContain(`/usr/bin/grep -Eq '^ *[0-9]+: .* allow'`);
  });

  // NEEDS-A-MAC: spawns sh; runs on macOS.
  describe.skipIf(HostProcess.Platform.defaultValue() === "win32")("after BotDeck exits", () => {
    let root: string;
    beforeEach(async () => {
      const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-swap-test-"));
      root = dir.replaceAll("\\", "/");
    });
    afterEach(async () => {
      await NodeFSP.rm(root, { recursive: true, force: true });
    });

    // Runs the real script with every absolute command replaced by a stub that only logs, so a
    // failed folder check can be told apart from a move or a launch.
    async function runSwap(folder: { mode?: string; acl?: string }) {
      const install = NodePath.posix.join(root, "Applications");
      const stage = NodePath.posix.join(install, ".botdeck-stage");
      await NodeFSP.mkdir(stage, { recursive: true, mode: 0o700 });
      const log = NodePath.posix.join(root, "log");
      const stubs = `
stub() { printf '%s\\n' "$*" >> "$LOG"; }
fake_stat() {
  if [ "$3" = "$STAGE" ]; then echo 700; elif [ -n "$FOLDER_MODE" ]; then echo "$FOLDER_MODE"; else return 1; fi
}
fake_ls() {
  echo "drwx------ 2 emma staff 64 Dec 20 10:00 $2"
  if [ "$2" = "$INSTALL" ] && [ -n "$FOLDER_ACL" ]; then echo "$FOLDER_ACL"; fi
}
`;
      const script = swapScript
        .replaceAll("/usr/bin/open", "stub open")
        .replaceAll("/bin/mv", "stub mv")
        .replaceAll("/bin/rmdir", "stub rmdir")
        .replaceAll("/bin/rm ", "stub rm ")
        .replaceAll("/usr/bin/stat", "fake_stat")
        .replaceAll("/bin/ls", "fake_ls")
        .replaceAll("/usr/bin/grep", "grep")
        .replaceAll("/usr/bin/dirname", "dirname");
      expect(script).not.toMatch(/\/(usr\/)?bin\//);
      const child = NodeChildProcess.spawn(
        "sh",
        [
          "-c",
          stubs + script,
          "botdeck-update",
          "not-a-pid",
          NodePath.posix.join(install, "BotDeck.app"),
          NodePath.posix.join(stage, "BotDeck.app"),
          stage,
        ],
        {
          stdio: "ignore",
          env: {
            ...process.env,
            LOG: log,
            STAGE: stage,
            INSTALL: install,
            FOLDER_MODE: folder.mode ?? "",
            FOLDER_ACL: folder.acl ?? "",
          },
        },
      );
      const code = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
      const calls = await NodeFSP.readFile(log, "utf8").catch(() => "");
      return { code, calls: calls.split("\n").filter(Boolean) };
    }

    // NEEDS-A-MAC: spawns sh; runs on macOS.
    it("replaces and opens the app when the install folder is private", async () => {
      const { code, calls } = await runSwap({ mode: "755" });
      expect(code).toBe(0);
      expect(calls.map((call) => call.split(" ")[0])).toEqual(["mv", "mv", "open", "rm", "rmdir"]);
    });

    it.each([
      // NEEDS-A-MAC: spawns sh; runs on macOS.
      ["writable by its group", { mode: "775" }],
      // NEEDS-A-MAC: spawns sh; runs on macOS.
      ["writable by others", { mode: "757" }],
      // NEEDS-A-MAC: spawns sh; runs on macOS.
      ["not checkable", {}],
      // NEEDS-A-MAC: spawns sh; runs on macOS.
      ["shared by an ACL", { mode: "755", acl: mallory }],
    ])("moves and opens nothing when the install folder is %s", async (_case, folder) => {
      const { code, calls } = await runSwap(folder);
      expect(code).toBe(1);
      expect(calls).toEqual([]);
    });
  });

  it.each(["", "Signature=adhoc"])("swaps a private unsigned app (%s)", async (signature) => {
    const open = vi.fn();
    expect(await macInstallMode(bundle, open, async () => signature, folderCheck())).toBe("swap");
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the release page for a read-only installation", async () => {
    const open = vi.fn();
    const check = {
      ...folderCheck(),
      writable: async () => {
        throw new Error("EROFS");
      },
    };
    const mode = await macInstallMode(bundle, open, async () => "", check);
    expect(mode).toBe("manual");
    expect(open).toHaveBeenCalledWith("https://github.com/LaytonGott/botdeck/releases/latest");
  });

  it.each([
    ["writable by its group", { "/Applications": { uid: me, mode: 0o775 } }],
    ["writable by everyone", { "/Applications": { uid: me, mode: 0o757 } }],
    ["owned by another user", { "/Applications": { uid: 502, mode: 0o755 } }],
    ["owned by root, like /Applications", { "/Applications": { uid: 0, mode: 0o775 } }],
    ["inside a folder others can write", { "/": { uid: 0, mode: 0o777 } }],
    ["inside another user's folder", { "/": { uid: 502, mode: 0o755 } }],
    [
      "writable by another account through an ACL",
      { "/Applications": { uid: me, mode: 0o755, acl: mallory } },
    ],
    ["inside a folder an ACL lets others change", { "/": { uid: 0, mode: 0o755, acl: mallory } }],
  ])("opens the release page when the install folder is %s", async (_case, owners) => {
    const open = vi.fn();
    expect(await macInstallMode(bundle, open, async () => "", folderCheck(owners))).toBe("manual");
    expect(open).toHaveBeenCalledWith("https://github.com/LaytonGott/botdeck/releases/latest");
  });

  it("swaps when the only ACL entries deny access", async () => {
    const open = vi.fn();
    const homeDeny = " 0: group:everyone deny delete";
    const check = folderCheck({ "/Applications": { uid: me, mode: 0o755, acl: homeDeny } });
    expect(await macInstallMode(bundle, open, async () => "", check)).toBe("swap");
    expect(open).not.toHaveBeenCalled();
  });

  it("checks the resolved install folder and every folder above it", async () => {
    const check = {
      ...folderCheck({ "/": { uid: 0, mode: 0o755 } }),
      realpath: async () => "/Users/emma/Applications",
    };
    expect(await privateInstallPath(bundle, check)).toBe(
      NodePath.join("/Users/emma/Applications", NodePath.basename(bundle)),
    );
    expect(check.stat.mock.calls.map(([path]) => path)).toEqual([
      "/Users/emma/Applications",
      NodePath.dirname("/Users/emma/Applications"),
      NodePath.dirname(NodePath.dirname("/Users/emma/Applications")),
      NodePath.dirname(NodePath.dirname(NodePath.dirname("/Users/emma/Applications"))),
    ]);
  });

  it("leaves Developer ID builds on Squirrel", async () => {
    const check = folderCheck();
    expect(
      await macInstallMode(
        bundle,
        vi.fn(),
        async () => "Authority=Developer ID Application: Example",
        check,
      ),
    ).toBe("squirrel");
    expect(check.stat).not.toHaveBeenCalled();
  });
});
