import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  EnvironmentId,
  type ModelSelection,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { removeLocalStorageItem } from "~/hooks/useLocalStorage";
import type { BotAvatarSpec } from "../botManifest";
import { BOT_ACCENT_CLASSES } from "../screen/botsTheme";
import { render } from "../../../test/render";
import type { Bot } from "../botRoster";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { makeBot } from "../testing/fixtures";
import { BOTS_FOLDER_STORAGE_KEY } from "./botsFolder";
import type { BotFormValues } from "./botFormValues";
import type { RoomsApi } from "../rooms/useRooms";
import type { CreateBotResult } from "./createBot";
import { OWNER_NAME_KEY, readOwnerName } from "./ownerName";
import { NewBotButton } from "./NewBotButton";
import { NewBotDialog } from "./NewBotDialog";

const ENV = EnvironmentId.make("env-1");
const MODEL = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
const WORKSPACE_ROOT = "/home/u/Bots/scout";
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-z5er";
const ACCENT_SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.12";
const FIRST_RUN_SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.25";
const JOB = "Keeps my inbox tidy. Drafts replies to anything urgent and flags the rest.";

const fakes = vi.hoisted(() => ({
  bots: [] as ReadonlyArray<Bot>,
  status: "idle" as "idle" | "creating" | "failed",
  defaultModel: null as ModelSelection | null,
  create:
    vi.fn<(values: BotFormValues, avatar?: BotAvatarSpec | null) => Promise<CreateBotResult>>(),
  resume: vi.fn<() => Promise<CreateBotResult>>(),
  createRoom: vi.fn<RoomsApi["createRoom"]>(),
}));

vi.mock("~/state/environments", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useEnvironments: () => ({
    environments: [
      { environmentId: "env-1", label: "This Mac", connection: { phase: "connected" } },
    ],
  }),
  usePrimaryEnvironmentId: () => "env-1",
}));
vi.mock("../useBots", () => ({
  useBots: () => ({ bots: fakes.bots, isPending: false, hasFailedReads: false }),
}));
vi.mock("../rooms/useRooms", () => ({
  useRooms: () =>
    ({
      rooms: [],
      isPending: false,
      createRoom: fakes.createRoom,
      deleteRoom: vi.fn(),
      updateRoom: vi.fn(),
      refresh: vi.fn(),
    }) satisfies RoomsApi,
}));
vi.mock("../empty/useDefaultBotModel", () => ({ useDefaultBotModel: () => fakes.defaultModel }));
vi.mock("./useCreateBot", () => ({
  useCreateBot: () => ({
    status: fakes.status,
    lastResult: null,
    create: fakes.create,
    resume: fakes.resume,
  }),
}));
vi.mock("../empty/ConnectProviderHint", () => ({
  ConnectProviderHint: ({ onConnect }: { onConnect?: () => void }) => (
    <button type="button" onClick={onConnect}>
      Connect
    </button>
  ),
}));
vi.mock("./BotModelField", async () => {
  const [{ createModelSelection }, { ProviderInstanceId }, { Button }] = await Promise.all([
    import("@t3tools/shared/model"),
    import("@t3tools/contracts"),
    import("~/components/ui/button"),
  ]);
  return {
    BotModelField: (props: {
      value: { model: string } | null;
      onChange: (next: unknown) => void;
      disabled?: boolean;
    }) => (
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        disabled={props.disabled}
        onClick={() =>
          props.onChange(createModelSelection(ProviderInstanceId.make("codex"), "gpt-test"))
        }
      >
        {props.value ? `Model ${props.value.model}` : "Pick model"}
      </Button>
    ),
  };
});

const REF = { environmentId: ENV, projectId: ProjectId.make("project-scout") };
const SUCCEEDED: CreateBotResult = {
  ok: true,
  ref: REF,
  chatRef: { environmentId: ENV, threadId: ThreadId.make("thread-scout") },
  handle: "scout",
};
const FOLDER_EXISTS: CreateBotResult = {
  ok: false,
  step: "check-folder",
  reason: "folder-exists",
  message: "~/Bots/scout",
  ref: null,
  workspaceRoot: null,
};
function failedAt(step: "write-files" | "start-chat", message: string): CreateBotResult {
  return { ok: false, step, reason: "failed", message, ref: REF, workspaceRoot: WORKSPACE_ROOT };
}

