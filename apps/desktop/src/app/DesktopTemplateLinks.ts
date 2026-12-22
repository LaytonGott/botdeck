import * as Effect from "effect/Effect";

import * as ElectronApp from "../electron/ElectronApp.ts";

/** Shared bot templates open in the app from `botdeck://template/<gistId>` links. */
const TEMPLATE_LINK_SCHEME = "botdeck";

export const isTemplateLink = (value: string) =>
  /^botdeck:\/\/template\/[A-Za-z0-9]{1,64}\/?$/i.test(value.trim());

/**
 * Makes this app the handler for template links. The NSIS installer registers no URL schemes, so
 * Windows needs it at runtime; macOS reads the scheme from Info.plist and this keeps it the
 * default. Development builds leave the installed app as the handler.
 */
export const registerTemplateLinks = Effect.fn("DesktopTemplateLinks.register")(function* (input: {
  readonly isPackaged: boolean;
  readonly platform: NodeJS.Platform;
}) {
  if (!input.isPackaged || (input.platform !== "win32" && input.platform !== "darwin")) return;
  const electronApp = yield* ElectronApp.ElectronApp;
  const registered = yield* electronApp.setAsDefaultProtocolClient(TEMPLATE_LINK_SCHEME);
  if (!registered) yield* Effect.logWarning("Could not register botdeck:// template links.");
});
