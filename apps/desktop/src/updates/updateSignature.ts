// @effect-diagnostics nodeBuiltinImport:off -- Checks installers in the Electron main process beside electron-updater.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as Schema from "effect/Schema";

export const RELEASES_URL = "https://github.com/LaytonGott/botdeck/releases";
export const UNVERIFIED_UPDATE_MESSAGE = `Update couldn't be verified. Get the new version from the Releases page: ${RELEASES_URL}`;

export const releasesPageMessage = (version: string | null) =>
  `${version === null ? "A new BotDeck version" : `BotDeck ${version}`} is on the Releases page. Download it from ${RELEASES_URL}`;

export class UpdateNotVerifiedError extends Schema.TaggedError<
  UpdateNotVerifiedError,
  { readonly brand: unique symbol }
>()("UpdateNotVerifiedError", { reason: Schema.String, cause: Schema.optional(Schema.Defect()) }) {
  override get message(): string {
    return UNVERIFIED_UPDATE_MESSAGE;
  }
}

export interface UpdateVerifier {
  /** SPKI PEM Ed25519 key; null means no key is set and nothing installs. */
  readonly publicKey: string | null;
  readonly fetch: (url: string) => Promise<Response>;
}

/** The signature is published beside the file in the same release as `<file>.sig`. */
export function signatureUrl(fileUrl: URL | string): string {
  const url = new URL(fileUrl);
  url.pathname += ".sig";
  return url.href;
}

export async function sha512File(path: string): Promise<Buffer> {
  const hash = NodeCrypto.createHash("sha512");
  for await (const chunk of NodeFS.createReadStream(path)) hash.update(chunk);
  return hash.digest();
}

/** A `.sig` file is the base64 Ed25519 signature of the file's raw SHA-512 digest. */
export const signUpdateDigest = (digest: Uint8Array, privateKey: NodeCrypto.KeyObject): string =>
  NodeCrypto.sign(null, digest, privateKey).toString("base64");

const SIGNATURE_TEXT = /^[A-Za-z0-9+/]{86}==$/;
const SIGNATURE_LIMIT_BYTES = 1024;

// The release asset is untrusted, so never buffer more than a signature's worth of it.
async function readSignatureText(response: Response): Promise<string> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Array<Uint8Array> = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > SIGNATURE_LIMIT_BYTES) {
      await reader.cancel();
      throw new Error("Signature file is too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

export async function verifyUpdateDigest(
  digest: Buffer,
  fileUrl: URL | string,
  verifier: UpdateVerifier,
): Promise<void> {
  if (verifier.publicKey === null)
    throw new UpdateNotVerifiedError({ reason: "no signing key is set" });
  let text: string;
  try {
    text = await readSignatureText(await verifier.fetch(signatureUrl(fileUrl)));
  } catch (cause) {
    throw new UpdateNotVerifiedError({ reason: "the signature could not be downloaded", cause });
  }
  if (!SIGNATURE_TEXT.test(text))
    throw new UpdateNotVerifiedError({ reason: "the signature is malformed" });
  let valid: boolean;
  try {
    valid = NodeCrypto.verify(null, digest, verifier.publicKey, Buffer.from(text, "base64"));
  } catch (cause) {
    throw new UpdateNotVerifiedError({ reason: "the signing key is unusable", cause });
  }
  if (!valid) throw new UpdateNotVerifiedError({ reason: "the signature does not match" });
}

// Node opens Windows files with write/delete sharing. Recheck the signed digest under
// FileShare.Read and hold that lock until the installer exits: NSIS reopens its own file by
// path to read its payload, so the file must not be renamed or replaced while it runs.
const launchScript = `
$ErrorActionPreference = 'Stop'
$path = [IO.Path]::Combine([Environment]::CurrentDirectory, 'Setup.exe')
$stream = [IO.File]::Open($path, 'Open', 'Read', 'Read')
try {
  $digest = [Security.Cryptography.SHA512]::Create().ComputeHash($stream)
  if ([Convert]::ToBase64String($digest) -cne $env:BOTDECK_DIGEST) { exit 1 }
  $start = [Diagnostics.ProcessStartInfo]::new($path, $env:BOTDECK_ARGS)
  $start.UseShellExecute = $false
  $installer = [Diagnostics.Process]::Start($start)
  [Console]::WriteLine('started')
  $installer.WaitForExit()
} finally {
  $stream.Dispose()
}
[IO.File]::Delete($path)
$dir = [Environment]::CurrentDirectory
[Environment]::CurrentDirectory = $env:SystemRoot
[IO.Directory]::Delete($dir)
`;

export async function launchLockedInstaller(file: string, digest: Buffer, args: string[]) {
  const powershell = NodePath.join(
    process.env.SystemRoot!,
    "System32/WindowsPowerShell/v1.0/powershell.exe",
  );
  const child = NodeChildProcess.spawn(
    powershell,
    ["-NoProfile", "-NonInteractive", "-Command", launchScript],
    {
      cwd: NodePath.dirname(file),
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        ...process.env,
        BOTDECK_DIGEST: digest.toString("base64"),
        BOTDECK_ARGS: args.join(" "),
      },
    },
  );
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", () => reject(new Error("Installer did not start")));
    let output = "";
    child.stdout.on("data", (data) => {
      output += String(data);
      if (output.trim() === "started") resolve();
    });
  });
  child.stdout.destroy();
  child.unref();
  return child;
}

interface SignedDownloadUpdater {
  downloadUpdate(): Promise<unknown>;
}

interface DownloadTask {
  readonly fileInfo: { readonly url: URL };
}

interface SignedDownloadInternals {
  executeDownload?: (this: unknown, task: DownloadTask) => Promise<Array<string>>;
  readonly installerPath?: string | null;
}

/**
 * Downloads through electron-updater, recording which release file it fetched, and returns the
 * install step: it checks the installer electron-updater would run against that file's `.sig`.
 */
export async function downloadSignedUpdate(
  updater: SignedDownloadUpdater,
  verifier: UpdateVerifier,
  launch: (
    file: string,
    digest: Buffer,
    args: string[],
  ) => Promise<unknown> = launchLockedInstaller,
): Promise<(isSilent: boolean, isForceRunAfter: boolean) => Promise<void>> {
  const internals = updater as unknown as SignedDownloadInternals;
  const executeDownload = internals.executeDownload;
  if (!executeDownload) throw new Error("Unsupported updater");
  let fileUrl: URL | undefined;
  internals.executeDownload = function (task) {
    fileUrl = task.fileInfo.url;
    return executeDownload.call(this, task);
  };
  try {
    await updater.downloadUpdate();
  } finally {
    delete internals.executeDownload;
  }
  const url = fileUrl;
  if (!url) throw new Error("Missing update download");
  return async (isSilent, isForceRunAfter) => {
    const installer = internals.installerPath;
    if (!installer)
      throw new UpdateNotVerifiedError({ reason: "the downloaded installer is missing" });
    const stage = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-setup-"));
    const copy = NodePath.join(stage, "Setup.exe");
    try {
      await NodeFSP.copyFile(installer, copy, NodeFS.constants.COPYFILE_EXCL);
      const digest = await sha512File(copy);
      await verifyUpdateDigest(digest, url, verifier);
      const args = ["--updated"];
      if (isSilent) args.push("/S");
      if (isForceRunAfter) args.push("--force-run");
      await launch(copy, digest, args);
    } catch (cause) {
      await NodeFSP.rm(stage, { recursive: true, force: true });
      throw new UpdateNotVerifiedError({ reason: "could not launch a verified installer", cause });
    }
  };
}
