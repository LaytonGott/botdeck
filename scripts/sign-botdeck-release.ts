#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off -- A release tool that shells out to gh and signs files on disk.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

const USAGE = `Signs the BotDeck update files you reviewed and uploads <file>.sig beside each one.

Usage: node scripts/sign-botdeck-release.ts <tag> (--key-file <path> | --key-env <VARIABLE>) [--repo owner/name] <file>...

Each <file> is a local copy of one of the draft's Windows .exe or Mac -mac.zip assets, the copy you
checked. Pass every one of them; nothing is downloaded, so only those exact bytes get signed.
The key is an Ed25519 private key in PEM. It is read from the file or environment variable you
name and is never printed, logged or written anywhere.`;

export type Gh = (args: ReadonlyArray<string>) => Promise<string>;

// The format apps/desktop/src/updates/updateSignature.ts verifies: base64 Ed25519 over the raw
// SHA-512 digest, so a large installer never has to sit in memory.
async function sha512File(path: string): Promise<Buffer> {
  const hash = NodeCrypto.createHash("sha512");
  for await (const chunk of NodeFS.createReadStream(path)) hash.update(chunk);
  return hash.digest();
}

/** The files BotDeck's updater installs: the Windows installer and each Mac ZIP. */
export const isSignedUpdateFile = (name: string) =>
  !name.endsWith(".sig") && (/\.exe$/i.test(name) || name.endsWith("-mac.zip"));

export async function loadSigningKey(
  source: { readonly keyFile?: string | undefined; readonly keyEnv?: string | undefined },
  env: NodeJS.ProcessEnv = process.env,
): Promise<NodeCrypto.KeyObject> {
  if ((source.keyFile === undefined) === (source.keyEnv === undefined)) {
    throw new Error("Pass exactly one of --key-file or --key-env.");
  }
  let pem: string;
  if (source.keyFile !== undefined) {
    pem = await NodeFSP.readFile(source.keyFile, "utf8");
  } else {
    const value = env[source.keyEnv!];
    if (!value) throw new Error(`Environment variable ${source.keyEnv} is empty.`);
    pem = value;
  }
  let key: NodeCrypto.KeyObject;
  try {
    key = NodeCrypto.createPrivateKey(pem);
  } catch {
    // The parser's own error can quote the input, so it is never passed on.
    throw new Error("The signing key is not a readable PEM private key.");
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("The signing key must be an Ed25519 private key.");
  }
  return key;
}

interface ReleaseAsset {
  readonly name: string;
  readonly size: number;
}

// Signs only the owner's local copies, never a fresh download: a draft changed after review
// must not come back with a valid signature.
export async function signRelease(options: {
  readonly tag: string;
  readonly repo: string;
  readonly files: ReadonlyArray<string>;
  readonly privateKey: NodeCrypto.KeyObject;
  readonly gh: Gh;
  readonly workDir: string;
}): Promise<Array<string>> {
  const { tag, repo, files, gh, workDir } = options;
  const view = JSON.parse(
    await gh(["release", "view", tag, "--repo", repo, "--json", "assets"]),
  ) as { readonly assets: ReadonlyArray<ReleaseAsset> };
  const assets = new Map(
    view.assets
      .filter((asset) => isSignedUpdateFile(asset.name))
      .map((asset) => [asset.name, asset] as const),
  );
  const names = [...assets.keys()];
  if (
    !names.some((name) => /\.exe$/i.test(name)) ||
    !names.some((name) => name.endsWith("-mac.zip"))
  ) {
    throw new Error(
      `Release ${tag} needs a Windows .exe and a Mac -mac.zip; found ${names.join(", ") || "none"}.`,
    );
  }
  const given = new Map<string, string>();
  for (const file of files) {
    const name = NodePath.basename(file);
    if (!assets.has(name)) throw new Error(`${name} is not an update file of release ${tag}.`);
    if (given.has(name)) throw new Error(`${name} is given twice.`);
    given.set(name, file);
  }
  const missing = names.filter((name) => !given.has(name));
  if (missing.length > 0) {
    throw new Error(`Pass your checked copy of every update file; missing ${missing.join(", ")}.`);
  }
  for (const [name, file] of given) {
    let size: number;
    try {
      const stat = await NodeFSP.stat(file);
      if (!stat.isFile()) throw new Error("not a file");
      size = stat.size;
    } catch {
      throw new Error(`Local file ${file} is missing.`);
    }
    if (size !== assets.get(name)!.size) {
      throw new Error(`${name} on the draft differs from your local copy; nothing was signed.`);
    }
  }
  const publicKey = NodeCrypto.createPublicKey(options.privateKey);
  const signatures: Array<string> = [];
  for (const [name, file] of given) {
    const digest = await sha512File(file);
    const signature = NodeCrypto.sign(null, digest, options.privateKey);
    if (!NodeCrypto.verify(null, digest, publicKey, signature)) {
      throw new Error(`Signing ${name} did not verify.`);
    }
    const sigFile = NodePath.join(workDir, `${name}.sig`);
    await NodeFSP.writeFile(sigFile, `${signature.toString("base64")}\n`);
    signatures.push(sigFile);
  }
  await gh(["release", "upload", tag, "--repo", repo, "--clobber", ...signatures]);
  return signatures;
}

export function ghEnvironment(keyEnv: string | undefined, env = process.env) {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => name.toLowerCase() !== keyEnv?.toLowerCase()),
  );
}

const runGh =
  (keyEnv: string | undefined): Gh =>
  async (args) =>
    (
      await NodeUtil.promisify(NodeChildProcess.execFile)("gh", [...args], {
        env: ghEnvironment(keyEnv),
        maxBuffer: 16 * 1024 * 1024,
      })
    ).stdout;

async function main(argv: ReadonlyArray<string>) {
  const { values, positionals } = NodeUtil.parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      "key-file": { type: "string" },
      "key-env": { type: "string" },
      repo: { type: "string", default: "LaytonGott/botdeck" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [tag, ...files] = positionals;
  if (values.help || tag === undefined || files.length === 0) {
    process.stdout.write(`${USAGE}\n`);
    return values.help ? 0 : 1;
  }
  const privateKey = await loadSigningKey({
    keyFile: values["key-file"],
    keyEnv: values["key-env"],
  });
  const workDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-sign-"));
  try {
    const signatures = await signRelease({
      tag,
      repo: values.repo,
      files,
      privateKey,
      gh: runGh(values["key-env"]),
      workDir,
    });
    for (const file of signatures) process.stdout.write(`Uploaded ${NodePath.basename(file)}\n`);
    const publicKey = NodeCrypto.createPublicKey(privateKey).export({
      type: "spki",
      format: "pem",
    });
    process.stdout.write(
      `Signed with this public key; it must match apps/desktop/src/updates/updateSigningKey.ts:\n${String(publicKey)}`,
    );
    return 0;
  } finally {
    await NodeFSP.rm(workDir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
