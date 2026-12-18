import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import "~/index.css";
import type { BotAvatarSpec } from "../botManifest";
import { AvatarPicker } from "./AvatarPicker";
import { avatarFromHandle, BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES } from "./botAvatar.logic";

const SHAPE_NAMES = [
  "Circle",
  "Rounded square",
  "Hexagon",
  "Diamond",
  "Blob",
  "Triangle",
  "Pill",
  "Drop",
  "Cloud",
  "Arch",
  "Shield",
  "Speech bubble",
  "Play",
];
/** Rainbow, then neutrals, then Clear. */
const COLOR_NAMES = [
  "Red",
  "Maroon",
  "Orange",
  "Gold",
  "Yellow",
  "Lime",
  "Green",
  "Mint",
  "Teal",
  "Cyan",
  "Blue",
  "Navy",
  "Purple",
  "Lavender",
  "Magenta",
  "Pink",
  "Brown",
  "Black",
  "Gray",
  "White",
  "Clear",
];

function Harness({
  initial,
  startingFace,
  onChange,
}: {
  initial: BotAvatarSpec | null;
  startingFace?: BotAvatarSpec;
  onChange: (next: BotAvatarSpec | null) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="bg-background p-4 text-foreground" data-testid="picker">
      <AvatarPicker
        value={value}
        handle="scout"
        {...(startingFace ? { startingFace } : {})}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    </div>
  );
}

it("lists every shape and color and marks the current face selected", async () => {
  await page.viewport(480, 800);
  await using screen = await render(
    <Harness initial={{ shape: "hexagon", color: "teal" }} onChange={() => {}} />,
  );
  const shapes = screen.getByRole("group", { name: "Shape" });
  const colors = screen.getByRole("group", { name: "Color" });
  expect(SHAPE_NAMES).toHaveLength(BOT_AVATAR_SHAPES.length);
  expect(COLOR_NAMES).toHaveLength(BOT_AVATAR_COLORS.length);
  expect(
    [...colors.element().querySelectorAll("button")].map((button) =>
      button.getAttribute("aria-label"),
    ),
  ).toStrictEqual(COLOR_NAMES);
  for (const name of SHAPE_NAMES) {
    await expect
      .element(shapes.getByRole("button", { name, exact: true }))
      .toHaveAttribute("aria-pressed", name === "Hexagon" ? "true" : "false");
  }
  for (const name of COLOR_NAMES) {
    await expect
      .element(colors.getByRole("button", { name, exact: true }))
      .toHaveAttribute("aria-pressed", name === "Teal" ? "true" : "false");
  }
  const preview = screen.getByRole("img", { name: "Avatar preview" });
  await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", "hexagon");
  await expect.element(preview).toHaveAttribute("data-bot-avatar-color", "teal");
  for (const swatch of shapes.element().querySelectorAll("svg[data-bot-avatar-shape]")) {
    expect(swatch).toHaveAttribute("data-bot-avatar-color", "teal");
  }

  const picker = screen.getByTestId("picker");
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(480);
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await page.screenshot({
        element: picker,
        path: `../../../../../.t3/screenshots/bot-b8c.38/avatar-picker-${theme}-480.png`,
      });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
});

