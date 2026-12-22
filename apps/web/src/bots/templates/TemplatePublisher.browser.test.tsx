import {
  BotTemplateShareError,
  EnvironmentId,
  ProviderInstanceId,
  type BotTemplateShareInput,
  type BotTemplateShareResult,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { ToastProvider } from "~/components/ui/toast";
import { render } from "../../../test/render";
import { memoryBotFolder } from "../details/knowledge/memoryBotFolder";
import { createModelSelection } from "@t3tools/shared/model";
import { makeBot, makeBotManifest } from "../testing/fixtures";
import { ShareMenu } from "./ShareMenu";
import { draftPath, finishTemplate, readTemplate } from "./template";
import { TemplateCard } from "./TemplateCard";

const share = vi.hoisted(() =>
  vi.fn<(input: BotTemplateShareInput) => Promise<BotTemplateShareResult>>(),
);
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => vi.fn()) as never,
}));
vi.mock(import("../chat/useBotModel"), () => ({
  useBotModel: () => createModelSelection(ProviderInstanceId.make("devReplay"), "showcase"),
}));
vi.mock(import("./templateShareRpc"), () => ({
  useShareTemplate: () => share,
  botTemplateShare: {} as never,
}));

const gistId = "aa11bb22cc33dd44ee55";
const signedIn = async (input: BotTemplateShareInput) =>
  input.action === "publish" ? { login: "sam", gistId } : { login: "sam" };

async function renderCard(key: string, withShareMenu = false) {
  const id = "01234567-1234-4123-8123-123456789abc";
  const folder = memoryBotFolder(key, {
    [draftPath(id)]: JSON.stringify({
      instructions: "Find primary sources.",
      memories: [],
      skills: {},
      routines: [],
      apps: [],
    }),
  });
  const template = await finishTemplate(folder, makeBotManifest({ name: "Scout" }), id, []);
  const screen = await render(
    <ToastProvider>
      {withShareMenu && <ShareMenu bot={makeBot()} folder={folder} />}
      <TemplateCard
        template={template}
        folder={folder}
        environmentId={EnvironmentId.make("environment-local")}
      />
    </ToastProvider>,
  );
  return { folder, screen };
}

const dialog = () => page.getByRole("dialog");

it("publishes to the gallery only after the user picks it and confirms", async () => {
  share.mockReset();
  share.mockImplementation(signedIn);
  const { folder, screen } = await renderCard("publish-dialog");
  await using _screen = screen;
  await expect.element(page.getByText("Not published")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Copy link" })).toBeDisabled();

  await page.getByRole("button", { name: "Publish" }).click();
  await expect.element(dialog().getByText("Nothing is live until you publish.")).toBeVisible();
  expect(share).not.toHaveBeenCalled();
  await dialog().getByText("Public gallery").click();
  await dialog().getByRole("button", { name: "Publish" }).click();

  await expect.element(page.getByText("Published", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Copy link" })).toBeEnabled();
  expect(share.mock.calls.map(([input]) => input.action)).toEqual(["status", "publish"]);
  expect(share.mock.calls[1]![0]).toMatchObject({ action: "publish", audience: "gallery" });
  expect((await readTemplate(folder))?.published).toMatchObject({ gistId, audience: "gallery" });
});

it("shows the gh sign-in step without asking for a token, then retries", async () => {
  share.mockReset();
  share.mockRejectedValueOnce(
    new BotTemplateShareError({ reason: "signed-out", detail: "GitHub CLI is not signed in." }),
  );
  share.mockImplementation(signedIn);
  const { folder, screen } = await renderCard("sign-in");
  await using _screen = screen;

  await page.getByRole("button", { name: "Publish" }).click();
  await dialog().getByRole("button", { name: "Publish" }).click();
  await expect.element(dialog().getByText("Sign in to GitHub")).toBeVisible();
  await expect.element(dialog().getByText("gh auth login")).toBeVisible();
  expect(dialog().getByRole("textbox").elements()).toHaveLength(0);
  expect((await readTemplate(folder))?.published).toBeUndefined();

  await dialog().getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByText("Published", { exact: true })).toBeVisible();
  expect((await readTemplate(folder))?.published?.audience).toBe("link");
});

it("offers to install gh when it is missing", async () => {
  share.mockReset();
  share.mockRejectedValue(
    new BotTemplateShareError({
      reason: "gh-missing",
      detail: "GitHub CLI (gh) is not installed.",
    }),
  );
  const { screen } = await renderCard("missing");
  await using _screen = screen;

  await page.getByRole("button", { name: "Publish" }).click();
  await dialog().getByRole("button", { name: "Publish" }).click();
  await expect.element(dialog().getByText("Install the GitHub CLI")).toBeVisible();
  await expect
    .element(dialog().getByRole("link", { name: "Get the GitHub CLI" }))
    .toHaveAttribute("href", "https://cli.github.com");
});

it("keeps the chat card in step when the template is deleted from Share", async () => {
  share.mockReset();
  share.mockImplementation(signedIn);
  const { folder, screen } = await renderCard("card-and-share", true);
  await using _screen = screen;

  await page.getByRole("button", { name: "Publish" }).click();
  await dialog().getByRole("button", { name: "Publish" }).click();
  await expect.element(page.getByText("Published", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("menuitem", { name: "Delete template" }).click();
  await dialog().getByRole("button", { name: "Delete template" }).click();

  await expect.element(page.getByText("Not published")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Copy link" })).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Publish" })).toBeEnabled();
  expect(share.mock.calls.at(-1)![0]).toMatchObject({ action: "delete", gistId });
  expect((await readTemplate(folder))?.published).toBeUndefined();
});
