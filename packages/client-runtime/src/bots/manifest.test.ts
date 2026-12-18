// @effect-diagnostics nodeBuiltinImport:off - Runs the bot generator against a temporary directory.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import * as NodeURL from "node:url";

import { describe, expect, it } from "vite-plus/test";

import {
  BOT_AVATAR_COLORS,
  RETIRED_BOT_AVATAR_COLORS,
  botChatTitle,
  decodeBotManifest,
} from "./manifest.ts";

const manifest = {
  version: 1,
  name: "Research Desk",
  handle: "research-desk",
  title: "Researcher",
  description: "",
  provider: null,
  model: null,
  homeThreadTitle: "Bot Chat @research-desk",
  createdAt: "2026-12-03T12:00:00.000Z",
};

describe("decodeBotManifest", () => {
  it("decodes a manifest written by create-bot and matches its dry-run chat title", () => {
    using botsDir = NodeFS.mkdtempDisposableSync(
      NodePath.join(NodeOS.tmpdir(), "t3-bot-manifest-"),
    );
    const script = NodeURL.fileURLToPath(
      new URL("../../../../bots/scripts/create-bot.mjs", import.meta.url),
    );
    const args = [
      script,
      "--name",
      manifest.name,
      "--title",
      manifest.title,
      "--bots-dir",
      botsDir.path,
    ];

    const dryRun = NodeChildProcess.execFileSync(NodeProcess.execPath, [...args, "--dry-run"], {
      encoding: "utf8",
    });
    expect(dryRun).toContain(`--title "${botChatTitle(manifest.handle)}"`);

    NodeChildProcess.execFileSync(NodeProcess.execPath, [...args, "--no-register"]);
    const contents = NodeFS.readFileSync(
      NodePath.join(botsDir.path, manifest.handle, ".bot", "bot.json"),
      "utf8",
    );
    expect(decodeBotManifest(contents)).toStrictEqual({
      ...manifest,
      createdAt: expect.any(String),
    });
  });

  it("keeps a valid avatar override", () => {
    const configured = { ...manifest, avatar: { shape: "hexagon", color: "teal" } };
    expect(decodeBotManifest(JSON.stringify(configured))).toStrictEqual(configured);
  });

  it("keeps a Clear avatar, the last color in the picker", () => {
    const configured = { ...manifest, avatar: { shape: "bubble", color: "clear" } };
    expect(decodeBotManifest(JSON.stringify(configured))).toStrictEqual(configured);
    expect(BOT_AVATAR_COLORS.at(-1)).toBe("clear");
  });

  it.each(["pill", "drop", "cloud", "arch", "shield", "bubble", "play"] as const)(
    "keeps an avatar override with the added %s shape",
    (shape) => {
      const configured = { ...manifest, avatar: { shape, color: "maroon" } };
      expect(decodeBotManifest(JSON.stringify(configured))).toStrictEqual(configured);
    },
  );

  it.each([
    ["rose", "red"],
    ["emerald", "green"],
    ["sky", "cyan"],
    ["indigo", "violet"],
    ["amber", "gold"],
    ["coral", "orange"],
  ] as const)("moves a saved %s avatar to %s and keeps its shape", (retired, replacement) => {
    const saved = { ...manifest, avatar: { shape: "shield", color: retired } };
    const decoded = decodeBotManifest(JSON.stringify(saved));
    expect(decoded).toStrictEqual({ ...manifest, avatar: { shape: "shield", color: replacement } });
    // Saving the decoded bot writes the replacement, never the retired key.
    expect(JSON.parse(JSON.stringify(decoded)).avatar.color).toBe(replacement);
  });

  it("decodes every color key ever shipped to a color in the current palette", () => {
    const firstPalette = ["red", "orange", "amber", "green", "teal", "blue", "violet", "pink"];
    const addedLater = ["yellow", "lime", "emerald", "cyan", "sky", "indigo", "fuchsia", "rose"];
    const neutralsAndExtras = ["black", "white", "gray", "coral", "mint", "gold"];
    const rainbowAdditions = ["maroon", "navy", "lavender", "brown"];
    const glass = ["clear"];
    const shipped = [
      ...firstPalette,
      ...addedLater,
      ...neutralsAndExtras,
      ...rainbowAdditions,
      ...glass,
    ];
    expect(shipped).toHaveLength(27);
    expect(Object.keys(RETIRED_BOT_AVATAR_COLORS).toSorted()).toStrictEqual(
      shipped
        .filter((color) => !(BOT_AVATAR_COLORS as readonly string[]).includes(color))
        .toSorted(),
    );
    for (const color of shipped) {
      const decoded = decodeBotManifest(
        JSON.stringify({ ...manifest, avatar: { shape: "circle", color } }),
      );
      expect(BOT_AVATAR_COLORS, color).toContain(decoded?.avatar?.color);
    }
  });

  it.each([
    { shape: "star", color: "teal" },
    { shape: "hexagon", color: "unknown" },
    { shape: "hexagon" },
    5,
    null,
  ])("ignores an invalid avatar %j and keeps the bot", (avatar) => {
    expect(decodeBotManifest(JSON.stringify({ ...manifest, avatar }))).toStrictEqual(manifest);
  });

  it("accepts a configured provider and model and ignores unknown keys", () => {
    const configuredManifest = { ...manifest, provider: "codex", model: "gpt-6.2-sol" };
    expect(decodeBotManifest(JSON.stringify({ ...configuredManifest, extra: true }))).toEqual(
      configuredManifest,
    );
  });

  it.each([
    ["a missing file", undefined],
    ["a null file result", null],
    ["a missing name", JSON.stringify({ ...manifest, name: undefined })],
    ["a missing nullable key", JSON.stringify({ ...manifest, provider: undefined })],
    ["a field with the wrong type", JSON.stringify({ ...manifest, model: 42 })],
    ["a wrong version", JSON.stringify({ ...manifest, version: 2 })],
    ["invalid JSON", '{"version":'],
  ])("returns null for %s", (_case, contents) => {
    expect(decodeBotManifest(contents)).toBeNull();
  });
});
