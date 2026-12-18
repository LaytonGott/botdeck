import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { act, fakeTimers, render, stubGlobal } from "../../../test/render";
import "~/index.css";
import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES } from "../botManifest";
import { BotAvatarFace } from "./BotAvatarFace";
import { BOT_PALETTE_CLASSES } from "./botPaletteClasses";

// Screenshots for the design check only: VITE_BOTDECK_SCREENSHOTS=1 vp test run <this file>
const SCREENSHOTS = import.meta.env.VITE_BOTDECK_SCREENSHOTS === "1";

/** The fake clock's time; every timing test runs under fake timers. */
function fakeNow() {
  return vi.getMockedSystemTime()!.getTime();
}

/** Records when each face starts a blink, by the fake clock. */
function recordBlinks(): { readonly blinks: Map<Element, number[]> } & Disposable {
  const blinks = new Map<Element, number[]>();
  const animate = Element.prototype.animate;
  const spy = vi.spyOn(Element.prototype, "animate").mockImplementation(function (
    this: Element,
    ...args: Parameters<Element["animate"]>
  ) {
    expect(this).toHaveAttribute("data-bot-avatar-eyes");
    expect(args[0]).toEqual([
      { transform: "scaleY(1)" },
      { transform: "scaleY(0)" },
      { transform: "scaleY(1)" },
    ]);
    expect(args[1]).toBe(150);
    const face = this.closest("svg")!;
    blinks.set(face, [...(blinks.get(face) ?? []), fakeNow()]);
    return animate.apply(this, args);
  });
  return { blinks, [Symbol.dispose]: () => spy.mockRestore() };
}

function animationState(face: Element) {
  return (face as SVGSVGElement).style.getPropertyValue("--visible-animation-state");
}

/** The fake time each face started animating, i.e. when it first became visible. */
function recordStarts(
  faces: ReadonlyArray<Element>,
): { readonly starts: Map<Element, number> } & Disposable {
  const starts = new Map<Element, number>();
  const observer = new MutationObserver(() => {
    for (const face of faces) {
      if (!starts.has(face) && animationState(face) === "running") starts.set(face, fakeNow());
    }
  });
  for (const face of faces)
    observer.observe(face, { attributes: true, attributeFilter: ["style"] });
  return { starts, [Symbol.dispose]: () => observer.disconnect() };
}

function hiddenContainer() {
  const container = document.createElement("div");
  container.hidden = true;
  return container;
}

async function expectAnimationState(faces: ReadonlyArray<Element>, state: "running" | "paused") {
  await expect.poll(() => faces.every((face) => animationState(face) === state)).toBe(true);
}

function eyeMatrix(eye: SVGGraphicsElement) {
  return eye.transform.baseVal.consolidate()!.matrix;
}

/** Points along an eye's outline, in the body's coordinates. */
function eyeOutline(eye: SVGPathElement): DOMPoint[] {
  const matrix = eyeMatrix(eye);
  const length = eye.getTotalLength();
  return Array.from({ length: 48 }, (_, step) =>
    eye.getPointAtLength((step / 48) * length).matrixTransform(matrix),
  );
}

