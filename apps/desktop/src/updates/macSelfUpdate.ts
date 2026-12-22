// @effect-diagnostics nodeBuiltinImport:off -- The detached macOS installer must outlive Electron.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type { MacUpdater, ResolvedUpdateFileInfo, UpdateDownloadedEvent } from "electron-updater";
import { verifyUpdateDigest, type UpdateVerifier } from "./updateSignature.ts";

const execute = NodeUtil.promisify(NodeChildProcess.execFile);
type Run = (command: string, args: Array<string>, archiveFd?: number) => Promise<unknown>;

const runCommand: Run = async (command, args, archiveFd) => {
  if (archiveFd === undefined) return execute(command, args);
  const child = NodeChildProcess.spawn(command, args, {
    stdio: ["ignore", "ignore", "ignore", archiveFd],
  });
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error("Could not extract update")),
    );
  });
};
const releases = "https://github.com/LaytonGott/botdeck/releases/latest";

export interface FolderCheck {
  readonly uid: number;
  readonly stat: (path: string) => Promise<{ uid: number; mode: number; isDirectory(): boolean }>;
  readonly realpath: (path: string) => Promise<string>;
  readonly writable: (path: string) => Promise<void>;
  /** `ls -led` of the path: its mode line, then one line per ACL entry. */
  readonly acl: (path: string) => Promise<string>;
}

const hostFolderCheck = (): FolderCheck => ({
  uid: process.getuid?.() ?? -1,
  stat: NodeFSP.lstat,
  realpath: NodeFSP.realpath,
  writable: (path) => NodeFSP.access(path, NodeFS.constants.W_OK),
  acl: async (path) => (await execute("/bin/ls", ["-led", path])).stdout,
});

const sharedBy = (info: { mode: number }) => (info.mode & 0o022) !== 0;

// An ACL allow entry, own or inherited, can let another account add or remove entries whatever
// the mode bits say. Deny entries, like a home folder's "everyone deny delete", only narrow.
const ACL_GRANT = /^\s*\d+:\s.*\sallow\b/m;
const grantsByAcl = async (path: string, check: FolderCheck) =>
  ACL_GRANT.test(await check.acl(path));

// The detached installer moves and opens the bundle by path after BotDeck exits, so anyone else
// who can rename entries on that path could swap it in. Returns the bundle's resolved path.
export async function privateInstallPath(bundle: string, check: FolderCheck) {
  const folder = await check.realpath(NodePath.dirname(bundle));
  const own = await check.stat(folder);
  if (
    !own.isDirectory() ||
    own.uid !== check.uid ||
    sharedBy(own) ||
    (await grantsByAcl(folder, check))
  ) {
    throw new Error("The BotDeck install folder is shared");
  }
  for (let dir = folder; dir !== NodePath.dirname(dir);) {
    dir = NodePath.dirname(dir);
    const parent = await check.stat(dir);
    if (
      (parent.uid !== 0 && parent.uid !== check.uid) ||
      sharedBy(parent) ||
      (await grantsByAcl(dir, check))
    ) {
      throw new Error("The BotDeck install folder is shared");
    }
  }
  await check.writable(folder);
  return NodePath.join(folder, NodePath.basename(bundle));
}

export async function macInstallMode(
  bundle: string,
  openExternal: (url: string) => Promise<void>,
  inspect = async () => {
    try {
      return (await execute("/usr/bin/codesign", ["-dv", "--verbose=4", bundle])).stderr;
    } catch (error) {
      if (String(error).includes("not signed at all")) return "";
      throw error;
    }
  },
  check = hostFolderCheck(),
) {
  if (/^Authority=Developer ID Application:/m.test(await inspect())) return "squirrel";
  try {
    await privateInstallPath(bundle, check);
    return "swap";
  } catch {
    await openExternal(releases);
    return "manual";
  }
}

// Remove the name before hashing. Both consumers read this same inode, even if
// electron-updater replaces its cache while the user is deciding when to restart.
async function verifiedArchive(
  archive: string,
  url: URL,
  verifier: UpdateVerifier,
  sha512: string,
) {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "botdeck-zip-"));
  const copy = NodePath.join(dir, "update.zip");
  let handle: NodeFSP.FileHandle | undefined;
  try {
    {
      await using writer = await NodeFSP.open(copy, "wx", 0o600);
      handle = await NodeFSP.open(copy, "r");
      await NodeFSP.unlink(copy);
      for await (const chunk of NodeFS.createReadStream(archive)) await writer.writeFile(chunk);
    }
    const hash = NodeCrypto.createHash("sha512");
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let offset = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      offset += bytesRead;
    }
    const digest = hash.digest();
    await verifyUpdateDigest(digest, url, verifier);
    if (digest.toString("base64") !== sha512) throw new Error("BotDeck update SHA-512 mismatch");
    return handle;
  } catch (error) {
    await handle?.close();
    throw error;
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
}

export const quarantineArgs = (bundle: string) => ["-dr", "com.apple.quarantine", bundle];

