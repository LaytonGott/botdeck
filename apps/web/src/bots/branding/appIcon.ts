import { AppIconColor } from "@t3tools/contracts";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "~/hooks/useLocalStorage";

const key = "botdeck:app-icon";
export function useAppIcon() {
  return useLocalStorage(key, "violet", AppIconColor);
}
export function appIconUrl(color: AppIconColor) {
  return `/botdeck-${color}.png`;
}
export function syncAppIcon() {
  const apply = () => {
    const color = readLocalStorageValue(key, "violet", AppIconColor);
    const icon = appIconUrl(color);
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (favicon) favicon.href = icon;
    const splash = document.querySelector<HTMLImageElement>("#boot-shell-logo");
    if (splash) splash.src = icon;
    void window.desktopBridge
      ?.setAppIcon?.(color)
      .catch((error: unknown) => console.warn("Could not set app icon", error));
  };
  apply();
  return subscribeLocalStorageKey(key, apply);
}
