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
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type ModelSelection,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { AppSidebarLayout } from "~/components/AppSidebarLayout";
import { cn } from "~/lib/utils";
import { Route as BotsRoute } from "~/routes/_chat.bots";
import { render } from "../../../test/render";
import type { BotFormValues } from "../newBot/botFormValues";
import type { CreateBotResult } from "../newBot/createBot";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BotsShell } from "../screen/BotsShell";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotsEmptyState } from "./BotsEmptyState";
import { EXAMPLE_BOTS } from "./exampleBots";

const ENV = EnvironmentId.make("env-1");
const MODEL = createModelSelection(ProviderInstanceId.make("codex"), "gpt-test");
const SCREENSHOTS = "../../../../../.t3/screenshots/bot-xw98.1";

const fakes = vi.hoisted(() => ({
  create: vi.fn<(values: BotFormValues) => Promise<CreateBotResult>>(),
  openBot: vi.fn(),
  toast: vi.fn(),
  model: null as ModelSelection | null,
}));

vi.mock("../useBots", () => ({
  useBots: () => ({ bots: [], isPending: false, hasFailedReads: false }),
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
vi.mock("./useDefaultBotModel", () => ({ useDefaultBotModel: () => fakes.model }));
vi.mock("../newBot/useCreateBot", () => ({
  useCreateBot: () => ({
    status: "idle",
    lastResult: null,
    create: fakes.create,
    resume: vi.fn(),
  }),
}));
vi.mock(import("../screen/useSelectedBot"), async (original) => ({
  ...(await original()),
  useOpenBot: () => fakes.openBot,
}));
vi.mock(import("~/components/ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: fakes.toast } as never };
});
// The shell's chrome, as BotsShell.browser.test.tsx stubs it.
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  return {
    ...actual,
    primaryServerKeybindingsAtom: Atom.make(compileResolvedKeybindingsConfig([])),
  };
});
vi.mock(import("~/components/Sidebar"), () => ({ default: (() => null) as never }));
vi.mock(import("../newBot/NewBotDialog"), () => ({ NewBotDialog: () => null }));
vi.mock(import("../newBot/BotMemoryDialog"), () => ({ BotMemoryDialog: () => null }));

const [SCOUT, EDITOR] = EXAMPLE_BOTS as [
  (typeof EXAMPLE_BOTS)[number],
  (typeof EXAMPLE_BOTS)[number],
];
const CREATED: CreateBotResult = {
  ok: true,
  ref: { environmentId: ENV, projectId: ProjectId.make("project-scout") },
  chatRef: { environmentId: ENV, threadId: ThreadId.make("thread-scout") },
  handle: "scout",
};

function deferred<A>() {
  let resolve!: (value: A) => void;
  const promise = new Promise<A>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function reset(model: ModelSelection | null = MODEL) {
  fakes.model = model;
  fakes.create.mockReset().mockResolvedValue(CREATED);
  fakes.openBot.mockReset();
  fakes.toast.mockReset();
}

async function renderEmptyState(width = 1280) {
  const initial = useBotsScreenStore.getInitialState();
  await page.viewport(width, 800);
  const screen = await render(
    <div className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <BotsEmptyState />
    </div>,
  );
  const dispose = screen[Symbol.asyncDispose];
  return Object.assign(screen, {
    async [Symbol.asyncDispose]() {
      try {
        await dispose();
      } finally {
        useBotsScreenStore.setState(initial, true);
      }
    },
  });
}

async function renderEmptyShell(width: number) {
  const initial = useBotsScreenStore.getInitialState();
  await page.viewport(width, 800);
  const root = createRootRoute({
    component: () => (
      <AppSidebarLayout showSidebar={false}>
        <Outlet />
      </AppSidebarLayout>
    ),
  });
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const bots = createRoute({
    getParentRoute: () => chat,
    path: "bots",
    validateSearch: BotsRoute.options.validateSearch,
    component: BotsShell,
  });
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([bots])]),
    history: createMemoryHistory({ initialEntries: ["/bots"] }),
    disableGlobalCatchBoundary: true,
  });
  await router.load();
  const screen = await render(<RouterProvider router={router} />, { router: false });
  const dispose = screen[Symbol.asyncDispose];
  return Object.assign(screen, {
    async [Symbol.asyncDispose]() {
      try {
        await dispose();
      } finally {
        useBotsScreenStore.setState(initial, true);
      }
    },
  });
}

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  // The page itself takes the theme's background, so a dark capture has no light gaps around
  // the rendered component.
  const pageClasses = ["bg-background", "text-foreground"].filter(
    (token) => !document.body.classList.contains(token),
  );
  document.body.classList.add(...pageClasses);
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      // Theme colors transition; a capture mid-way shows neither theme.
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
    document.body.classList.remove(...pageClasses);
  }
}