function resetFakes(created: CreateBotResult = SUCCEEDED) {
  localStorage.setItem(OWNER_NAME_KEY, JSON.stringify(""));
  removeLocalStorageItem(BOTS_FOLDER_STORAGE_KEY);
  fakes.bots = [];
  fakes.status = "idle";
  fakes.defaultModel = MODEL;
  fakes.create.mockReset().mockResolvedValue(created);
  fakes.resume.mockReset().mockResolvedValue(SUCCEEDED);
  fakes.createRoom.mockReset().mockResolvedValue({ ok: true, key: "env-1~project-scout~new" });
}

const SUBMITTED = {
  name: "Scout",
  title: "Keeps my inbox tidy",
  description: JOB,
  rules: "",
  modelSelection: MODEL,
  environmentId: ENV,
};

async function renderScreen(width = 1280, height = 860) {
  const initialStore = useBotsScreenStore.getInitialState();
  await page.viewport(width, height);
  const root = createRootRoute({
    component: () => (
      <div className="flex justify-end p-4">
        <NewBotButton />
        <NewBotDialog />
        <Outlet />
      </div>
    ),
  });
  const list = createRoute({ getParentRoute: () => root, path: "/bots", component: () => null });
  const bot = createRoute({
    getParentRoute: () => root,
    path: "/bots/$environmentId/$projectId",
    component: () => null,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, bot]),
    history: createMemoryHistory({ initialEntries: ["/bots"] }),
    disableGlobalCatchBoundary: true,
  });
  await router.load();
  const screen = await render(<RouterProvider router={router} />, { router: false });
  const dispose = screen[Symbol.asyncDispose];
  return Object.assign(screen, {
    router,
    async [Symbol.asyncDispose]() {
      try {
        await dispose();
      } finally {
        useBotsScreenStore.setState(initialStore, true);
      }
    },
  });
}