function referencedId(node: Element) {
  const value =
    node.getAttribute("fill") ?? node.getAttribute("clip-path") ?? node.getAttribute("filter");
  return /^url\(#(.+)\)$/.exec(value ?? "")?.[1];
}

it("renders all 13 shapes in every color, each with two blade eyes inside the body", async () => {
  expect(BOT_AVATAR_SHAPES).toHaveLength(13);
  await using screen = await render(
    <div className="grid w-fit grid-cols-16 gap-3 bg-background p-4" data-testid="faces">
      {BOT_AVATAR_SHAPES.flatMap((shape) =>
        BOT_AVATAR_COLORS.map((color) => (
          <BotAvatarFace key={shape + color} shape={shape} color={color} />
        )),
      )}
    </div>,
  );
  const grid = screen.getByTestId("faces");
  await expect.element(grid).toBeVisible();
  const ids = [...grid.element().querySelectorAll("[id]")].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const shape of BOT_AVATAR_SHAPES) {
    for (const color of BOT_AVATAR_COLORS) {
      const face = grid
        .element()
        .querySelector(`svg[data-bot-avatar-shape="${shape}"][data-bot-avatar-color="${color}"]`)!;
      expect(face).toHaveAttribute("width", "28");
      expect(face).toHaveAttribute("height", "28");
      expect(face).toHaveAttribute("aria-hidden", "true");
      expect(face.querySelector("animate, animateTransform")).toBeNull();
      const body = face.querySelector<SVGPathElement>("[data-bot-avatar-body]")!;
      if (BOT_PALETTE_CLASSES[color].glass) {
        // A see-through glass body instead of the flat accent shade.
        expect(body).toHaveAttribute("data-bot-avatar-glass");
        expect(body.getAttribute("fill"), color).toMatch(/^url\(#.+-glass\)$/);
      } else {
        expect(body).toHaveClass(BOT_PALETTE_CLASSES[color].fillClassName);
      }
      // The gloss, rim clip and shadow point at this face's own definitions.
      const refs = [...face.querySelectorAll("[fill^='url('], [clip-path], [filter]")];
      expect(refs.length).toBeGreaterThanOrEqual(5);
      for (const ref of refs) {
        const target = referencedId(ref);
        expect(target, shape).toBeDefined();
        expect(face.querySelector(`[id="${target}"]`), `${shape} ${target}`).not.toBeNull();
      }

      const eyes = face.querySelector("[data-bot-avatar-eyes]")!;
      expect(eyes.querySelectorAll("circle, ellipse")).toHaveLength(0);
      const blades = [...eyes.querySelectorAll<SVGPathElement>("path")];
      expect(blades).toHaveLength(2);
      const [left, right] = blades.map(eyeMatrix);
      expect(right!.a).toBeCloseTo(-left!.a);
      expect(right!.d).toBeCloseTo(left!.d);
      expect(right!.f).toBe(left!.f);
      expect(right!.e).toBeGreaterThan(left!.e);
      // Every point 1.5 units (0.65 px at 28 px) around each eye is still on the body.
      for (const eye of blades) {
        for (const point of eyeOutline(eye)) {
          for (let step = 0; step < 8; step++) {
            const angle = (step / 8) * 2 * Math.PI;
            const near = new DOMPoint(
              point.x + 1.5 * Math.cos(angle),
              point.y + 1.5 * Math.sin(angle),
            );
            expect(body.isPointInFill(near), `${shape} eye near ${point.x},${point.y}`).toBe(true);
          }
        }
      }
    }
  }
});

it("keeps the eyes white in both themes and places them per shape at the mock-up's size", async () => {
  await using screen = await render(
    <div className="flex gap-2 bg-background" data-testid="row">
      <BotAvatarFace shape="circle" color="navy" />
      <BotAvatarFace shape="pill" color="red" />
      <BotAvatarFace shape="play" color="blue" />
    </div>,
  );
  const row = screen.getByTestId("row");
  await expect.element(row).toBeVisible();
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const dark of [false, true]) {
      root.classList.toggle("dark", dark);
      for (const eye of row.element().querySelectorAll("[data-bot-avatar-eyes] path")) {
        expect(getComputedStyle(eye).fill).toBe("rgb(255, 255, 255)");
      }
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
  const placement = (shape: string) =>
    [
      ...row
        .element()
        .querySelectorAll<SVGPathElement>(
          `[data-bot-avatar-shape="${shape}"] [data-bot-avatar-eyes] path`,
        ),
    ].map((eye) => {
      const { a, d, e, f } = eyeMatrix(eye);
      return [a, d, e, f].map((value) => Math.round(value * 1000) / 1000);
    });
  expect(placement("circle")).toStrictEqual([
    [0.68, 0.68, 24.5, 31],
    [-0.68, 0.68, 39.5, 31],
  ]);
  expect(placement("pill")).toStrictEqual([
    [0.612, 0.612, 25.2, 26],
    [-0.612, 0.612, 38.8, 26],
  ]);
  expect(placement("play")).toStrictEqual([
    [0.51, 0.51, 24, 31],
    [-0.51, 0.51, 36, 31],
  ]);
});

it("grows the eyes on faces under 24 px and keeps them inside every body", async () => {
  await using screen = await render(
    <div className="flex gap-2 bg-background" data-testid="row">
      {BOT_AVATAR_SHAPES.map((shape) => (
        <BotAvatarFace key={shape} shape={shape} color="blue" size={20} />
      ))}
      <BotAvatarFace shape="play" color="blue" size={24} />
      <BotAvatarFace shape="play" color="blue" size={32} />
    </div>,
  );
  const row = screen.getByTestId("row");
  await expect.element(row).toBeVisible();
  const faces = [...row.element().querySelectorAll<SVGSVGElement>("svg")];
  for (const face of faces.slice(0, BOT_AVATAR_SHAPES.length)) {
    const shape = face.dataset.botAvatarShape;
    const body = face.querySelector<SVGPathElement>("[data-bot-avatar-body]")!;
    const [left, right] = [...face.querySelectorAll<SVGPathElement>("[data-bot-avatar-eyes] path")];
    // At least 0.8 of the blade, about 3.5 px wide at 20 px.
    expect(eyeMatrix(left!).a, shape).toBeGreaterThanOrEqual(0.8);
    expect(left!.getBoundingClientRect().width, shape).toBeGreaterThanOrEqual(3.4);
    expect(right!.getBoundingClientRect().left, shape).toBeGreaterThan(
      left!.getBoundingClientRect().right,
    );
    for (const eye of [left!, right!]) {
      for (const point of eyeOutline(eye)) {
        expect(body.isPointInFill(point), `${shape} eye at ${point.x},${point.y}`).toBe(true);
      }
    }
  }
  const play = (face: SVGSVGElement) =>
    [...face.querySelectorAll<SVGPathElement>("[data-bot-avatar-eyes] path")].map((eye) => {
      const { a, e } = eyeMatrix(eye);
      return [a, e].map((value) => Math.round(value * 1000) / 1000);
    });
  expect(play(faces.at(-2)!)).toStrictEqual([
    [0.51, 24],
    [-0.51, 36],
  ]);
  expect(play(faces.at(-1)!)).toStrictEqual(play(faces.at(-2)!));
});

it("keeps the black face's white eyes crisp at 20 px on the dark page", async () => {
  await using screen = await render(
    <div className="flex w-fit flex-col gap-3 bg-background p-4" data-testid="sheet">
      {(["black", "white", "blue"] as const).map((color) => (
        <div key={color} className="flex items-center gap-3">
          {BOT_AVATAR_SHAPES.map((shape) => (
            <BotAvatarFace key={shape} shape={shape} color={color} size={20} />
          ))}
        </div>
      ))}
      <div className="flex items-center gap-3">
        {BOT_AVATAR_SHAPES.map((shape) => (
          <BotAvatarFace key={shape} shape={shape} color="black" size={28} />
        ))}
      </div>
    </div>,
  );
  const sheet = screen.getByTestId("sheet");
  await expect.element(sheet).toBeVisible();
  const faces = (color: string, size = 20) => [
    ...sheet
      .element()
      .querySelectorAll<SVGSVGElement>(`svg[data-bot-avatar-color="${color}"][width="${size}"]`),
  ];
  const glossed = (face: SVGSVGElement) => face.querySelector("path[fill$='-light)']") !== null;
  for (const face of faces("black")) {
    const shape = face.dataset.botAvatarShape;
    expect(glossed(face), shape).toBe(false);
    const eyes = face.querySelector<SVGGElement>("[data-bot-avatar-eyes]")!;
    // A faint top light stands in for the gloss and has faded out before the eye band.
    const topLight = face.querySelector("[data-bot-avatar-top-light]");
    expect(topLight, shape).not.toBeNull();
    const gradient = face.querySelector(`linearGradient[id="${referencedId(topLight!)}"]`)!;
    expect(Number(gradient.getAttribute("y2")), shape).toBeLessThanOrEqual(eyes.getBBox().y - 1);
    expect(Number(gradient.getAttribute("y1")), shape).toBeLessThan(
      Number(gradient.getAttribute("y2")),
    );
    // The thickened eyes stay on the body even where they meet its edge, as on the play shape.
    const clip = referencedId(eyes.parentElement!);
    expect(face.querySelector(`clipPath[id="${clip}"] path`), shape).toHaveAttribute(
      "d",
      face.querySelector("[data-bot-avatar-body]")!.getAttribute("d")!,
    );
    for (const eye of eyes.querySelectorAll<SVGPathElement>("path")) {
      const style = getComputedStyle(eye);
      expect(style.stroke, shape).toBe("rgb(255, 255, 255)");
      expect(style.fill, shape).toBe("rgb(255, 255, 255)");
      // About 0.4 px of stroke at 20 px: enough to give each eye a solid white core.
      const width = Number.parseFloat(style.strokeWidth) * Math.abs(eyeMatrix(eye).a) * (20 / 64);
      expect(width, shape).toBeGreaterThanOrEqual(0.4);
    }
  }
  // Every other color, and black at full size, keeps its gloss and plain eyes.
  for (const face of [...faces("white"), ...faces("blue"), ...faces("black", 28)]) {
    const label = `${face.dataset.botAvatarColor} ${face.dataset.botAvatarShape}`;
    expect(glossed(face), label).toBe(true);
    expect(face.querySelector("[data-bot-avatar-top-light]"), label).toBeNull();
    expect(face.querySelector("[data-bot-avatar-eyes]")!.parentElement, label).not.toHaveAttribute(
      "clip-path",
    );
    for (const eye of face.querySelectorAll("[data-bot-avatar-eyes] path")) {
      expect(getComputedStyle(eye).stroke, label).toBe("none");
    }
  }
  if (!SCREENSHOTS) return;
  await page.viewport(960, 600);
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({
        element: sheet,
        path: `../../../../../.t3/screenshots/bot-xw98.26/faces-20px-${theme}.png`,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
});

it("puts dark eyes on the faces whose text on solid is near-black, and outlines black and white", async () => {
  await using screen = await render(
    <div className="flex gap-2 bg-background" data-testid="row">
      <BotAvatarFace shape="circle" color="white" />
      <BotAvatarFace shape="circle" color="gold" />
      <BotAvatarFace shape="circle" color="black" />
      <BotAvatarFace shape="circle" color="lavender" />
      <BotAvatarFace shape="circle" color="orange" />
      <BotAvatarFace shape="circle" color="red" />
    </div>,
  );
  const row = screen.getByTestId("row");
  await expect.element(row).toBeVisible();
  const face = (color: string) =>
    row.element().querySelector(`[data-bot-avatar-color="${color}"]`)!;
  const eyeFills = (color: string) =>
    [...face(color).querySelectorAll("[data-bot-avatar-eyes] path")].map(
      (eye) => getComputedStyle(eye).fill,
    );
  const white = "rgb(255, 255, 255)";
  for (const color of ["white", "gold", "lavender", "orange"]) {
    for (const fill of eyeFills(color)) expect(fill, color).not.toBe(white);
  }
  expect(eyeFills("black")).toStrictEqual([white, white]);
  expect(eyeFills("red")).toStrictEqual([white, white]);
  for (const color of ["white", "black"]) {
    const edge = face(color).querySelector("[data-bot-avatar-edge]")!;
    expect(edge, color).not.toBeNull();
    expect(getComputedStyle(edge).stroke, color).not.toBe("none");
  }
  expect(face("gold").querySelector("[data-bot-avatar-edge]")).toBeNull();
});

it("gives every shape and color its own blink rhythm of short, finite blinks", async () => {
  using _timers = fakeTimers();
  using recorder = recordBlinks();
  await using screen = await render(
    <div className="grid w-fit grid-cols-16 gap-1 bg-background" data-testid="faces">
      {BOT_AVATAR_SHAPES.flatMap((shape) =>
        BOT_AVATAR_COLORS.map((color) => (
          <BotAvatarFace key={shape + color} shape={shape} color={color} size={20} />
        )),
      )}
    </div>,
    { container: hiddenContainer() },
  );
  const faces = [...screen.getByTestId("faces").element().querySelectorAll("svg")];
  using started = recordStarts(faces);
  screen.container.hidden = false;
  await expectAnimationState(faces, "running");

  vi.advanceTimersByTime(15_000);
  const rhythms = new Set<string>();
  for (const face of faces) {
    const start = started.starts.get(face)!;
    const times = recorder.blinks.get(face)!.map((time) => time - start);
    expect(times.length).toBeGreaterThanOrEqual(3);
    const [first, second, third] = times;
    expect(first).toBeGreaterThanOrEqual(1000);
    expect(first).toBeLessThan(3300);
    expect(third! - first!).toBeGreaterThanOrEqual(7000);
    expect(third! - first!).toBeLessThanOrEqual(11_000);
    rhythms.add([first, second, third].join("/"));
  }
  expect(rhythms.size).toBe(faces.length);
});

it("blinks two bots with the same shape and color out of sync", async () => {
  using _timers = fakeTimers();
  using recorder = recordBlinks();
  await using screen = await render(
    <div className="flex gap-2">
      <BotAvatarFace shape="circle" color="blue" label="Scout" seed="scout" />
      <BotAvatarFace shape="circle" color="blue" label="Ledger" seed="ledger" />
    </div>,
    { container: hiddenContainer() },
  );
  const scout = screen.getByRole("img", { name: "Scout", includeHidden: true }).element();
  const ledger = screen.getByRole("img", { name: "Ledger", includeHidden: true }).element();
  using started = recordStarts([scout, ledger]);
  screen.container.hidden = false;
  await expectAnimationState([scout, ledger], "running");
  vi.advanceTimersByTime(30_000);
  const offsets = (face: Element) =>
    recorder.blinks.get(face)!.map((time) => time - started.starts.get(face)!);
  const scoutBlinks = offsets(scout);
  const ledgerBlinks = offsets(ledger);
  expect(scoutBlinks.length).toBeGreaterThanOrEqual(4);
  expect(ledgerBlinks.length).toBeGreaterThanOrEqual(4);
  for (const time of scoutBlinks) {
    expect(ledgerBlinks.every((other) => Math.abs(other - time) > 150)).toBe(true);
  }
});

it("blinks only while visible and pulses the whole face only while working", async () => {
  using _timers = fakeTimers();
  using recorder = recordBlinks();
  await using screen = await render(
    <BotAvatarFace shape="circle" color="blue" label="Scout" size={40} />,
  );
  const image = screen.getByRole("img", { name: "Scout" });
  await expect.element(image).toHaveAttribute("width", "40");
  await expect.element(image).toHaveAttribute("height", "40");
  const face = image.element() as SVGSVGElement;
  expect(face).not.toHaveAttribute("data-bot-avatar-working");
  expect(face.querySelector("animate, animateTransform")).toBeNull();
  await expectAnimationState([face], "running");
  vi.advanceTimersByTime(12_000);
  expect(recorder.blinks.get(face)?.length).toBeGreaterThanOrEqual(2);

  screen.container.hidden = true;
  await expectAnimationState([face], "paused");
  recorder.blinks.clear();
  vi.advanceTimersByTime(30_000);
  expect(recorder.blinks.size).toBe(0);
  screen.container.hidden = false;
  await expectAnimationState([face], "running");
  vi.advanceTimersByTime(12_000);
  expect(recorder.blinks.get(face)?.length).toBeGreaterThanOrEqual(2);

  await screen.rerender(<BotAvatarFace shape="circle" color="blue" label="Scout" working />);
  await expect.element(image).toHaveAttribute("data-bot-avatar-working", "true");
  const pulses = face.querySelectorAll("animateTransform");
  expect(pulses).toHaveLength(1);
  const pulse = pulses[0]!;
  expect(pulse).toHaveAttribute("type", "scale");
  expect(pulse).toHaveAttribute("values", "1; 0.9; 1");
  expect(pulse).toHaveAttribute("dur", "1.4s");
  expect(pulse).toHaveAttribute("repeatCount", "indefinite");
  // The pulse scales the body and eyes together around the face's center.
  const pulsing = pulse.parentElement!;
  expect(pulsing.parentElement).toHaveAttribute("transform", "translate(32 32)");
  expect(pulsing.querySelector("[data-bot-avatar-body]")).not.toBeNull();
  expect(pulsing.querySelector("[data-bot-avatar-eyes]")).not.toBeNull();
  expect(face.animationsPaused()).toBe(false);
  screen.container.hidden = true;
  await expect.poll(() => face.animationsPaused()).toBe(true);
  screen.container.hidden = false;
  await expect.poll(() => face.animationsPaused()).toBe(false);

  await screen.rerender(<BotAvatarFace shape="circle" color="blue" label="Scout" />);
  expect(face).not.toHaveAttribute("data-bot-avatar-working");
  expect(face.querySelector("animateTransform")).toBeNull();
});

it("keeps working status when reduced motion switches off the blink and pulse", async () => {
  using _timers = fakeTimers();
  using recorder = recordBlinks();
  const preference = Object.assign(new EventTarget(), { matches: true });
  const matchMedia = window.matchMedia.bind(window);
  using _mm = stubGlobal("matchMedia", (query: string) =>
    query === "(prefers-reduced-motion: reduce)" ? preference : matchMedia(query),
  );
  await using screen = await render(
    <BotAvatarFace shape="blob" color="teal" label="Scout" working />,
  );
  const image = screen.getByRole("img", { name: "Scout" });
  await expect.element(image).toHaveAttribute("data-bot-avatar-working", "true");
  const face = image.element();
  expect(face.querySelector("animateTransform")).toBeNull();
  vi.advanceTimersByTime(30_000);
  expect(recorder.blinks.size).toBe(0);
  for (const matches of [false, true]) {
    await act(() => {
      preference.matches = matches;
      preference.dispatchEvent(new Event("change"));
    });
    expect(face.querySelectorAll("animateTransform")).toHaveLength(matches ? 0 : 1);
  }
  await screen.rerender(<BotAvatarFace shape="blob" color="teal" label="Scout" />);
  expect(face).not.toHaveAttribute("data-bot-avatar-working");
  expect(face.querySelector("animateTransform")).toBeNull();
});

it("shows a blink alongside a working face in both themes", async () => {
  await page.viewport(960, 400);
  await using screen = await render(
    <div className="flex w-fit flex-col gap-4 bg-background p-4" data-testid="sheet">
      {[48, 28, 20].map((size) => (
        <div key={size} className="flex items-center gap-3" data-testid={`row-${size}`}>
          {BOT_AVATAR_SHAPES.map((shape, index) => (
            <BotAvatarFace
              key={shape}
              shape={shape}
              color={BOT_AVATAR_COLORS[(index * 5) % BOT_AVATAR_COLORS.length]!}
              size={size}
              working={shape === "triangle"}
            />
          ))}
        </div>
      ))}
    </div>,
  );
  const sheet = screen.getByTestId("sheet");
  await expect.element(sheet).toBeVisible();
  const faces = [...screen.getByTestId("row-48").element().querySelectorAll("svg")];
  for (const face of sheet.element().querySelectorAll("svg")) face.pauseAnimations();
  const halfClosed = faces[1]!
    .querySelector("[data-bot-avatar-eyes]")!
    .animate([{ transform: "scaleY(1)" }, { transform: "scaleY(0)" }], 150);
  halfClosed.pause();
  halfClosed.currentTime = 110;
  const eyes = faces[1]!.querySelector("[data-bot-avatar-eyes]")!.getBoundingClientRect();
  const open = faces[0]!.querySelector("[data-bot-avatar-eyes]")!.getBoundingClientRect();
  expect(eyes.height).toBeLessThan(open.height / 2);
  if (!SCREENSHOTS) return;
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({
        element: sheet,
        path: `../../../../../.t3/screenshots/bot-b8c.38/faces-${theme}.png`,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
});

it("keeps the first blink on time while the face rerenders for other props", async () => {
  using _timers = fakeTimers();
  using recorder = recordBlinks();
  const face = (step: number) => (
    <BotAvatarFace
      shape="circle"
      color="blue"
      label="Scout"
      seed="scout"
      size={step % 2 === 0 ? 28 : 32}
      className={`step-${step}`}
      working={step % 3 === 0}
    />
  );
  await using screen = await render(face(0));
  const svg = screen.getByRole("img", { name: "Scout" }).element();
  await expectAnimationState([svg], "running");
  const start = fakeNow();

  // A parent rerendering every 300 ms, well inside the first blink's delay of 1 s or more.
  for (let step = 1; step <= 12; step += 1) {
    vi.advanceTimersByTime(300);
    await screen.rerender(face(step));
  }
  const blinks = recorder.blinks.get(svg) ?? [];
  expect(blinks.length).toBeGreaterThanOrEqual(1);
  expect(blinks[0]! - start).toBeLessThan(3300);
});