// The staging directory is private and on the same volume, so both moves are renames. Once
// BotDeck has exited, staging and the install folder are checked again before the replacement.
// A failed check opens nothing: the app path may no longer name the bundle BotDeck ran from.
export const swapScript = `
while kill -0 "$1" 2>/dev/null; do sleep 1; done
refuse() {
  exit 1
}
acl_grants() {
  acl="$(/bin/ls -led "$1")" || return 0
  printf '%s\\n' "$acl" | /usr/bin/grep -Eq '^ *[0-9]+: .* allow'
}
folder="$(/usr/bin/dirname "$2")"
[ -L "$4" ] && refuse
[ -O "$4" ] || refuse
[ "$(/usr/bin/stat -f %Lp "$4")" = 700 ] || refuse
acl_grants "$4" && refuse
[ -O "$folder" ] || refuse
mode="$(/usr/bin/stat -f %Lp "$folder")" || refuse
case "$mode" in [0-7][0145][0145]) ;; *) refuse ;; esac
acl_grants "$folder" && refuse
old="$4/BotDeck.app.old"
/bin/mv "$2" "$old" || exit 1
if /bin/mv "$3" "$2"; then
  if /usr/bin/open -n "$2"; then
    /bin/rm -rf "$old"
    /bin/rmdir "$4"
    exit 0
  fi
  /bin/mv "$2" "$3" || exit 1
fi
/bin/mv "$old" "$2" && /usr/bin/open -n "$2"
exit 1
`;

async function install(
  installed: string,
  archive: string,
  sha512: string,
  url: URL,
  verifier: UpdateVerifier,
  run: Run,
  check: FolderCheck,
) {
  await using zip = await verifiedArchive(archive, url, verifier, sha512);
  const bundle = await privateInstallPath(installed, check);
  const stage = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(bundle), ".botdeck-"));
  try {
    const staged = await check.stat(stage);
    if (
      !staged.isDirectory() ||
      staged.uid !== check.uid ||
      (staged.mode & 0o077) !== 0 ||
      (await grantsByAcl(stage, check))
    ) {
      throw new Error("BotDeck update staging is not private");
    }
    await run("/usr/bin/ditto", ["-x", "-k", "/dev/fd/3", stage], zip.fd);
    const apps = (await NodeFSP.readdir(stage, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory() && entry.name.endsWith(".app"),
    );
    if (apps.length !== 1 || !apps[0]) throw new Error("Expected one BotDeck app bundle");
    const next = NodePath.join(stage, apps[0].name);
    await run("/usr/bin/xattr", quarantineArgs(next));
    const child = NodeChildProcess.spawn(
      "/bin/sh",
      ["-c", swapScript, "botdeck-update", String(process.pid), bundle, next, stage],
      { detached: true, stdio: "ignore", cwd: "/" },
    );
    await new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", resolve);
    });
    child.unref();
  } catch (error) {
    await NodeFSP.rm(stage, { recursive: true, force: true });
    throw error;
  }
}

type MacHandoff = (file: ResolvedUpdateFileInfo, event: UpdateDownloadedEvent) => Promise<void>;

// Squirrel installs a ZIP it has been handed when the app quits, so check it before the handoff.
export async function downloadSquirrelUpdate(updater: MacUpdater, verifier: UpdateVerifier) {
  const mac = updater as unknown as {
    updateDownloaded?: MacHandoff;
    server?: { once(event: "close", listener: () => void): void };
  };
  const handoff = mac.updateDownloaded;
  if (!handoff) throw new Error("Unsupported Mac updater");
  let zip: NodeFSP.FileHandle | undefined;
  mac.updateDownloaded = async function (this: unknown, file, event) {
    zip = await verifiedArchive(event.downloadedFile, file.url, verifier, file.info.sha512);
    return handoff.call(this, file, { ...event, downloadedFile: `/dev/fd/${zip.fd}` });
  };
  try {
    await updater.downloadUpdate();
    if (!zip) throw new Error("Missing Mac update");
    // MacUpdater serves this descriptor lazily from its loopback server on restart.
    const held = zip;
    if (!mac.server) throw new Error("Missing Squirrel update server");
    mac.server.once("close", () => {
      void held.close();
    });
    return async () => {
      if (held.fd < 0) throw new Error("Closed Mac update");
      updater.quitAndInstall();
    };
  } catch (error) {
    await zip?.close();
    throw error;
  } finally {
    delete mac.updateDownloaded;
  }
}

// MacUpdater selects the host architecture and verifies latest-mac.yml before this
// private handoff to Squirrel. Keep that download pipeline and its progress events.
export async function downloadMacUpdate(
  updater: MacUpdater,
  bundle: string,
  verifier: UpdateVerifier,
  run: Run = runCommand,
  check = hostFolderCheck(),
) {
  const mac = updater as unknown as { updateDownloaded?: MacHandoff };
  if (!mac.updateDownloaded) throw new Error("Unsupported Mac updater");
  let restart: (() => Promise<void>) | undefined;
  mac.updateDownloaded = async (file, event) => {
    const { sha512 } = file.info;
    if (!sha512 || !file.url.pathname.endsWith("-mac.zip")) throw new Error("Invalid Mac update");
    restart = () => install(bundle, event.downloadedFile, sha512, file.url, verifier, run, check);
    updater.emit("update-downloaded", event);
  };
  try {
    await updater.downloadUpdate();
    if (!restart) throw new Error("Missing Mac update");
    return restart;
  } finally {
    delete mac.updateDownloaded;
  }
}
