// @effect-diagnostics nodeBuiltinImport:off -- Builds throwaway Ed25519 keys and installer files.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  downloadSignedUpdate,
  RELEASES_URL,
  launchLockedInstaller,
  sha512File,
  signatureUrl,
  signUpdateDigest,
  UNVERIFIED_UPDATE_MESSAGE,
  UpdateNotVerifiedError,
} from "./updateSignature.ts";
import { UPDATE_SIGNING_PUBLIC_KEY } from "./updateSigningKey.ts";

const signer = NodeCrypto.generateKeyPairSync("ed25519");
const stranger = NodeCrypto.generateKeyPairSync("ed25519");
const publicKey = signer.publicKey.export({ type: "spki", format: "pem" }).toString();
const fileUrl = new URL(
  "https://github.com/LaytonGott/botdeck/releases/download/v1.2.0/BotDeck-Setup-1.2.0.exe",
);

const serveSignature = (body: string | null) =>
  vi.fn(async (url: string) =>
    body !== null && url === signatureUrl(fileUrl)
      ? new Response(body)
      : new Response("Not Found", { status: 404 }),
  );

class FakeNsisUpdater {
  installerPath: string | null = null;
  readonly launch = vi.fn(async (_file: string, _digest: Buffer, _args: string[]) => {});
  readonly installer: string;
  constructor(installer: string) {
    this.installer = installer;
  }
  async executeDownload(_task: { readonly fileInfo: { readonly url: URL } }) {
    this.installerPath = this.installer;
    return [this.installer];
  }
  async downloadUpdate() {
    return this.executeDownload({ fileInfo: { url: fileUrl } });
  }
}

let dir: string;
let installer: string;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-update-signature-"));
  installer = NodePath.join(dir, "BotDeck-Setup-1.2.0.exe");
  await NodeFSP.writeFile(installer, "BotDeck installer 1.2.0");
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

const sign = async (key = signer.privateKey) => signUpdateDigest(await sha512File(installer), key);

describe("BotDeck Windows update signatures", () => {
  it("installs an installer signed with the bundled key", async () => {
    const updater = new FakeNsisUpdater(installer);
    const fetch = serveSignature(`${await sign()}\n`);
    const install = await downloadSignedUpdate(updater, { publicKey, fetch }, updater.launch);
    expect(updater.executeDownload).toBe(FakeNsisUpdater.prototype.executeDownload);

    updater.launch.mockImplementationOnce(async (copy, digest) => {
      expect(copy).not.toBe(installer);
      await NodeFSP.writeFile(installer, "replaced");
      expect(await NodeFSP.readFile(copy, "utf8")).toBe("BotDeck installer 1.2.0");
      expect(await sha512File(copy)).toEqual(digest);
      await NodeFSP.rm(NodePath.dirname(copy), { recursive: true });
    });
    await install(true, true);
    expect(fetch).toHaveBeenCalledWith(`${fileUrl.href}.sig`);
    expect(updater.launch).toHaveBeenCalledWith(expect.any(String), expect.any(Buffer), [
      "--updated",
      "/S",
      "--force-run",
    ]);
  });

  it.each([
    ["a missing .sig", async () => null],
    ["a malformed .sig", async () => "not a signature"],
    ["a bad signature", async () => NodeCrypto.randomBytes(64).toString("base64")],
    ["a signature from another key", () => sign(stranger.privateKey)],
    [
      "a file changed after signing",
      async () => {
        const signature = await sign();
        await NodeFSP.appendFile(installer, " tampered");
        return signature;
      },
    ],
  ])("refuses to install with %s", async (_case, signature) => {
    const updater = new FakeNsisUpdater(installer);
    const fetch = serveSignature(await signature());
    const install = await downloadSignedUpdate(updater, { publicKey, fetch }, updater.launch);

    const refused = install(true, true);
    await expect(refused).rejects.toBeInstanceOf(UpdateNotVerifiedError);
    await expect(refused).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(UNVERIFIED_UPDATE_MESSAGE).toContain(RELEASES_URL);
    expect(updater.launch).not.toHaveBeenCalled();
  });

  it("refuses an oversized .sig without reading it all", async () => {
    const updater = new FakeNsisUpdater(installer);
    const fetch = serveSignature(`${await sign()}${" ".repeat(4096)}`);
    const install = await downloadSignedUpdate(updater, { publicKey, fetch }, updater.launch);
    await expect(install(true, true)).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(updater.launch).not.toHaveBeenCalled();
  });

  it("refuses when the installer is gone", async () => {
    const updater = new FakeNsisUpdater(installer);
    const install = await downloadSignedUpdate(updater, {
      publicKey,
      fetch: serveSignature(await sign()),
    });
    updater.installerPath = null;
    await expect(install(true, true)).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(updater.launch).not.toHaveBeenCalled();
  });
});

