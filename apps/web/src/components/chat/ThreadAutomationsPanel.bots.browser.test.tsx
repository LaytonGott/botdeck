import { EnvironmentId, ScheduledTaskId, ThreadId, type ScheduledTask } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  error: null as string | null,
  tasks: null as ScheduledTask[] | null,
  navigate: vi.fn(),
}));
vi.mock(import("@effect/atom-react"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomValue: (() => true) as never,
}));
vi.mock(import("@tanstack/react-router"), async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: (() => state.navigate) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => vi.fn()) as never,
}));
vi.mock(import("../../state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuery: (() => ({
    data: state.error === null ? { tasks: state.tasks ?? [task] } : undefined,
    error: state.error,
  })) as never,
}));

import { page } from "vite-plus/test/browser";

import "~/index.css";

import { BOT_PALETTE_CLASSES } from "~/bots/avatar/botPaletteClasses";
import { BOT_ACCENT_CLASSES, BOTS_THEME } from "~/bots/screen/botsTheme";
import { cn } from "~/lib/utils";
import { render } from "../../../test/render";
import { ThreadAutomationsPanel } from "./ThreadAutomationsPanel";

const environmentId = EnvironmentId.make("local");
const threadId = ThreadId.make("bot-chat");
const task = {
  id: ScheduledTaskId.make("task"),
  threadId,
  title: "[Routine: Nightly recap] Every day at 9pm, write a recap.",
  enabled: true,
  schedule: { type: "interval", everyMs: 60000 },
  nextRunAt: null,
  lastRunStatus: "never",
} as ScheduledTask;

const STATUS_DOT = 'li span[class~="size-1.5"]';

const routineName = (scheduled: ScheduledTask) =>
  scheduled.id === task.id ? "Nightly recap" : scheduled.title;

function failQuery(error: string): Disposable {
  state.error = error;
  return { [Symbol.dispose]: () => (state.error = null) };
}

it("renders the default title and heading when the bot props are omitted", async () => {
  await using screen = await render(
    <ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />,
  );

  await expect.element(screen.getByRole("heading", { name: "Automations" })).toBeVisible();
  await expect.element(screen.getByText(task.title, { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: `Run ${task.title} now` })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: `Edit ${task.title}` })).toBeVisible();
  await expect
    .element(screen.getByRole("switch", { name: `Pause ${task.title}` }))
    .toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Manage scheduled tasks" }))
    .toBeVisible();
  expect(screen.container.querySelector("ul")?.className).toBe(
    "m-0 max-h-[13.5rem] list-none overflow-y-auto p-0",
  );
  await expect.element(screen.getByText("Every 1 min", { exact: false })).toBeVisible();
  expect(screen.getByText(task.title, { exact: true }).element().className).toContain(
    "font-medium",
  );
  expect(screen.container.querySelector(STATUS_DOT)).not.toBeNull();
  expect(screen.container.querySelector('[aria-label^="Actions for"]')).toBeNull();
});

it("shows resolved task titles and the given heading", async () => {
  await using screen = await render(
    <ThreadAutomationsPanel
      environmentId={environmentId}
      threadId={threadId}
      resolveTaskTitle={routineName}
      heading="Routines"
    />,
  );

  await expect.element(screen.getByRole("heading", { name: "Routines" })).toBeVisible();
  await expect.element(screen.getByText("Nightly recap", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Run Nightly recap now" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Edit Nightly recap" })).toBeVisible();
  await expect
    .element(screen.getByRole("switch", { name: "Pause Nightly recap" }))
    .toBeInTheDocument();
  expect(screen.container.textContent).not.toContain(task.title);
  expect(screen.container.textContent).not.toContain("Automations");
});

