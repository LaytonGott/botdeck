import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { ProviderInstanceId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { threadEnvironment } from "~/state/threads";
import { act, render } from "../../../test/render";
import { makeBot } from "../testing/fixtures";
import { StartChatButton } from "./StartChatButton";

const { useCommand, run } = vi.hoisted(() => ({ useCommand: vi.fn(), run: vi.fn() }));
vi.mock("~/state/use-orchestration-command", () => ({ useOrchestrationCommand: useCommand }));

const environmentDefault = vi.hoisted(() => vi.fn());
vi.mock("../empty/useDefaultBotModel", () => ({ useDefaultBotModel: environmentDefault }));

function setup() {
  environmentDefault.mockReset().mockReturnValue(null);
  run.mockReset();
  useCommand.mockReset().mockReturnValue(run);
}

it("launches one Bot Chat for rapid clicks across buttons and opens the bot on success", async () => {
  setup();
  const bot = makeBot({ chat: "none", manifest: { model: null } });
  const model = { instanceId: ProviderInstanceId.make("custom"), model: "env-model" };
  environmentDefault.mockReturnValue(model);
  const pending = Promise.withResolvers<ReturnType<typeof AsyncResult.success<void>>>();
  run.mockReturnValue(pending.promise);
  const bubbled = vi.fn();
  const root = createRootRoute();
  const entry = createRoute({
    getParentRoute: () => root,
    path: "/bots",
    component: () => (
      <div>
        <StartChatButton bot={bot} />
        <StartChatButton bot={bot} size="sm" />
      </div>
    ),
  });
  const selected = createRoute({
    getParentRoute: () => root,
    path: "/bots/$environmentId/$projectId",
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([entry, selected]),
    history: createMemoryHistory({ initialEntries: ["/bots"] }),
  });
  await router.load();
  // This router includes the destination route so the test can verify navigation.
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const buttons = screen.getByRole("button", { name: "Start chat" });
  await expect.element(buttons.nth(0)).toBeEnabled();
  await expect
    .element(screen.getByText("This bot has no model. Edit the bot and pick one."))
    .not.toBeInTheDocument();
  expect(environmentDefault).toHaveBeenCalledWith(bot.ref.environmentId);
  const first = buttons.nth(0).element() as HTMLButtonElement;
  const second = buttons.nth(1).element() as HTMLButtonElement;
  document.addEventListener("click", bubbled);
  try {
    await act(() => {
      first.click();
      first.click();
      second.click();
    });
  } finally {
    document.removeEventListener("click", bubbled);
  }
  expect(bubbled).not.toHaveBeenCalled();
  expect(useCommand).toHaveBeenCalledWith(threadEnvironment.startTurn, { reportFailure: false });
  expect(run).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      environmentId: bot.ref.environmentId,
      input: expect.objectContaining({
        modelSelection: model,
        runtimeMode: "full-access",
        bootstrap: {
          createThread: expect.objectContaining({
            modelSelection: model,
            title: "Bot Chat @scout",
            projectId: bot.ref.projectId,
            runtimeMode: "full-access",
          }),
        },
      }),
    }),
  );
  const starting = screen.getByRole("button", { name: "Starting…" });
  await expect.element(starting.nth(0)).toBeDisabled();
  await expect.element(starting.nth(1)).toBeDisabled();
  expect(router.state.location.pathname).toBe("/bots");
  pending.resolve(AsyncResult.success(undefined));
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(
      `/bots/${bot.ref.environmentId}/${bot.ref.projectId}`,
    ),
  );
});

it("offers a start only for a confirmed missing chat", async () => {
  setup();
  await using screen = await render(<StartChatButton bot={makeBot()} />);
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
  await screen.rerender(<StartChatButton bot={makeBot({ chat: "pending" })} />);
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
  expect(run).not.toHaveBeenCalled();
});

it("explains a missing model and keeps the reason keyboard accessible at small size", async () => {
  setup();
  const bot = makeBot({ chat: "none", manifest: { model: null } });
  const reason = "This bot has no model. Edit the bot and pick one.";
  await using screen = await render(<StartChatButton bot={bot} />);
  const button = screen.getByRole("button", { name: "Start chat" });
  await expect.element(button).toHaveAttribute("aria-disabled", "true");
  await expect.element(screen.getByRole("alert")).toHaveTextContent(reason);
  await act(() => (button.element() as HTMLButtonElement).click());
  await screen.rerender(<StartChatButton bot={bot} size="sm" />);
  await userEvent.tab();
  await expect.element(button).toHaveFocus();
  await expect.element(button).toHaveAccessibleDescription(reason);
  await expect.element(page.getByText(reason, { exact: true })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  expect(run).not.toHaveBeenCalled();
});

it("shows a failed command's message and lets the user retry", async () => {
  setup();
  const bot = makeBot({ chat: "none" });
  // A bot without its own default starts on the environment's.
  environmentDefault.mockReturnValue({
    instanceId: ProviderInstanceId.make("codex"),
    model: "gpt-test",
  });
  run
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Connection lost"))))
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Still offline"))));
  await using screen = await render(<StartChatButton bot={bot} />);
  const button = screen.getByRole("button", { name: "Start chat" });
  await button.click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Connection lost");
  await button.click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Still offline");
  expect(run).toHaveBeenCalledTimes(2);
});