async function screenshotBothThemes(name: string, directory = SCREENSHOTS) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // Theme colors and dialog transitions animate; a capture mid-way shows neither state.
      // A cancelled animation rejects `finished`; it has stopped either way.
      await Promise.all(
        document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
      );
      await page.screenshot({ path: `${directory}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

const dialog = () => page.getByRole("dialog");
const nameInput = () => page.getByLabelText("Name", { exact: true });
const jobInput = () => page.getByLabelText("What's its job, in plain words?", { exact: true });
const createButton = () => page.getByRole("button", { name: /(Create bot|Creating…)$/ });

const plusButton = () => page.getByRole("button", { name: "New", exact: true });

async function openDialog() {
  await plusButton().click();
  await page.getByRole("menuitem", { name: "New bot" }).click();
  await expect.element(nameInput()).toBeVisible();
}

async function fillAndSubmit() {
  await openDialog();
  await nameInput().fill("Scout");
  await jobInput().fill(JOB);
  await createButton().click();
}

/** Every text a user can read in the dialog: its text, placeholders and accessible names. */
function dialogCopy(): string {
  const element = dialog().element();
  const attributes = [...element.querySelectorAll("[placeholder], [aria-label], [title]")].flatMap(
    (node) => ["placeholder", "aria-label", "title"].map((name) => node.getAttribute(name) ?? ""),
  );
  return [element.textContent ?? "", ...attributes].join("\n");
}

function expectNoDeveloperWording() {
  const copy = dialogCopy();
  for (const word of ["~/Bots", "AGENTS.md", "GEMINI.md", "MEMORY.md", "folder", "@"]) {
    expect(copy).not.toContain(word);
  }
}

it.each(["", "Sam"])("asks once before the first bot and continues with %j", async (name) => {
  resetFakes();
  removeLocalStorageItem(OWNER_NAME_KEY);
  {
    await using _screen = await renderScreen();
    await expect.element(page.getByText("What should your bots call you?")).toBeVisible();
    if (name) {
      await page.getByLabelText("Your name").fill(name);
      await page.getByRole("button", { name: "Continue" }).click();
    } else {
      await page.getByRole("button", { name: "Skip" }).click();
    }
    expect(readOwnerName()).toBe(name);
    await fillAndSubmit();
    await expect.poll(() => fakes.create.mock.calls.length).toBe(1);
  }
  await using _again = await renderScreen();
  await openDialog();
});

describe("NewBotButton", () => {
  it("is a round + whose menu opens New bot with no preset", async () => {
    resetFakes();
    await using _screen = await renderScreen();
    useBotsScreenStore.setState({
      newBot: { open: false, preset: { name: "Old", title: "Old", description: "" } },
    });

    const button = plusButton();
    await expect.element(button).toBeVisible();
    expect(button.element().textContent).toBe("");
    expect(button.element().className).toContain("rounded-full");
    await button.click();
    const items = page.getByRole("menuitem");
    await expect.element(items.first()).toBeVisible();
    expect(items.elements().map((item) => item.textContent)).toEqual([
      "New bot",
      "From template",
      "New roomYou need at least two bots",
    ]);
    await page.getByRole("menuitem", { name: "New bot" }).click();

    expect(useBotsScreenStore.getState().newBot).toEqual({ open: true, preset: null });
    await expect.element(dialog()).toBeVisible();
    await expect.element(nameInput()).toHaveValue("");
  });

  it("opens the Bot templates gallery from From template", async () => {
    resetFakes();
    useBotsScreenStore.setState({ templateGalleryOpen: false });
    await using _screen = await renderScreen();
    await plusButton().click();
    await page.getByRole("menuitem", { name: "From template" }).click();
    expect(useBotsScreenStore.getState().templateGalleryOpen).toBe(true);
    useBotsScreenStore.setState({ templateGalleryOpen: false });
  });

  it("keeps New room disabled with the reason while there are fewer than two bots", async () => {
    resetFakes();
    fakes.bots = [makeBot({ handle: "scout", name: "Scout" })];
    await using _screen = await renderScreen();
    await plusButton().click();
    const newRoom = page.getByRole("menuitem", { name: /^New room/ });
    await expect.element(newRoom).toHaveAttribute("aria-disabled", "true");
    await expect.element(newRoom.getByText("You need at least two bots")).toBeVisible();
    // Playwright refuses to click an aria-disabled item; a real click still reaches it.
    (newRoom.element() as HTMLElement).click();
    await expect.element(page.getByRole("heading", { name: "New room" })).not.toBeInTheDocument();
  });

  it("opens New room from the menu and selects the room it creates", async () => {
    resetFakes();
    fakes.bots = [
      makeBot({ handle: "scout", name: "Scout" }),
      makeBot({ handle: "ledger", name: "Ledger" }),
    ];
    await using screen = await renderScreen(1277, 736);
    await plusButton().click();
    const newRoom = page.getByRole("menuitem", { name: "New room" });
    await expect.element(newRoom).not.toHaveAttribute("aria-disabled");
    await expect.element(page.getByText("You need at least two bots")).not.toBeInTheDocument();
    await screenshotBothThemes("plus-menu-open-1277", FIRST_RUN_SCREENSHOTS);
    await newRoom.click();

    const roomDialog = page.getByRole("dialog");
    await expect.element(roomDialog.getByRole("heading", { name: "New room" })).toBeVisible();
    await userEvent.type(roomDialog.getByRole("textbox", { name: "Name" }), "Crew");
    await roomDialog.getByRole("checkbox", { name: "Scout" }).click();
    await roomDialog.getByRole("checkbox", { name: "Ledger" }).click();
    await roomDialog.getByRole("button", { name: "Create" }).click();

    await vi.waitFor(() =>
      expect(screen.router.state.location.search).toMatchObject({
        room: "env-1~project-scout~new",
      }),
    );
    expect(fakes.createRoom).toHaveBeenCalledTimes(1);
    expect(useBotsScreenStore.getState().newBot.open).toBe(false);
    await expect.element(roomDialog).not.toBeInTheDocument();
  });
});

describe("NewBotDialog", () => {
  it("asks for name, job, model and avatar in that order, with one Create bot button", async () => {
    resetFakes();
    await using _screen = await renderScreen();
    await openDialog();

    const fields = [
      ...dialog()
        .element()
        .querySelectorAll('fieldset > * > [data-slot="label"], fieldset > * > label'),
    ].map((label) => label.textContent?.trim());
    expect(fields).toEqual(["Name", "What's its job, in plain words?", "Model", "Avatar"]);
    await expect.element(jobInput()).toHaveAttribute("placeholder", expect.stringMatching(/\S/));
    expect(dialog().element().querySelectorAll("textarea")).toHaveLength(1);
    await expect.element(page.getByLabelText("Role", { exact: true })).not.toBeInTheDocument();
    await expect.element(page.getByLabelText(/^Rules/)).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Hexagon" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Model gpt-test" })).toBeVisible();
    const footer = dialog().element().querySelector('[data-slot="dialog-footer"]');
    const footerButtons = [...(footer?.querySelectorAll("button") ?? [])].map((button) =>
      button.textContent?.trim(),
    );
    expect(footerButtons).toEqual(["Cancel", "Create bot"]);
    // A new bot's random face is where it starts, not a custom pick to undo.
    await expect.element(page.getByText("Random face")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    expectNoDeveloperWording();
    await screenshotBothThemes("new-bot-empty-1280");
  });

  it("shows Create bot as an active button on open and points at Name when pressed empty", async () => {
    resetFakes();
    await using _screen = await renderScreen();
    await openDialog();

    const button = createButton().element() as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(getComputedStyle(button).opacity).toBe("1");

    await jobInput().click();
    await createButton().click();

    await expect.element(page.getByText("Give the bot a name")).toBeVisible();
    await expect.element(page.getByText("Say what the bot does")).not.toBeInTheDocument();
    await expect.element(nameInput()).toHaveFocus();
    await expect.element(nameInput()).toHaveAttribute("aria-invalid", "true");
    expect(fakes.create).not.toHaveBeenCalled();
  });

  it("names the letters-or-digits rule only after the name is left or submitted", async () => {
    resetFakes();
    await using _screen = await renderScreen();
    await openDialog();

    await expect.element(page.getByText("Use letters or digits")).not.toBeInTheDocument();
    await nameInput().fill("!!! ???");
    await expect.element(page.getByText("Use letters or digits")).not.toBeInTheDocument();
    await userEvent.tab();
    await expect.element(page.getByText("Use letters or digits")).toBeVisible();

    await jobInput().fill(JOB);
    await createButton().click();
    await expect.element(nameInput()).toHaveFocus();
    expect(fakes.create).not.toHaveBeenCalled();
    expectNoDeveloperWording();
    await screenshotBothThemes("new-bot-name-error-1280");
  });

  it("shows the rule on submit without leaving the name first", async () => {
    resetFakes();
    await using _screen = await renderScreen();
    await openDialog();

    await nameInput().fill("???");
    await userEvent.keyboard("{Enter}");

    await expect.element(page.getByText("Use letters or digits")).toBeVisible();
    expect(fakes.create).not.toHaveBeenCalled();
  });

  it("submits the job as description and its first sentence as role, then opens the bot", async () => {
    resetFakes();
    await using screen = await renderScreen();
    await openDialog();

    await nameInput().fill("Scout");
    await jobInput().fill(JOB);
    await page.getByRole("button", { name: "Hexagon" }).click();
    await page.getByRole("button", { name: "Teal" }).click();
    expectNoDeveloperWording();
    await screenshotBothThemes("new-bot-filled-1280");
    await createButton().click();

    await vi.waitFor(() =>
      expect(screen.router.state.location.pathname).toBe(`/bots/${ENV}/project-scout`),
    );
    expect(fakes.create).toHaveBeenCalledTimes(1);
    expect(fakes.create).toHaveBeenCalledWith(SUBMITTED, { shape: "hexagon", color: "teal" });
    expect(fakes.resume).not.toHaveBeenCalled();
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(useBotsScreenStore.getState().newBot.open).toBe(false);
  });

  it("asks for a model when the environment has no default", async () => {
    resetFakes();
    fakes.defaultModel = null;
    await using _screen = await renderScreen();

    await fillAndSubmit();

    await expect.element(page.getByText("Pick a model")).toBeVisible();
    expect(fakes.create).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "Pick model" }).click();
    await createButton().click();
    expect(fakes.create).toHaveBeenCalledWith(
      SUBMITTED,
      expect.objectContaining({ shape: expect.any(String) }),
    );
  });

  it("brings the draft back after leaving to connect a provider", async () => {
    resetFakes();
    fakes.defaultModel = null;
    useBotsScreenStore.getState().openNewBot();
    let kept = useBotsScreenStore.getState().newBot;
    {
      await using _screen = await renderScreen();
      await nameInput().fill("Scout");
      await jobInput().fill(JOB);
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      kept = useBotsScreenStore.getState().newBot;
    }
    fakes.defaultModel = MODEL;
    useBotsScreenStore.setState({ newBot: kept });
    await using _back = await renderScreen();
    await expect.element(nameInput()).toHaveValue("Scout");
    await expect.element(jobInput()).toHaveValue(JOB);
    await createButton().click();
    expect(fakes.create).toHaveBeenCalledWith(expect.anything(), kept.draft?.face);
  });

  it("is disabled and says so while the bot is being created", async () => {
    resetFakes();
    fakes.status = "creating";
    await using _screen = await renderScreen();
    await plusButton().click();
    await page.getByRole("menuitem", { name: "New bot" }).click();

    await expect.element(createButton()).toHaveTextContent("Creating…");
    await expect.element(createButton()).toBeDisabled();
    await expect.element(nameInput()).toBeDisabled();
    expect(fakes.create).not.toHaveBeenCalled();
  });

  it("shows a plain name-in-use message and stays on the form", async () => {
    resetFakes(FOLDER_EXISTS);
    await using screen = await renderScreen();

    await fillAndSubmit();

    await expect
      .element(page.getByText("That name is already in use. Pick another name."))
      .toBeVisible();
    expectNoDeveloperWording();
    expect(fakes.create).toHaveBeenCalledWith(
      SUBMITTED,
      expect.objectContaining({ shape: expect.any(String) }),
    );
    await expect.element(nameInput()).toHaveValue("Scout");
    await expect.element(page.getByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(useBotsScreenStore.getState().newBot.open).toBe(true);
    expect(screen.router.state.location.pathname).toBe("/bots");
  });

  it("keeps the dialog open with the step and the project hint when a write fails", async () => {
    resetFakes(failedAt("write-files", "EACCES: permission denied, open '~/Bots/scout/AGENTS.md'"));
    await using screen = await renderScreen();

    await fillAndSubmit();

    await expect
      .element(page.getByText("Could not save the bot's setup. Try again."))
      .toBeVisible();
    expect(dialogCopy()).not.toContain("EACCES");
    await expect
      .element(page.getByText("The project was added; you can finish from the roster."))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Retry" })).toBeVisible();
    // The failed steps replace the form inside the same dialog: one backdrop, one popup.
    expect(document.querySelectorAll('[data-slot="dialog-backdrop"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-slot="dialog-popup"]')).toHaveLength(1);
    await expect.element(nameInput()).not.toBeInTheDocument();
    expectNoDeveloperWording();
    expect(fakes.resume).not.toHaveBeenCalled();
    expect(useBotsScreenStore.getState().newBot.open).toBe(true);
    expect(screen.router.state.location.pathname).toBe("/bots");
  });

  it("shows the failed step and Retry resumes, then opens the bot with its avatar", async () => {
    resetFakes(failedAt("start-chat", "provider offline"));
    await using screen = await renderScreen();

    await openDialog();
    await nameInput().fill("Scout");
    await jobInput().fill(JOB);
    await page.getByRole("button", { name: "Diamond" }).click();
    await page.getByRole("button", { name: "Maroon" }).click();
    await createButton().click();

    await expect.element(page.getByText("Could not start the Bot Chat. Try again.")).toBeVisible();
    await expect
      .element(page.getByRole("listitem").filter({ hasText: "Start the Bot Chat" }))
      .toHaveAttribute("data-state", "failed");
    await expect
      .element(page.getByRole("listitem").filter({ hasText: "Write the bot's files" }))
      .toHaveAttribute("data-state", "done");
    expect(fakes.create).toHaveBeenCalledWith(SUBMITTED, { shape: "diamond", color: "maroon" });

    await page.getByRole("button", { name: "Retry" }).click();

    expect(fakes.resume).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(screen.router.state.location.pathname).toBe(`/bots/${ENV}/project-scout`),
    );
    // The face went into creation itself, so Retry only resumes it.
    expect(fakes.create).toHaveBeenCalledTimes(1);
    await expect.element(dialog()).not.toBeInTheDocument();
  });

  it("prefills the name and job from a preset, keeping its role", async () => {
    resetFakes();
    await using _screen = await renderScreen();

    useBotsScreenStore
      .getState()
      .openNewBot({ name: "Inbox", title: "Sorts my email", description: "Every morning" });

    await expect.element(nameInput()).toHaveValue("Inbox");
    await expect.element(jobInput()).toHaveValue("Sorts my email. Every morning");
    await createButton().click();
    expect(fakes.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Sorts my email",
        description: "Sorts my email. Every morning",
      }),
      expect.objectContaining({ shape: expect.any(String), color: expect.any(String) }),
    );
  });

  it("blocks a name another bot on the environment already uses, without showing handles", async () => {
    resetFakes();
    fakes.bots = [makeBot({ handle: "scout", name: "Scout" })];
    await using _screen = await renderScreen();
    await openDialog();

    await nameInput().fill("Scout");
    await userEvent.tab();

    await expect.element(page.getByText("Another bot already has this name")).toBeVisible();
    expectNoDeveloperWording();
    await createButton().click();
    await expect.element(nameInput()).toHaveFocus();
    await jobInput().fill(JOB);
    await createButton().click();
    expect(fakes.create).not.toHaveBeenCalled();
  });
});

describe("NewBotDialog first run at 1277x736", () => {
  it("shows the Model field without scrolling the dialog", async () => {
    resetFakes();
    await using _screen = await renderScreen(1277, 736);
    await openDialog();

    const viewport = dialog()
      .element()
      .querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    expect(viewport.scrollTop).toBe(0);
    const visible = viewport.getBoundingClientRect();
    const model = page.getByRole("button", { name: "Model gpt-test" }).element();
    const field = model.closest("fieldset > *")!.getBoundingClientRect();
    expect(field.top).toBeGreaterThanOrEqual(visible.top);
    expect(field.bottom).toBeLessThanOrEqual(visible.bottom);
    await screenshotBothThemes("new-bot-first-open-1277", FIRST_RUN_SCREENSHOTS);
  });

  it("shows the picked shape in the preview, never Random face, once a shape is picked", async () => {
    resetFakes();
    // A mid-row starting shape (Blob), not the group's first item.
    using _random = vi.spyOn(Math, "random").mockReturnValue(0.33);
    await using _screen = await renderScreen(1277, 736);
    await openDialog();
    // Leaving an empty Name shows its error and shifts the picker mid-click; name the bot first.
    await nameInput().fill("Scout");
    const preview = page.getByRole("img", { name: "Avatar preview" });
    await expect.element(page.getByText("Random face")).toBeVisible();
    const startingShape = preview.element().getAttribute("data-bot-avatar-shape")!;
    expect(startingShape).toBe("blob");

    // Picking the shape the random face already has still counts as a pick.
    const pressedName = page
      .getByRole("group", { name: "Shape" })
      .element()
      .querySelector('[aria-pressed="true"]')!
      .getAttribute("aria-label")!;
    await page.getByRole("button", { name: pressedName, exact: true }).click();
    await expect.element(page.getByText("Random face")).not.toBeInTheDocument();
    await expect.element(page.getByText("Custom face")).toBeVisible();
    await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", startingShape);

    const other = startingShape === "triangle" ? "Cloud" : "Triangle";
    await page.getByRole("button", { name: other, exact: true }).click();
    await expect
      .element(preview)
      .toHaveAttribute("data-bot-avatar-shape", other === "Cloud" ? "cloud" : "triangle");
    await expect.element(page.getByText("Random face")).not.toBeInTheDocument();
    await screenshotBothThemes("new-bot-shape-picked-1277", FIRST_RUN_SCREENSHOTS);
  });
});

describe("NewBotDialog screenshots", () => {
  it.each([1440, 390])("captures empty, filled and name error at %i px", async (width) => {
    resetFakes();
    await using _screen = await renderScreen(width);
    await openDialog();

    const popup = dialog().element();
    expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    await screenshotBothThemes(`new-bot-empty-${width}`);

    await nameInput().fill("!!!");
    await createButton().click();
    await expect.element(page.getByText("Use letters or digits")).toBeVisible();
    await screenshotBothThemes(`new-bot-name-error-${width}`);

    await nameInput().fill("Inbox Helper With A Rather Long Name For Narrow Screens");
    await jobInput().fill(JOB);
    await expect.element(page.getByText("Use letters or digits")).not.toBeInTheDocument();
    expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth);
    await screenshotBothThemes(`new-bot-filled-${width}`);
  });
});

describe("NewBotDialog accent", () => {
  it("fills Create bot with the accent of the avatar picked in the form", async () => {
    resetFakes();
    await using _screen = await renderScreen();
    await openDialog();

    const classes = () => [...createButton().element().classList];
    // Red-like accents tint Create softly so it never reads as destructive.
    const fill = (color: keyof typeof BOT_ACCENT_CLASSES) =>
      BOT_ACCENT_CLASSES[color].confirm ?? BOT_ACCENT_CLASSES[color].solid;
    for (const color of ["teal", "maroon", "gold"] as const) {
      await page.getByRole("button", { name: color[0]!.toUpperCase() + color.slice(1) }).click();
      await vi.waitFor(() => {
        for (const token of fill(color).split(" ")) {
          expect(classes(), color).toContain(token);
        }
      });
      for (const other of ["teal", "maroon", "gold"].filter((entry) => entry !== color)) {
        expect(classes(), `${color} not ${other}`).not.toContain(
          fill(other as "teal").split(" ")[0],
        );
      }
      expect(classes().some((token) => token.includes("primary"))).toBe(false);
    }
    const cancel = page.getByRole("button", { name: "Cancel" }).element();
    // Touch keeps the shared Button's 44 px hit area around the smaller visible button.
    const hitArea = (element: Element) =>
      [...element.classList].filter((token) => token.startsWith("pointer-coarse:after:"));
    expect(hitArea(createButton().element())).toEqual(hitArea(cancel));
    expect(hitArea(cancel).length).toBeGreaterThan(0);
    expect(getComputedStyle(createButton().element()).position).toBe("relative");
    expect(createButton().element().getBoundingClientRect().height).toBe(
      cancel.getBoundingClientRect().height,
    );
  });

  it.each([1277, 1024])("captures the accent Create bot at %i px", async (width) => {
    resetFakes();
    await using _screen = await renderScreen(width);
    await openDialog();
    await nameInput().fill("Scout");
    await jobInput().fill(JOB);
    await page.getByRole("button", { name: "Purple" }).click();
    await vi.waitFor(() =>
      expect(createButton().element().className).toContain(BOT_ACCENT_CLASSES.violet.solid),
    );
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    await screenshotBothThemes(`new-bot-accent-${width}`, ACCENT_SCREENSHOTS);
  });
});
