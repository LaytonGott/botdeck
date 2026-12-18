import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { BOTS_FOLDER_STORAGE_KEY } from "./botsFolder";
import { BotsFolderSetting } from "./BotsFolderSetting";

it("saves the trimmed folder on blur and restores the default on Enter", async () => {
  localStorage.removeItem(BOTS_FOLDER_STORAGE_KEY);
  using _cleanup = { [Symbol.dispose]: () => localStorage.removeItem(BOTS_FOLDER_STORAGE_KEY) };
  await using screen = await render(<BotsFolderSetting />);
  const input = screen.getByRole("textbox", { name: "Bots folder" });
  await expect.element(input).toHaveValue("~/Bots");

  await input.fill("  ~/Team Bots  ");
  expect(localStorage.getItem(BOTS_FOLDER_STORAGE_KEY)).toBeNull();
  await userEvent.keyboard("{Tab}");
  await screen.rerender(<BotsFolderSetting key="reopened" />);
  await expect.element(input).toHaveValue("~/Team Bots");

  await input.fill("");
  await userEvent.keyboard("{Enter}");
  await expect.element(input).toHaveValue("~/Bots");
  await screen.rerender(<BotsFolderSetting key="reopened-again" />);
  await expect.element(input).toHaveValue("~/Bots");
});