it("picks a shape or color keeping the other part, and resets to the generated face", async () => {
  const onChange = vi.fn();
  await using screen = await render(<Harness initial={null} onChange={onChange} />);
  const generated = avatarFromHandle("scout");
  const preview = screen.getByRole("img", { name: "Avatar preview" });
  await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", generated.shape);
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();

  const shape = BOT_AVATAR_SHAPES.find((candidate) => candidate !== generated.shape)!;
  const shapeName = SHAPE_NAMES[BOT_AVATAR_SHAPES.indexOf(shape)]!;
  await screen.getByRole("button", { name: shapeName, exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith({ shape, color: generated.color });

  const color = BOT_AVATAR_COLORS.find((candidate) => candidate !== generated.color)!;
  const colorName = COLOR_NAMES[BOT_AVATAR_COLORS.indexOf(color)]!;
  await screen.getByRole("button", { name: colorName, exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith({ shape, color });
  await expect.element(preview).toHaveAttribute("data-bot-avatar-color", color);

  await screen.getByRole("button", { name: "Reset" }).click();
  expect(onChange).toHaveBeenLastCalledWith(null);
  await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", generated.shape);
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();
});

it("moves the selection with the arrow keys", async () => {
  const onChange = vi.fn();
  await using screen = await render(
    <Harness initial={{ shape: "circle", color: "red" }} onChange={onChange} />,
  );
  (screen.getByRole("button", { name: "Circle", exact: true }).element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect
    .element(screen.getByRole("button", { name: "Rounded square", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  expect(onChange).toHaveBeenLastCalledWith({ shape: "squircle", color: "red" });

  (screen.getByRole("button", { name: "Red", exact: true }).element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  await userEvent.keyboard("{ArrowRight}");
  await expect
    .element(screen.getByRole("button", { name: "Orange", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  expect(onChange).toHaveBeenLastCalledWith({ shape: "squircle", color: "orange" });
  await userEvent.keyboard("{ArrowLeft}");
  await expect
    .element(screen.getByRole("button", { name: "Maroon", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  expect(onChange).toHaveBeenCalledTimes(4);
});

it("keeps the pick when a pointer press moves focus to another option", async () => {
  const onChange = vi.fn();
  await using screen = await render(
    <Harness initial={{ shape: "circle", color: "red" }} onChange={onChange} />,
  );
  await screen.getByRole("button", { name: "Rounded square", exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith({ shape: "squircle", color: "red" });

  // A press that lands focus on a sibling, then drags away before release, never clicks it.
  (screen.getByRole("button", { name: "Hexagon", exact: true }).element() as HTMLElement).focus();
  await expect
    .element(screen.getByRole("button", { name: "Hexagon", exact: true }))
    .toHaveAttribute("aria-pressed", "false");
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("lands Tab on the selected option and moves the pick from there", async () => {
  const onChange = vi.fn();
  await using screen = await render(
    <Harness initial={{ shape: "triangle", color: "orange" }} onChange={onChange} />,
  );
  (screen.getByRole("button", { name: "Reset" }).element() as HTMLElement).focus();
  await userEvent.tab();
  await expect.element(screen.getByRole("button", { name: "Triangle", exact: true })).toHaveFocus();
  await userEvent.tab();
  await expect.element(screen.getByRole("button", { name: "Orange", exact: true })).toHaveFocus();
  expect(onChange).not.toHaveBeenCalled();

  await userEvent.keyboard("{ArrowRight}");
  await expect
    .element(screen.getByRole("button", { name: "Gold", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenLastCalledWith({ shape: "triangle", color: "gold" });
});

it("chooses the generated face explicitly when its option is clicked", async () => {
  const onChange = vi.fn();
  await using screen = await render(<Harness initial={null} onChange={onChange} />);
  const generated = avatarFromHandle("scout");
  const shapeName = SHAPE_NAMES[BOT_AVATAR_SHAPES.indexOf(generated.shape)]!;
  const colorName = COLOR_NAMES[BOT_AVATAR_COLORS.indexOf(generated.color)]!;
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();

  await screen.getByRole("button", { name: shapeName, exact: true }).click();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenLastCalledWith(generated);
  await expect.element(screen.getByText("Custom face")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: shapeName, exact: true }))
    .toHaveAttribute("aria-pressed", "true");

  await screen.getByRole("button", { name: "Reset" }).click();
  expect(onChange).toHaveBeenLastCalledWith(null);
  await expect.element(screen.getByText("Default face")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();

  await screen.getByRole("button", { name: colorName, exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith(generated);
  await expect.element(screen.getByRole("button", { name: "Reset" })).toBeVisible();
});

it("starts a new bot on its random face until any shape or color is picked", async () => {
  const onChange = vi.fn();
  const startingFace = { shape: "diamond", color: "violet" } as const;
  await using screen = await render(
    <Harness initial={null} startingFace={startingFace} onChange={onChange} />,
  );
  const preview = screen.getByRole("img", { name: "Avatar preview" });
  await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", "diamond");
  await expect.element(preview).toHaveAttribute("data-bot-avatar-color", "violet");
  await expect.element(screen.getByText("Random face")).toBeVisible();
  await expect.element(screen.getByText("Custom face")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();

  // Pressing the shape it already has is still a pick: the preview stops reading as random.
  await screen.getByRole("button", { name: "Diamond", exact: true }).click();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenLastCalledWith(startingFace);
  await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", "diamond");
  await expect.element(screen.getByText("Custom face")).toBeVisible();
  await expect.element(screen.getByText("Random face")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Reset" }).click();
  expect(onChange).toHaveBeenLastCalledWith(null);
  await expect.element(screen.getByText("Random face")).toBeVisible();
  await screen.getByRole("button", { name: "Purple", exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith(startingFace);
  await screen.getByRole("button", { name: "Reset" }).click();

  await screen.getByRole("button", { name: "Blob", exact: true }).click();
  expect(onChange).toHaveBeenLastCalledWith({ shape: "blob", color: "violet" });
  await expect.element(screen.getByText("Custom face")).toBeVisible();
  await screen.getByRole("button", { name: "Reset" }).click();
  expect(onChange).toHaveBeenLastCalledWith(null);
  await expect.element(preview).toHaveAttribute("data-bot-avatar-shape", "diamond");
  await expect.element(screen.getByText("Random face")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();
});

it("keeps the random face while tabbing in, and pins it on Space", async () => {
  const onChange = vi.fn();
  const startingFace = { shape: "diamond", color: "violet" } as const;
  await using screen = await render(
    <>
      <input aria-label="Before" />
      <Harness initial={null} startingFace={startingFace} onChange={onChange} />
    </>,
  );
  (screen.getByRole("textbox", { name: "Before" }).element() as HTMLInputElement).focus();
  await userEvent.tab();
  const diamond = screen.getByRole("button", { name: "Diamond", exact: true });
  await expect.element(diamond).toHaveFocus();
  await expect.element(screen.getByText("Random face")).toBeVisible();
  await expect.element(screen.getByText("Custom face")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Reset" })).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();

  await userEvent.keyboard(" ");
  expect(onChange).toHaveBeenLastCalledWith(startingFace);
  await expect.element(screen.getByText("Custom face")).toBeVisible();
  await expect.element(screen.getByText("Random face")).not.toBeInTheDocument();
  await expect.element(diamond).toHaveAttribute("aria-pressed", "true");
});

it("lays the shapes on the eight color columns and centers each short last row", async () => {
  await page.viewport(480, 800);
  await using screen = await render(<Harness initial={null} onChange={() => {}} />);
  const shapeGroup = screen.getByRole("group", { name: "Shape" }).element();
  const colorGroup = screen.getByRole("group", { name: "Color" }).element();
  const shapes = [...shapeGroup.children].map((element) => element.getBoundingClientRect());
  const colors = [...colorGroup.children].map((element) => element.getBoundingClientRect());
  expect(shapes).toHaveLength(13);
  expect(colors).toHaveLength(21);
  for (const [index, shape] of shapes.slice(0, 8).entries()) {
    expect(Math.round(shape.left), String(index)).toBe(Math.round(colors[index]!.left));
    expect(Math.round(shape.top)).toBe(Math.round(shapes[0]!.top));
  }
  const centered = (group: Element, row: DOMRect[]) => {
    const { left, right } = group.getBoundingClientRect();
    expect(new Set(row.map((cell) => Math.round(cell.top))).size).toBe(1);
    expect(row[0]!.top).toBeGreaterThan(shapes[0]!.top);
    for (const cell of row) expect(cell.width).toBeCloseTo(colors[0]!.width, 1);
    expect(Math.abs(row[0]!.left - left - (right - row.at(-1)!.right))).toBeLessThanOrEqual(1);
  };
  centered(shapeGroup, shapes.slice(8));
  centered(colorGroup, colors.slice(16));
});
