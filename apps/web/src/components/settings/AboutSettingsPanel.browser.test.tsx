import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AboutSettingsPanel } from "./SettingsPanels";

it("shows the unofficial-fork notice and BotDeck third-party notices copy on Settings > About", async () => {
  await using screen = await render(<AboutSettingsPanel />, { router: "/settings/about" });

  const notice = screen.container.querySelector("[data-botdeck-fork-notice]");
  expect(notice).not.toBeNull();
  await expect
    .element(
      page.getByText(
        "BotDeck is an unofficial fork of T3 Code. It is not made or endorsed by T3 Tools.",
      ),
    )
    .toBeVisible();
  await expect
    .element(
      page.getByText("Notices for dependencies, assets, and optional tools used by BotDeck."),
    )
    .toBeVisible();
});
