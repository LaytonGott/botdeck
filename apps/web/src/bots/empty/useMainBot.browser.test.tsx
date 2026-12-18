import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type ModelSelection,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { makeBot } from "../testing/fixtures";
import { BOT_FIRST_MESSAGE, type CreateBotDeps } from "../newBot/createBot";
import {
  MAIN_BOT_CREATED_STORAGE_KEY,
  MAIN_BOT_PRESET,
  isMainBotCreated,
  markMainBotCreated,
  useMainBot,
  type UseMainBotInput,
} from "./useMainBot";

const ENV = EnvironmentId.make("env-main-test");
const MODEL = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
const PROJECT_ID = ProjectId.make("project-main");
const THREAD_ID = ThreadId.make("thread-main");
const CREATED_AT = "2026-12-05T12:00:00.000Z";

function clearFlag(): Disposable {
  localStorage.removeItem(MAIN_BOT_CREATED_STORAGE_KEY);
  return { [Symbol.dispose]: () => localStorage.removeItem(MAIN_BOT_CREATED_STORAGE_KEY) };
}

function makeDeps() {
  return {
    pathExists: vi.fn<CreateBotDeps["pathExists"]>().mockResolvedValue(false),
    createProject: vi
      .fn<CreateBotDeps["createProject"]>()
      .mockImplementation(async ({ workspaceRoot }) => ({ projectId: PROJECT_ID, workspaceRoot })),
    writeFile: vi.fn<CreateBotDeps["writeFile"]>().mockResolvedValue(undefined),
    startChat: vi.fn<CreateBotDeps["startChat"]>().mockResolvedValue({ threadId: THREAD_ID }),
    now: () => CREATED_AT,
  } satisfies CreateBotDeps;
}