it("drops the section header, gear and height cap when chromeless", async () => {
  await using screen = await render(
    <ThreadAutomationsPanel
      environmentId={environmentId}
      threadId={threadId}
      resolveTaskTitle={routineName}
      heading="Routines"
      chromeless
    />,
  );

  await expect.element(screen.getByText("Nightly recap", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("switch", { name: "Pause Nightly recap" }))
    .toBeInTheDocument();
  expect(screen.container.querySelector("section")).toBeNull();
  expect(screen.container.querySelector("h3")).toBeNull();
  expect(screen.container.textContent).not.toContain("Routines");
  expect(screen.container.querySelector('[aria-label="Manage scheduled tasks"]')).toBeNull();
  expect(screen.container.querySelector("ul")?.className).not.toContain("max-h-");
});

it("keeps chromeless rows to name, schedule and switch, with edit and run in a row menu", async () => {
  const navigate = state.navigate.mockClear();
  await using screen = await render(
    <ThreadAutomationsPanel
      environmentId={environmentId}
      threadId={threadId}
      resolveTaskTitle={routineName}
      chromeless
    />,
  );

  const title = screen.getByText("Nightly recap", { exact: true });
  await expect.element(title).toBeVisible();
  expect(title.element().className).toContain("font-normal");
  expect(title.element().className).not.toContain("font-medium");
  expect(screen.container.querySelector(STATUS_DOT)).toBeNull();
  expect(screen.container.querySelector('[aria-label="Run Nightly recap now"]')).toBeNull();
  expect(screen.container.querySelector('[aria-label="Edit Nightly recap"]')).toBeNull();

  await screen.getByRole("button", { name: "Actions for Nightly recap" }).click();
  await expect.element(screen.getByRole("menuitem", { name: "Run now" })).toBeVisible();
  await screen.getByRole("menuitem", { name: "Edit automation" }).click();
  expect(navigate).toHaveBeenCalledWith({
    to: "/settings/scheduled-tasks",
    search: { environmentId, taskId: task.id },
  });
});

it.each([
  ["running", "Running now"],
  ["failed", "Last run failed"],
] as const)(
  "flags a %s last run inside its row in a 320 px details column",
  async (status, label) => {
    state.tasks = [
      { ...task, lastRunStatus: status },
      {
        ...task,
        id: ScheduledTaskId.make("digest"),
        title: "Morning digest",
        lastRunStatus: status === "running" ? "failed" : "running",
      },
    ];
    try {
      await page.viewport(320, 420);
      await using screen = await render(
        // The details panel's 320 px column with its 16 px gutter, around the Routines card.
        <div className="w-80 bg-background p-4" data-testid="panel">
          <div className={cn(BOTS_THEME.card, "p-4 text-foreground")} data-testid="card">
            <ThreadAutomationsPanel
              environmentId={environmentId}
              threadId={threadId}
              resolveTaskTitle={routineName}
              chromeless
            />
          </div>
        </div>,
      );
      const dot = screen.getByRole("img", { name: label });
      await expect.element(dot).toBeVisible();
      await expect.element(dot).toHaveAttribute("data-routine-run-status", status);

      expect(dot.element().tabIndex).toBe(-1);
      const enableSwitch = screen.getByRole("switch", { name: "Pause Nightly recap" });
      await expect.element(enableSwitch).toHaveAccessibleDescription(label);

      const row = dot.element().closest("li")!;
      const title = screen.getByText("Nightly recap", { exact: true }).element();
      const toggle = enableSwitch.element();
      const actions = screen.getByRole("button", { name: "Actions for Nightly recap" }).element();
      const box = (element: Element) => element.getBoundingClientRect();
      const inside = (inner: DOMRect, outer: DOMRect) =>
        inner.left >= outer.left &&
        inner.right <= outer.right &&
        inner.top >= outer.top &&
        inner.bottom <= outer.bottom;
      for (const part of [dot.element(), title, toggle, actions]) {
        expect(inside(box(part), box(row)), part.outerHTML.slice(0, 80)).toBe(true);
      }
      // The dot sits on the icon, clear of the title, and the row stays inside the card.
      expect(box(dot.element()).right).toBeLessThanOrEqual(box(title).left);
      expect(inside(box(row), box(screen.getByTestId("card").element()))).toBe(true);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
      const root = document.documentElement;
      const wasDark = root.classList.contains("dark");
      try {
        for (const theme of ["light", "dark"] as const) {
          root.classList.toggle("dark", theme === "dark");
          await Promise.all(document.getAnimations().map((animation) => animation.finished));
          await page.screenshot({
            element: screen.getByTestId("panel"),
            path: `../../../../../.t3/screenshots/bot-xw98.20/routine-status-${status}-320-${theme}.png`,
          });
        }
      } finally {
        root.classList.toggle("dark", wasDark);
      }
      await dot.hover();
      await expect.element(page.getByText(label, { exact: true })).toBeVisible();
    } finally {
      state.tasks = null;
    }
  },
);

it.each(["succeeded", "never"] as const)(
  "leaves a chromeless row unflagged after a %s last run",
  async (status) => {
    state.tasks = [{ ...task, lastRunStatus: status }];
    try {
      await using screen = await render(
        <ThreadAutomationsPanel
          environmentId={environmentId}
          threadId={threadId}
          resolveTaskTitle={routineName}
          chromeless
        />,
      );
      await expect.element(screen.getByText("Nightly recap", { exact: true })).toBeVisible();
      expect(screen.container.querySelector("[data-routine-run-status]")).toBeNull();
    } finally {
      state.tasks = null;
    }
  },
);

it("formats the schedule with the given formatter", async () => {
  await using screen = await render(
    <ThreadAutomationsPanel
      environmentId={environmentId}
      threadId={threadId}
      chromeless
      formatSchedule={() => "Every so often"}
    />,
  );

  await expect.element(screen.getByText("Every so often", { exact: false })).toBeVisible();
  expect(screen.container.textContent).not.toContain("Every 1 min");
});

it("shows a load error as Empty only when chromeless", async () => {
  using _failure = failQuery("Server unavailable");
  {
    await using screen = await render(
      <aside>
        <h2>Routines</h2>
        <ThreadAutomationsPanel
          environmentId={environmentId}
          threadId={threadId}
          heading="Routines"
          chromeless
        />
      </aside>,
    );
    await expect.element(screen.getByRole("heading", { name: "Routines" })).toBeVisible();
    expect(screen.getByText("Routines", { exact: true }).all()).toHaveLength(1);
    const empty = screen.container.querySelector('[data-slot="empty"]');
    expect(empty?.className).toContain("min-h-64");
    expect(empty?.querySelector('[data-slot="empty-title"]')?.textContent).toBe(
      "Could not load scheduled tasks",
    );
    expect(empty?.querySelector('[data-slot="empty-description"]')?.textContent).toBe(
      "Server unavailable",
    );
  }
  {
    await using screen = await render(
      <ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />,
    );
    await expect
      .element(screen.getByText("Could not load automations: Server unavailable"))
      .toBeVisible();
    expect(screen.container.querySelector('[data-slot="empty"]')).toBeNull();
    expect(screen.container.querySelector("p.text-destructive")?.textContent).toBe(
      "Could not load automations: Server unavailable",
    );
  }
});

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

async function inTheme<T>(theme: "light" | "dark", read: () => T): Promise<T> {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  root.classList.toggle("dark", theme === "dark");
  try {
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
    return read();
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

it.each([390, 1280])(
  "keeps the enabled routine switch's thumb light on its track in dark at %i px",
  async (width) => {
    await page.viewport(width, 200);
    await using screen = await render(
      <div className={cn(BOTS_THEME.card, "w-72 p-4 text-foreground")}>
        <ThreadAutomationsPanel
          environmentId={environmentId}
          threadId={threadId}
          resolveTaskTitle={routineName}
          chromeless
        />
        <div data-testid="code-mode">
          <ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />
        </div>
      </div>,
    );
    const toggle = screen.getByRole("switch", { name: "Pause Nightly recap" }).first();
    await expect.element(toggle).toHaveAttribute("aria-checked", "true");
    const thumbOf = (root: Element) =>
      root.querySelector('[role="switch"] [data-slot="switch-thumb"]')!;
    const thumb = thumbOf(toggle.element().closest("[data-thread-automations-panel]")!);
    const codeThumb = thumbOf(screen.getByTestId("code-mode").element());
    const read = () => {
      const trackColor = getComputedStyle(toggle.element()).backgroundColor;
      const fill = paint(trackColor, getComputedStyle(thumb).backgroundColor);
      const code = paint(trackColor, getComputedStyle(codeThumb).backgroundColor);
      return { track: paint(trackColor), fill, code };
    };

    const dark = await inTheme("dark", read);
    expect(Math.min(...dark.fill)).toBeGreaterThanOrEqual(230);
    expect(contrast(dark.fill, dark.track)).toBeGreaterThanOrEqual(3);
    // Code mode keeps T3's own switch.
    expect(dark.code).not.toEqual(dark.fill);

    const light = await inTheme("light", read);
    expect(Math.min(...light.fill)).toBeGreaterThanOrEqual(230);
    expect(contrast(light.fill, light.track)).toBeGreaterThanOrEqual(3);
  },
);

it.each(["orange", "yellow", "white", "black", "blue"] as const)(
  "tracks the checked switch in the %s bot's exact color, with a white ringed thumb in both themes",
  async (color) => {
    const accent = BOT_ACCENT_CLASSES[color];
    await using screen = await render(
      <div className={cn(BOTS_THEME.card, "w-72 p-4 text-foreground")}>
        <ThreadAutomationsPanel
          environmentId={environmentId}
          threadId={threadId}
          resolveTaskTitle={routineName}
          chromeless
          switchCheckedClassName={accent.checked}
        />
        <div data-testid="code-mode">
          <ThreadAutomationsPanel environmentId={environmentId} threadId={threadId} />
        </div>
      </div>,
    );
    const toggle = screen.getByRole("switch", { name: "Pause Nightly recap" });
    await expect.element(toggle).toHaveAttribute("aria-checked", "true");
    const codeToggle = screen
      .getByTestId("code-mode")
      .element()
      .querySelector<HTMLElement>('[role="switch"]')!;
    const face = BOT_PALETTE_CLASSES[color].swatchClassName.slice(4, -1);
    const read = () => {
      const track = getComputedStyle(toggle.element()).backgroundColor;
      const thumb = toggle.element().querySelector('[data-slot="switch-thumb"]')!;
      return {
        track: paint(track),
        thumb: paint(track, getComputedStyle(thumb).backgroundColor),
        ring: getComputedStyle(thumb).boxShadow,
        code: paint(getComputedStyle(codeToggle).backgroundColor),
      };
    };
    for (const theme of ["light", "dark"] as const) {
      const { track, thumb, ring, code } = await inTheme(theme, read);
      expect(track, theme).toEqual(paint(face));
      // The same white knob as every other switch, dark-ink accents included.
      expect(thumb, theme).toEqual([255, 255, 255]);
      // A firmer ring where the track is light enough to take the knob's dark ink.
      const ringAlpha = BOT_PALETTE_CLASSES[color].ink === "dark" ? "0.15" : "0.1";
      expect(ring, theme).toContain(`oklab(0 0 0 / ${ringAlpha}) 0px 0px 0px 1px inset`);
      // T3's own panel keeps its primary track.
      expect(code, theme).not.toEqual(track);
    }
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    try {
      for (const theme of ["light", "dark"] as const) {
        root.classList.toggle("dark", theme === "dark");
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
        await page.screenshot({
          element: toggle.element().closest("[data-thread-automations-panel]")!,
          path: `../../../../../.t3/screenshots/bot-xw98.26/routine-switch-${color}-${theme}.png`,
        });
      }
    } finally {
      root.classList.toggle("dark", wasDark);
    }
  },
);
