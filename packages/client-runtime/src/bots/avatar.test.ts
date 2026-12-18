import { describe, expect, it } from "vite-plus/test";

import {
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  avatarFromHandle,
  resolveBotAvatar,
} from "./avatar.ts";

describe("avatarFromHandle", () => {
  it("preserves the assigned face across runs", () => {
    expect(avatarFromHandle("scout")).toStrictEqual({ shape: "triangle", color: "red" });
  });

  it("keeps every handle's face when shapes are added after the first six", () => {
    expect(BOT_AVATAR_SHAPES).toHaveLength(13);
    expect(
      Object.fromEntries(
        ["scout", "editor", "writer", "planner", "tester", "ops"].map((handle) => [
          handle,
          avatarFromHandle(handle),
        ]),
      ),
    ).toStrictEqual({
      scout: { shape: "triangle", color: "red" },
      editor: { shape: "blob", color: "fuchsia" },
      writer: { shape: "circle", color: "pink" },
      planner: { shape: "squircle", color: "cyan" },
      tester: { shape: "hexagon", color: "fuchsia" },
      ops: { shape: "squircle", color: "red" },
    });
    const derived = BOT_AVATAR_SHAPES.slice(0, 6);
    for (let index = 0; index < 500; index++) {
      expect(derived).toContain(avatarFromHandle(`bot-${index}`).shape);
    }
  });

  it("keeps a handle's face color through the palette reorder, moving only retired colors", () => {
    expect(BOT_AVATAR_COLORS).toHaveLength(21);
    // Kept colors stay exactly as before.
    expect(avatarFromHandle("editor")).toStrictEqual({ shape: "blob", color: "fuchsia" });
    expect(avatarFromHandle("planner")).toStrictEqual({ shape: "squircle", color: "cyan" });
    expect(avatarFromHandle("mailer")).toStrictEqual({ shape: "squircle", color: "teal" });
    // Retired colors move to their replacement and keep the shape.
    expect(
      Object.fromEntries(
        ["ops", "helper", "pilot", "sage", "moss"].map((handle) => [
          handle,
          avatarFromHandle(handle),
        ]),
      ),
    ).toStrictEqual({
      ops: { shape: "squircle", color: "red" },
      helper: { shape: "squircle", color: "gold" },
      pilot: { shape: "triangle", color: "green" },
      sage: { shape: "triangle", color: "cyan" },
      moss: { shape: "triangle", color: "violet" },
    });
    const derived = new Set<string>();
    for (let index = 0; index < 500; index++) {
      derived.add(avatarFromHandle(`bot-${index}`).color);
    }
    // The handle faces never reach the colors added after the first sixteen.
    expect([...derived].toSorted()).toStrictEqual(
      [
        "red",
        "orange",
        "gold",
        "green",
        "teal",
        "blue",
        "violet",
        "pink",
        "yellow",
        "lime",
        "cyan",
        "fuchsia",
      ].toSorted(),
    );
  });

  it("assigns varied faces within the supported shapes and colors", () => {
    const handles = ["scout", "editor", "writer", "coder", "planner", "tester", "ops", "pm"];
    const faces = handles.map(avatarFromHandle);
    for (const { shape, color } of faces) {
      expect(BOT_AVATAR_SHAPES).toContain(shape);
      expect(BOT_AVATAR_COLORS).toContain(color);
    }
    expect(
      new Set(faces.map(({ shape, color }) => [shape, color].join("/"))).size,
    ).toBeGreaterThanOrEqual(4);
  });
});

it("resolves an explicit avatar or falls back to the handle", () => {
  const handle = "scout";
  const avatar = { shape: "hexagon", color: "teal" } as const;
  expect(resolveBotAvatar({ handle, avatar })).toStrictEqual(avatar);
  expect(resolveBotAvatar({ handle })).toStrictEqual(avatarFromHandle(handle));
});
