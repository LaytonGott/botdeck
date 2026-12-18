// @effect-diagnostics nodeBuiltinImport:off -- The detached macOS installer must outlive Electron.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type { MacUpdater, ResolvedUpdateFileInfo, UpdateDownloadedEvent } from "electron-updater";

const execute = NodeUtil.promisify(NodeChildProcess.execFile);
const releases = "https://github.com/LaytonGott/botdeck/releases/latest";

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
  writable = () => NodeFSP.access(NodePath.dirname(bundle), NodeFS.constants.W_OK),
) {
  if (/^Authority=Developer ID Application:/m.test(await inspect())) return "squirrel";
  try {
    await writable();
    return "swap";
  } catch {
    await openExternal(releases);
    return "manual";
  }
}

async function verifyMacArchive(archive: string, sha512: string) {
  const hash = NodeCrypto.createHash("sha512");
  for await (const chunk of NodeFS.createReadStream(archive)) hash.update(chunk);
  if (hash.digest("base64") !== sha512) throw new Error("BotDeck update SHA-512 mismatch");
}

export const quarantineArgs = (bundle: string) => ["-dr", "com.apple.quarantine", bundle];

// The staging directory is private and on the same volume, so both moves are renames.
export const swapScript = `
while kill -0 "$1" 2>/dev/null; do sleep 1; done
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

async function install(bundle: string, archive: string, sha512: string) {
  await verifyMacArchive(archive, sha512);
  const stage = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(bundle), ".botdeck-"));
  try {
    await execute("/usr/bin/ditto", ["-x", "-k", archive, stage]);
    const apps = (await NodeFSP.readdir(stage, { withFileTypes: true })).filter(
      (entry) => entry.isDirectory() && entry.name.endsWith(".app"),
    );
    if (apps.length !== 1 || !apps[0]) throw new Error("Expected one BotDeck app bundle");
    const next = NodePath.join(stage, apps[0].name);
    await execute("/usr/bin/xattr", quarantineArgs(next));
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

// MacUpdater selects the host architecture and verifies latest-mac.yml before this
// private handoff to Squirrel. Keep that download pipeline and its progress events.
export async function downloadMacUpdate(updater: MacUpdater, bundle: string) {
  const mac = updater as unknown as {
    updateDownloaded?: (
      file: ResolvedUpdateFileInfo,
      event: UpdateDownloadedEvent,
    ) => Promise<void>;
  };
  if (!mac.updateDownloaded) throw new Error("Unsupported Mac updater");
  let restart: (() => Promise<void>) | undefined;
  mac.updateDownloaded = async (file, event) => {
    const { sha512 } = file.info;
    if (!sha512 || !file.url.pathname.endsWith("-mac.zip")) throw new Error("Invalid Mac update");
    restart = () => install(bundle, event.downloadedFile, sha512);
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
