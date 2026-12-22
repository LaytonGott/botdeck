// @effect-diagnostics nodeBuiltinImport:off -- Builds a throwaway key and a fake release on disk.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  type Gh,
  ghEnvironment,
  isSignedUpdateFile,
  loadSigningKey,
  signRelease,
} from "./sign-botdeck-release.ts";

const release: Record<string, string> = {
  "BotDeck-Setup-1.2.0-x64.exe": "windows installer",
  "BotDeck-1.2.0-arm64-mac.zip": "arm64 archive",
  "BotDeck-1.2.0-x64-mac.zip": "x64 archive",
  "BotDeck-1.2.0-arm64.dmg": "disk image",
  "latest.yml": "version: 1.2.0",
};

// Mirrors the desktop app's check (apps/desktop/src/updates/updateSignature.ts verifyUpdateFile).
function verifies(content: string, signature: string, publicKey: NodeCrypto.KeyObject) {
  const text = signature.trim();
  return (
    /^[A-Za-z0-9+/]{86}==$/.test(text) &&
    NodeCrypto.verify(
      null,
      NodeCrypto.createHash("sha512").update(content).digest(),
      publicKey,
      Buffer.from(text, "base64"),
    )
  );
}

let dir: string;

beforeEach(async () => {
  dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-sign-release-"));
});

afterEach(async () => {
  await NodeFSP.rm(dir, { recursive: true, force: true });
});

function fakeGh(uploaded: Map<string, string>, draft = release): Gh {
  return async (args) => {
    const [, command] = args;
    if (command === "view") {
      return JSON.stringify({
        assets: Object.entries(draft).map(([name, body]) => ({
          name,
          size: Buffer.byteLength(body),
        })),
      });
    }
    if (command === "upload") {
      for (const file of args.filter((arg) => arg.endsWith(".sig"))) {
        uploaded.set(NodePath.basename(file), await NodeFSP.readFile(file, "utf8"));
      }
      return "";
    }
    throw new Error(`Unexpected gh ${args.join(" ")}`);
  };
}

const updateNames = Object.keys(release).filter(isSignedUpdateFile);

describe("sign-botdeck-release", () => {
  let reviewed: string;
  let workDir: string;
  let files: Array<string>;

  beforeEach(async () => {
    reviewed = NodePath.join(dir, "reviewed");
    workDir = NodePath.join(dir, "work");
    await NodeFSP.mkdir(reviewed);
    await NodeFSP.mkdir(workDir);
    files = [];
    for (const name of updateNames) {
      files.push(NodePath.join(reviewed, name));
      await NodeFSP.writeFile(NodePath.join(reviewed, name), release[name]!);
    }
  });

  const sign = (gh: Gh, privateKey: NodeCrypto.KeyObject, signed = files) =>
    signRelease({
      tag: "v1.2.0",
      repo: "LaytonGott/botdeck",
      files: signed,
      privateKey,
      gh,
      workDir,
    });

  it("signs each reviewed update file and the signatures verify", async () => {
    const { privateKey, publicKey } = NodeCrypto.generateKeyPairSync("ed25519");
    const uploaded = new Map<string, string>();

    await sign(fakeGh(uploaded), privateKey);

    expect([...uploaded.keys()].toSorted()).toEqual([
      "BotDeck-1.2.0-arm64-mac.zip.sig",
      "BotDeck-1.2.0-x64-mac.zip.sig",
      "BotDeck-Setup-1.2.0-x64.exe.sig",
    ]);
    for (const name of updateNames) {
      expect(verifies(release[name]!, uploaded.get(`${name}.sig`)!, publicKey)).toBe(true);
    }
    expect(await NodeFSP.readdir(reviewed)).toHaveLength(updateNames.length);

    const stranger = NodeCrypto.generateKeyPairSync("ed25519").publicKey;
    const exeSignature = uploaded.get("BotDeck-Setup-1.2.0-x64.exe.sig")!;
    expect(verifies(release["BotDeck-Setup-1.2.0-x64.exe"]!, exeSignature, stranger)).toBe(false);
    expect(verifies("windows installer, changed", exeSignature, publicKey)).toBe(false);
  });

  it("signs the reviewed bytes, never a copy of the draft changed after review", async () => {
    const { privateKey, publicKey } = NodeCrypto.generateKeyPairSync("ed25519");
    const uploaded = new Map<string, string>();
    const swapped = { ...release, "BotDeck-Setup-1.2.0-x64.exe": "windows installe!" };

    await sign(fakeGh(uploaded, swapped), privateKey);

    const signature = uploaded.get("BotDeck-Setup-1.2.0-x64.exe.sig")!;
    expect(verifies(release["BotDeck-Setup-1.2.0-x64.exe"]!, signature, publicKey)).toBe(true);
    expect(verifies(swapped["BotDeck-Setup-1.2.0-x64.exe"], signature, publicKey)).toBe(false);
  });

  it.each([
    ["a missing local file", async () => NodeFSP.rm(files[0]!)],
    [
      "a draft asset that no longer matches the local copy",
      async () => NodeFSP.appendFile(files[1]!, " plus changes"),
    ],
    ["an update file left out", async () => void files.pop()],
    [
      "a file that is not on the draft",
      async () => void files.push(NodePath.join(reviewed, "Other.exe")),
    ],
  ])("refuses %s and signs nothing", async (_case, change) => {
    const { privateKey } = NodeCrypto.generateKeyPairSync("ed25519");
    const uploaded = new Map<string, string>();
    const gh = vi.fn(fakeGh(uploaded));
    await change();

    await expect(sign(gh, privateKey)).rejects.toThrow();
    expect(gh).not.toHaveBeenCalledWith(expect.arrayContaining(["upload"]));
    expect(uploaded.size).toBe(0);
    expect(await NodeFSP.readdir(workDir)).toEqual([]);
  });

  it("refuses a release that is missing an update file", async () => {
    const { privateKey } = NodeCrypto.generateKeyPairSync("ed25519");
    const gh: Gh = async () =>
      JSON.stringify({ assets: [{ name: "BotDeck-Setup-1.2.0-x64.exe", size: 17 }] });
    await expect(sign(gh, privateKey, files.slice(0, 1))).rejects.toThrow(
      "needs a Windows .exe and a Mac -mac.zip",
    );
  });

  it("reads the key from a named variable and never echoes or forwards it", async () => {
    const { privateKey } = NodeCrypto.generateKeyPairSync("ed25519");
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(
      (await loadSigningKey({ keyEnv: "TEST_SIGNING_KEY" }, { TEST_SIGNING_KEY: pem }))
        .asymmetricKeyType,
    ).toBe("ed25519");

    expect(ghEnvironment("test_signing_key", { TEST_SIGNING_KEY: pem, PATH: "bin" })).toEqual({
      PATH: "bin",
    });
    const notAKey = NodeCrypto.randomBytes(32).toString("base64");
    const failure = loadSigningKey({ keyEnv: "BAD" }, { BAD: notAKey });
    await expect(failure).rejects.toThrow("not a readable PEM private key");
    await expect(failure).rejects.not.toThrow(notAKey);

    const rsa = NodeCrypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    await expect(
      loadSigningKey(
        { keyEnv: "RSA" },
        { RSA: rsa.export({ type: "pkcs8", format: "pem" }).toString() },
      ),
    ).rejects.toThrow("must be an Ed25519 private key");
    await expect(loadSigningKey({})).rejects.toThrow("exactly one of");
  });
});
