import { expect, it, vi } from "vite-plus/test";
import * as Electron from "electron";
import { SET_APP_ICON_CHANNEL } from "../channels.ts";
import { registerAppIcon } from "./appIcon.ts";

vi.mock("electron", () => ({
  app: { getPath: (key: string) => "/" + key, dock: { setIcon: vi.fn() } },
  shell: {
    readShortcutLink: vi.fn(() => ({ target: "app.exe" })),
    writeShortcutLink: vi.fn(() => false),
  },
}));

function setup(platform: NodeJS.Platform) {
  const mainFrame = {};
  const handle = vi.fn();
  const setIcon = vi.fn();
  registerAppIcon(
    { setIcon, webContents: { mainFrame, ipc: { handle } } } as unknown as Electron.BrowserWindow,
    {
      platform,
      path: { join: (...parts: string[]) => parts.join("/") },
      isPackaged: true,
      resourcesPath: "/resources",
      displayName: "BotDeck (Beta)",
    } as unknown as Parameters<typeof registerAppIcon>[1],
  );
  expect(handle).toHaveBeenCalledWith(SET_APP_ICON_CHANNEL, expect.any(Function));
  const invoke = handle.mock.calls[0]![1] as (
    event: { senderFrame: object },
    color: string,
  ) => void;
  return {
    setIcon,
    apply: (color: string, senderFrame = mainFrame) => invoke({ senderFrame }, color),
  };
}

it("updates both Windows shortcuts, tolerating missing links", () => {
  const { setIcon, apply } = setup("win32");
  apply("cyan");
  const icon = "/resources/app-icons/cyan.ico";
  expect(setIcon).toHaveBeenCalledWith(icon);
  expect(Electron.shell.writeShortcutLink).toHaveBeenCalledWith(
    "/desktop/BotDeck (Beta).lnk",
    "update",
    { target: "app.exe", icon, iconIndex: 0 },
  );
  expect(Electron.shell.writeShortcutLink).toHaveBeenCalledWith(
    "/appData/Microsoft/Windows/Start Menu/Programs/BotDeck (Beta).lnk",
    "update",
    { target: "app.exe", icon, iconIndex: 0 },
  );
});
it("skips missing shortcuts and continues updating remaining links", () => {
  const { apply } = setup("win32");
  vi.mocked(Electron.shell.writeShortcutLink).mockClear();
  vi.mocked(Electron.shell.readShortcutLink).mockImplementationOnce(() => {
    throw new Error("missing");
  });
  apply("red");
  expect(Electron.shell.writeShortcutLink).toHaveBeenCalledTimes(1);
});
it("uses the PNG for the macOS Dock", () => {
  const { apply } = setup("darwin");
  apply("violet");
  expect(Electron.app.dock?.setIcon).toHaveBeenCalledWith("/resources/app-icons/violet.png");
});
it("rejects subframes and paths outside the palette", () => {
  const { setIcon, apply } = setup("win32");
  apply("red", {});
  apply("../cyan");
  expect(setIcon).not.toHaveBeenCalled();
});
