import * as Electron from "electron";
import * as Schema from "effect/Schema";
import { AppIconColor } from "@t3tools/contracts";
import type { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import { SET_APP_ICON_CHANNEL } from "../channels.ts";

const isAppIconColor = Schema.is(AppIconColor);

export function registerAppIcon(
  window: Electron.BrowserWindow,
  environment: DesktopEnvironment["Service"],
) {
  const { webContents } = window;
  const { platform, path, isPackaged, displayName } = environment;
  webContents.ipc.handle(SET_APP_ICON_CHANNEL, (event, color: unknown) => {
    if (!event.senderFrame || event.senderFrame !== webContents.mainFrame || !isAppIconColor(color))
      return;
    const base = isPackaged
      ? environment.resourcesPath
      : path.join(environment.dirname, "../resources");
    const icon = path.join(base, "app-icons", color + (platform === "win32" ? ".ico" : ".png"));
    if (platform === "darwin") {
      Electron.app.dock?.setIcon(icon);
      return;
    }
    window.setIcon(icon);
    if (platform !== "win32" || !isPackaged) return;
    const name = displayName + ".lnk";
    const shortcuts = [
      path.join(Electron.app.getPath("desktop"), name),
      path.join(
        Electron.app.getPath("appData"),
        "Microsoft",
        "Windows",
        "Start Menu",
        "Programs",
        name,
      ),
    ];
    for (const shortcut of shortcuts) {
      try {
        const { target } = Electron.shell.readShortcutLink(shortcut);
        Electron.shell.writeShortcutLink(shortcut, "update", { target, icon, iconIndex: 0 });
      } catch {
        // Electron throws on read when the user has removed the shortcut.
      }
    }
  });
}