describe("BotDeck update signing key", () => {
  it("never launches while the key is a placeholder", async () => {
    const updater = new FakeNsisUpdater(installer);
    const fetch = serveSignature(await sign());
    const install = await downloadSignedUpdate(updater, { publicKey: null, fetch }, updater.launch);
    await expect(install(true, true)).rejects.toThrow(UNVERIFIED_UPDATE_MESSAGE);
    expect(updater.launch).not.toHaveBeenCalled();
  });

  it.runIf(HostProcess.Platform.defaultValue() === "win32")(
    "rejects a staged replacement under the Windows launch lock",
    async () => {
      const stage = await NodeFSP.mkdtemp(NodePath.join(dir, "stage-"));
      const copy = NodePath.join(stage, "Setup.exe");
      await NodeFSP.copyFile(NodePath.join(process.env.SystemRoot!, "System32/where.exe"), copy);
      await expect(launchLockedInstaller(copy, await sha512File(installer), [])).rejects.toThrow(
        "Installer did not start",
      );
    },
  );

  it.runIf(HostProcess.Platform.defaultValue() === "win32")(
    "starts a matching executable through the locked launcher",
    async () => {
      const stage = await NodeFSP.mkdtemp(NodePath.join(dir, "stage-"));
      const copy = NodePath.join(stage, "Setup.exe");
      await NodeFSP.copyFile(NodePath.join(process.env.SystemRoot!, "System32/where.exe"), copy);
      const child = await launchLockedInstaller(copy, await sha512File(copy), ["/?"]);
      if (child.exitCode === null) {
        await new Promise((resolve) => child.once("close", resolve));
      }
    },
  );

  it.runIf(HostProcess.Platform.defaultValue() === "win32")(
    "keeps the staged installer locked until the installer exits",
    async () => {
      const stage = await NodeFSP.mkdtemp(NodePath.join(dir, "stage-"));
      const copy = NodePath.join(stage, "Setup.exe");
      const running = NodePath.join(dir, "running");
      const done = NodePath.join(dir, "done");
      const powershell = NodePath.join(
        process.env.SystemRoot!,
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      );
      await NodeFSP.copyFile(powershell, copy);
      // The stand-in installer marks itself running well after launch, then waits to be told
      // to exit, so the lock is checked long after the launcher could have let go of it.
      const marked = new Promise<void>((resolve) => {
        const watcher = NodeFS.watch(dir, (_event, name) => {
          if (name !== "running") return;
          watcher.close();
          resolve();
        });
      });
      const child = await launchLockedInstaller(copy, await sha512File(copy), [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `Start-Sleep -Seconds 1; New-Item '${running}' | Out-Null; while (-not (Test-Path '${done}')) { Start-Sleep -Milliseconds 50 }`,
      ]);
      const closed = new Promise((resolve) => child.once("close", resolve));
      try {
        await marked;
        expect(child.exitCode).toBeNull();
        await expect(NodeFSP.rename(copy, `${copy}.swapped`)).rejects.toThrow();
        await expect(NodeFSP.open(copy, "r+")).rejects.toThrow();
      } finally {
        await NodeFSP.writeFile(done, "");
        await closed;
      }
      expect(NodeFS.existsSync(stage)).toBe(false);
    },
  );

  it("bundles either the placeholder or an Ed25519 public key", () => {
    const key = UPDATE_SIGNING_PUBLIC_KEY;
    expect(key === null || NodeCrypto.createPublicKey(key).asymmetricKeyType === "ed25519").toBe(
      true,
    );
  });
});