const scoutCard = () => page.getByRole("button", { name: "Create example bot Scout" });
const editorCard = () => page.getByRole("button", { name: "Create example bot Editor" });
const spinnerIn = (card: ReturnType<typeof scoutCard>) =>
  card.element().querySelector('[role="status"]');

/** Paints CSS colors over each other, bottom first, and reads the resulting sRGB pixel. */
function paint(...colors: ReadonlyArray<string>): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const color of colors) {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  }
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

function contrast(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const luminance = (rgb: ReadonlyArray<number>) => {
    const [red = 0, green = 0, blue = 0] = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("BotsEmptyState", () => {
  it("shows the title, New Bot and two example cards with a face, name and role", async () => {
    reset();
    await using _screen = await renderEmptyState();

    await expect.element(page.getByText("No bots yet")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "New Bot" })).toBeVisible();
    for (const [card, preset, shape, color] of [
      [scoutCard(), SCOUT, "hexagon", "teal"],
      [editorCard(), EDITOR, "squircle", "violet"],
    ] as const) {
      await expect.element(card).toBeVisible();
      expect(card.element().textContent).toContain(preset.name);
      expect(card.element().textContent).toContain(preset.title);
      const face = card.element().querySelector("svg[data-bot-avatar-shape]");
      expect(face?.getAttribute("data-bot-avatar-shape")).toBe(shape);
      expect(face?.getAttribute("data-bot-avatar-color")).toBe(color);
    }
  });

  it.each([390, 1280])("sets the icon tile apart from the dark chat at %i px", async (width) => {
    reset();
    await page.viewport(width, 800);
    await using screen = await render(
      <div className={cn(BOTS_THEME.chatSurface, "h-dvh text-foreground")}>
        <BotsEmptyState />
      </div>,
    );
    await expect.element(page.getByText("No bots yet")).toBeVisible();
    // The front of the three stacked tiles, the one the user sees.
    const tile = screen.container.querySelector("[data-slot=empty-media] > div:last-child")!;
    const chat = screen.container.firstElementChild!;
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.add("dark");
    try {
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const stack = (element: Element) => {
        const colors: string[] = [];
        for (let node: Element | null = element; node; node = node.parentElement) {
          colors.unshift(getComputedStyle(node).backgroundColor);
        }
        return paint("#fff", ...colors);
      };
      const [front, behind] = [stack(tile), stack(chat)];
      expect(contrast(front, behind)).toBeGreaterThanOrEqual(1.2);
      // Lifted above the zinc chat, not sunk below it into near-black.
      expect(Math.min(...front)).toBeGreaterThan(Math.max(...behind));
      await page.screenshot({
        path: `../../../../../.t3/screenshots/bot-eoui/empty-state-${width}-dark.png`,
      });
    } finally {
      root.classList.toggle("dark", wasDark);
    }
    await page.screenshot({
      path: `../../../../../.t3/screenshots/bot-eoui/empty-state-${width}-light.png`,
    });
  });

  it("lifts the example cards off the dark chat and brightens them on hover", async () => {
    reset();
    await page.viewport(1280, 800);
    await using screen = await render(
      <div className={cn(BOTS_THEME.chatSurface, "h-dvh text-foreground")}>
        <BotsEmptyState />
      </div>,
    );
    await expect.element(scoutCard()).toBeVisible();
    const chat = screen.container.firstElementChild!;
    const card = scoutCard().element();
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.add("dark");
    try {
      const stack = (element: Element) => {
        const colors: string[] = [];
        for (let node: Element | null = element; node; node = node.parentElement) {
          colors.unshift(getComputedStyle(node).backgroundColor);
        }
        return paint("#fff", ...colors);
      };
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const [front, behind] = [stack(card), stack(chat)];
      expect(contrast(front, behind)).toBeGreaterThanOrEqual(1.2);
      expect(Math.min(...front)).toBeGreaterThan(Math.max(...behind));

      await scoutCard().hover();
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      const hovered = stack(card);
      expect(Math.min(...hovered)).toBeGreaterThan(Math.max(...front));
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  });

  it("opens the New Bot dialog with no preset", async () => {
    reset();
    await using _screen = await renderEmptyState();
    useBotsScreenStore.setState({
      newBot: { open: false, preset: { name: "Old", title: "Old", description: "" } },
    });

    await page.getByRole("button", { name: "New Bot" }).click();

    expect(useBotsScreenStore.getState().newBot).toEqual({ open: true, preset: null });
    expect(fakes.create).not.toHaveBeenCalled();
  });

  it("creates Scout in one click, with a spinner and both cards disabled until it settles", async () => {
    reset();
    const pending = deferred<CreateBotResult>();
    fakes.create.mockReturnValue(pending.promise);
    await using _screen = await renderEmptyState();

    await scoutCard().click();

    expect(fakes.create).toHaveBeenCalledTimes(1);
    expect(fakes.create).toHaveBeenCalledWith({
      name: SCOUT.name,
      title: SCOUT.title,
      description: SCOUT.description,
      rules: "",
      modelSelection: MODEL,
      environmentId: ENV,
    });
    await expect.element(scoutCard()).toBeDisabled();
    await expect.element(editorCard()).toBeDisabled();
    expect(spinnerIn(scoutCard())).not.toBeNull();
    expect(spinnerIn(editorCard())).toBeNull();
    expect(useBotsScreenStore.getState().newBot.open).toBe(false);

    pending.resolve(CREATED);

    await expect.element(scoutCard()).toBeEnabled();
    await expect.element(editorCard()).toBeEnabled();
    expect(spinnerIn(scoutCard())).toBeNull();
    expect(fakes.openBot).toHaveBeenCalledWith(CREATED.ref);
    expect(fakes.toast).not.toHaveBeenCalled();
  });

  it("shows a toast when creating fails and leaves the cards usable", async () => {
    reset();
    fakes.create.mockResolvedValue({
      ok: false,
      step: "create-project",
      reason: "failed",
      message: "server offline",
      ref: null,
      workspaceRoot: null,
    });
    await using _screen = await renderEmptyState();

    await editorCard().click();

    await vi.waitFor(() => expect(fakes.toast).toHaveBeenCalledTimes(1));
    expect(fakes.toast).toHaveBeenCalledWith({
      type: "error",
      title: "Could not create Editor",
      description: "server offline",
    });
    expect(fakes.openBot).not.toHaveBeenCalled();
    await expect.element(editorCard()).toBeEnabled();
  });

  it("shows a toast when create throws", async () => {
    reset();
    fakes.create.mockRejectedValue(new Error("boom"));
    await using _screen = await renderEmptyState();

    await scoutCard().click();

    await vi.waitFor(() =>
      expect(fakes.toast).toHaveBeenCalledWith({
        type: "error",
        title: "Could not create Scout",
        description: "boom",
      }),
    );
    await expect.element(scoutCard()).toBeEnabled();
  });

  it("opens the dialog with the preset when no model is ready", async () => {
    reset(null);
    await using _screen = await renderEmptyState();

    await scoutCard().click();

    expect(fakes.create).not.toHaveBeenCalled();
    expect(useBotsScreenStore.getState().newBot).toEqual({ open: true, preset: SCOUT });
  });

  it("puts the cards side by side at 1280 px", async () => {
    reset();
    await using _screen = await renderEmptyState(1280);
    await expect.element(editorCard()).toBeVisible();

    const scout = scoutCard().element().getBoundingClientRect();
    const editor = editorCard().element().getBoundingClientRect();
    expect(editor.left).toBeGreaterThanOrEqual(scout.right);
    expect(editor.top).toBe(scout.top);
  });

  it("stacks the cards in one column without horizontal scroll at 390 px", async () => {
    reset();
    await using _screen = await renderEmptyState(390);
    await expect.element(editorCard()).toBeVisible();

    const scout = scoutCard().element().getBoundingClientRect();
    const editor = editorCard().element().getBoundingClientRect();
    expect(editor.left).toBe(scout.left);
    expect(editor.top).toBeGreaterThanOrEqual(scout.bottom);
    expect(scout.right).toBeLessThanOrEqual(390);
    expect(document.documentElement.scrollWidth).toBe(390);
    await screenshotBothThemes("empty-state-390");
  });
});

describe("BotsEmptyState in the shell", () => {
  it("fills the center column next to the roster at 1280 px", async () => {
    reset();
    await using screen = await renderEmptyShell(1280);

    const chat = screen.getByRole("region", { name: "Chat" });
    await expect.element(chat.getByText("No bots yet")).toBeVisible();
    await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
    await expect.element(scoutCard()).toBeVisible();
    expect(document.documentElement.scrollWidth).toBe(1280);
    await screenshotBothThemes("empty-shell-1280");
  });

  it("shows the roster column without horizontal scroll at 390 px", async () => {
    reset();
    await using screen = await renderEmptyShell(390);

    await expect.element(screen.getByRole("complementary", { name: "Bots" })).toBeVisible();
    expect(document.documentElement.scrollWidth).toBe(390);
    await screenshotBothThemes("empty-shell-390");
  });
});
