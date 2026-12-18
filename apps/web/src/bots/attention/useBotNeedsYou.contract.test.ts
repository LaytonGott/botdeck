import { expectTypeOf, it } from "vite-plus/test";

import type { Bot } from "../botRoster";
import type { NeedsYouReason } from "./needsYou";
import type { useBotNeedsYou } from "./useBotNeedsYou";

it("exposes the needs-you hook contract for the badge", () => {
  expectTypeOf<typeof useBotNeedsYou>().toEqualTypeOf<
    (bot: Bot) => { readonly reason: NeedsYouReason | null }
  >();
});
