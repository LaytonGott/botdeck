import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as ElectronApp from "../electron/ElectronApp.ts";
import * as DesktopTemplateLinks from "./DesktopTemplateLinks.ts";

const recordingApp = (calls: string[]) =>
  ({
    setAsDefaultProtocolClient: (protocol: string) =>
      Effect.sync(() => {
        calls.push(protocol);
        return true;
      }),
  }) as unknown as ElectronApp.ElectronApp["Service"];

describe("DesktopTemplateLinks", () => {
  it.effect.each(["win32", "darwin"] as const)(
    "registers botdeck:// in a packaged %s app",
    (platform) =>
      Effect.gen(function* () {
        const calls: string[] = [];
        yield* DesktopTemplateLinks.registerTemplateLinks({ isPackaged: true, platform }).pipe(
          Effect.provideService(ElectronApp.ElectronApp, recordingApp(calls)),
        );
        assert.deepStrictEqual(calls, ["botdeck"]);
      }),
  );

  it.effect.each([
    { isPackaged: false, platform: "win32" as const },
    { isPackaged: true, platform: "linux" as const },
  ])("leaves the handler alone for $platform (packaged: $isPackaged)", (input) =>
    Effect.gen(function* () {
      const calls: string[] = [];
      yield* DesktopTemplateLinks.registerTemplateLinks(input).pipe(
        Effect.provideService(ElectronApp.ElectronApp, recordingApp(calls)),
      );
      assert.deepStrictEqual(calls, []);
    }),
  );

  it("accepts only template links with a gist id", () => {
    assert.isTrue(DesktopTemplateLinks.isTemplateLink("botdeck://template/0123abcDEF"));
    assert.isTrue(DesktopTemplateLinks.isTemplateLink("botdeck://template/0123abcdef/"));
    assert.isFalse(DesktopTemplateLinks.isTemplateLink("botdeck://template/"));
    assert.isFalse(DesktopTemplateLinks.isTemplateLink("botdeck://template/a-b"));
    assert.isFalse(DesktopTemplateLinks.isTemplateLink("botdeck://template/a?x=1"));
    assert.isFalse(DesktopTemplateLinks.isTemplateLink("https://example.com/template/abc"));
  });
});