function deferred<A>() {
  let resolve!: (value: A) => void;
  const promise = new Promise<A>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Probe(props: UseMainBotInput) {
  const state = useMainBot(props);
  return (
    <div>
      <span data-testid="status">{state.status}</span>
      <span data-testid="error">{state.error ?? ""}</span>
      {state.status === "failed" ? (
        <button type="button" onClick={state.retry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

function baseProps(
  overrides: Partial<UseMainBotInput> & {
    readonly deps?: CreateBotDeps;
    readonly onCreated?: (ref: ScopedProjectRef) => void;
  } = {},
): UseMainBotInput {
  const deps = overrides.deps ?? makeDeps();
  return {
    environmentId: ENV,
    ready: true,
    bots: [] as ReadonlyArray<Bot>,
    isPending: false,
    hasFailedReads: false,
    modelSelection: MODEL,
    botsFolder: "~/Bots",
    makeDeps: () => deps,
    onCreated: overrides.onCreated ?? vi.fn(),
    ...overrides,
  };
}

describe("useMainBot", () => {
  it("creates Main once with the expected values when reads are done, no bots exist and a model is ready", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    const onCreated = vi.fn();

    await using screen = await render(<Probe {...baseProps({ deps, onCreated })} />);

    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onCreated).toHaveBeenCalledWith({ environmentId: ENV, projectId: PROJECT_ID });
    expect(isMainBotCreated(ENV)).toBe(true);
    expect(deps.pathExists).toHaveBeenCalledExactlyOnceWith(ENV, "~/Bots/main");
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV,
      title: "Main",
      workspaceRoot: "~/Bots/main",
      defaultModelSelection: MODEL,
    });
    const manifestCall = deps.writeFile.mock.calls.find(
      ([input]) => input.relativePath === ".bot/bot.json",
    );
    expect(manifestCall).toBeDefined();
    expect(JSON.parse(manifestCall![0].contents)).toMatchObject({
      name: "Main",
      handle: "main",
      title: MAIN_BOT_PRESET.title,
      description: MAIN_BOT_PRESET.description,
      homeThreadTitle: "Bot Chat @main",
    });
    expect(MAIN_BOT_PRESET.title).toBe("Your main bot");
    expect(MAIN_BOT_PRESET.description).toBe(
      "Your everyday helper. Answers questions, does tasks on your computer, and sets up a new bot when a job needs its own.",
    );
    expect(deps.startChat).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV,
      projectId: PROJECT_ID,
      title: "Bot Chat @main",
      text: BOT_FIRST_MESSAGE,
      runtimeMode: "full-access",
      modelSelection: MODEL,
    });
    await expect.element(screen.getByTestId("status")).toHaveTextContent("idle");
  });

  it("does not create when reads failed, are pending, or no model is ready yet, then creates once a model arrives", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    const onCreated = vi.fn();

    await using screen = await render(
      <Probe {...baseProps({ deps, onCreated, hasFailedReads: true })} />,
    );
    await Promise.resolve();
    expect(deps.createProject).not.toHaveBeenCalled();

    await screen.rerender(<Probe {...baseProps({ deps, onCreated, isPending: true })} />);
    await Promise.resolve();
    expect(deps.createProject).not.toHaveBeenCalled();

    await screen.rerender(<Probe {...baseProps({ deps, onCreated, modelSelection: null })} />);
    await Promise.resolve();
    expect(deps.createProject).not.toHaveBeenCalled();
    expect(isMainBotCreated(ENV)).toBe(false);

    await screen.rerender(<Probe {...baseProps({ deps, onCreated, modelSelection: MODEL })} />);
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(deps.createProject).toHaveBeenCalledTimes(1);
  });

  it("does not create when the main-bot-created flag is already set for this environment", async () => {
    using _flag = clearFlag();
    markMainBotCreated(ENV);
    const deps = makeDeps();
    const onCreated = vi.fn();

    await using _screen = await render(<Probe {...baseProps({ deps, onCreated })} />);
    await Promise.resolve();

    expect(deps.pathExists).not.toHaveBeenCalled();
    expect(deps.createProject).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("calls create only once on two triggers in a row (two mounts or a remount)", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    const pendingCreate = deferred<{ projectId: ProjectId; workspaceRoot: string }>();
    deps.createProject.mockReturnValue(pendingCreate.promise);
    const onCreatedA = vi.fn();
    const onCreatedB = vi.fn();
    const makeDepsSpy = vi.fn(() => deps);

    await using screen = await render(
      <>
        <Probe {...baseProps({ makeDeps: makeDepsSpy, onCreated: onCreatedA })} />
        <Probe {...baseProps({ makeDeps: makeDepsSpy, onCreated: onCreatedB })} />
      </>,
    );

    await vi.waitFor(() => expect(deps.createProject).toHaveBeenCalledTimes(1));
    expect(makeDepsSpy).toHaveBeenCalledTimes(1);

    pendingCreate.resolve({ projectId: PROJECT_ID, workspaceRoot: "~/Bots/main" });

    await vi.waitFor(() => expect(isMainBotCreated(ENV)).toBe(true));
    expect(deps.createProject).toHaveBeenCalledTimes(1);
    expect(onCreatedA).toHaveBeenCalledTimes(1);
    expect(onCreatedB).toHaveBeenCalledTimes(1);
    await expect.element(screen.getByTestId("status").first()).toHaveTextContent("idle");
  });

  it("re-adds the project and writes no files when the main folder already holds a manifest", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    deps.pathExists.mockImplementation(
      async (_env, path) => path === "~/Bots/main" || path === "~/Bots/main/.bot/bot.json",
    );
    const onCreated = vi.fn();

    await using _screen = await render(<Probe {...baseProps({ deps, onCreated })} />);

    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV,
      title: "Main",
      workspaceRoot: "~/Bots/main",
      defaultModelSelection: MODEL,
    });
    expect(deps.writeFile).not.toHaveBeenCalled();
    expect(deps.startChat).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV,
      projectId: PROJECT_ID,
      title: "Bot Chat @main",
      text: BOT_FIRST_MESSAGE,
      runtimeMode: "full-access",
      modelSelection: MODEL,
    });
  });

  it("uses main-2 when the main folder already exists without a manifest", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    deps.pathExists.mockImplementation(async (_env, path) => path === "~/Bots/main");
    const onCreated = vi.fn();

    await using _screen = await render(<Probe {...baseProps({ deps, onCreated })} />);

    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(deps.createProject).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV,
      title: "Main",
      workspaceRoot: "~/Bots/main-2",
      defaultModelSelection: MODEL,
    });
    const manifestCall = deps.writeFile.mock.calls.find(
      ([input]) => input.relativePath === ".bot/bot.json",
    );
    expect(JSON.parse(manifestCall![0].contents)).toMatchObject({
      name: "Main",
      handle: "main-2",
      homeThreadTitle: "Bot Chat @main-2",
    });
    expect(deps.startChat).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV,
      projectId: PROJECT_ID,
      title: "Bot Chat @main-2",
      text: BOT_FIRST_MESSAGE,
      runtimeMode: "full-access",
      modelSelection: MODEL,
    });
  });

  it("can retry the introduction after the manifest has appeared in the roster", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    deps.startChat.mockRejectedValueOnce(new Error("could not start chat"));
    const props = baseProps({ deps });
    await using screen = await render(<Probe {...props} />);
    await expect.element(screen.getByTestId("error")).toHaveTextContent("could not start chat");
    const main = makeBot({ environmentId: ENV, handle: "main", chat: "none" });
    await screen.rerender(<Probe {...props} bots={[main]} />);
    await screen.getByRole("button", { name: "Try again" }).click();
    await vi.waitFor(() => expect(isMainBotCreated(ENV)).toBe(true));
    expect(deps.createProject).toHaveBeenCalledTimes(1);
    expect(deps.startChat).toHaveBeenCalledTimes(2);
  });

  it("shows the error with Try again on failure, never auto-retries, and succeeds when retried", async () => {
    using _flag = clearFlag();
    const deps = makeDeps();
    deps.createProject.mockRejectedValueOnce(new Error("server offline"));
    const onCreated = vi.fn();
    const makeDepsSpy = vi.fn(() => deps);

    await using screen = await render(
      <Probe {...baseProps({ makeDeps: makeDepsSpy, onCreated })} />,
    );

    await expect.element(screen.getByTestId("status")).toHaveTextContent("failed");
    await expect.element(screen.getByTestId("error")).toHaveTextContent("server offline");
    await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(deps.createProject).toHaveBeenCalledTimes(1);
    expect(isMainBotCreated(ENV)).toBe(false);

    // Rerendering with a fresh equivalent model object must not trigger a retry loop.
    const nextModel: ModelSelection = { ...MODEL };
    await screen.rerender(
      <Probe {...baseProps({ makeDeps: makeDepsSpy, onCreated, modelSelection: nextModel })} />,
    );
    await Promise.resolve();
    expect(deps.createProject).toHaveBeenCalledTimes(1);

    await page.getByRole("button", { name: "Try again" }).click();

    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(deps.createProject).toHaveBeenCalledTimes(2);
    expect(isMainBotCreated(ENV)).toBe(true);
    await expect.element(screen.getByTestId("status")).toHaveTextContent("idle");
  });
});
