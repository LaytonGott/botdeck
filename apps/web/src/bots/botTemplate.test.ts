// @effect-diagnostics nodeBuiltinImport:off - compares against the real CLI and its output on disk.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { decodeBotManifest } from "./botManifest";
import { EMPTY_RULES_BULLET, fillTemplate, toHandle } from "./botTemplate";

describe("toHandle", () => {
  it.each([
    ["Élodie Ångström", "elodie-angstrom"],
    ["  Bot   Name\t2  ", "bot-name-2"],
    ["🤖+Scout_&—Editor!?", "scout-editor"],
    ["Ｂｏｔ ①", "bot-1"],
    [`${"a".repeat(31)} Next`, `${"a".repeat(31)}-`],
  ])("normalizes %j to %j", (name, expected) => {
    expect(toHandle(name)).toBe(expected);
  });

  it.each(["", " \t\n", "🤖!?–"])("rejects %j", (name) => {
    expect(() => toHandle(name)).toThrow("Can't make a handle from name");
  });
});

describe("fillTemplate", () => {
  it.each([
    ["Sam", "Sam"],
    ["", "your person"],
  ])("fills the owner %j in both instruction files", (owner, expected) => {
    const files = fillTemplate({
      name: "Scout",
      title: "Research assistant",
      createdAt: "2026-12-01",
      owner,
    });
    for (const path of ["AGENTS.md", ".agents/skills/bot-protocol/SKILL.md"]) {
      expect(files[path]).toContain(expected);
      expect(files[path]).not.toMatch(/Layton|{{OWNER}}/);
    }
    expect(files["AGENTS.md"]).toContain("Rules get added as you work together.");
  });

  it("uses the supplied handle in the instructions and home thread title", () => {
    const files = fillTemplate({
      name: "Scout Two",
      handle: "scout",
      title: "Research assistant",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    expect(files["AGENTS.md"]).toContain("**Scout Two** (@scout)");
    expect(JSON.parse(files[".bot/bot.json"]!)).toMatchObject({
      handle: "scout",
      homeThreadTitle: "Bot Chat @scout",
    });
  });

  it("writes a picked face into the manifest, and none when no face was picked", () => {
    const vars = { name: "Scout", title: "Research assistant", createdAt: "2026-12-01" };
    const withFace = fillTemplate({ ...vars, avatar: { shape: "blob", color: "lime" } });
    expect(decodeBotManifest(withFace[".bot/bot.json"]!)?.avatar).toEqual({
      shape: "blob",
      color: "lime",
    });
    for (const avatar of [undefined, null]) {
      const manifest = JSON.parse(fillTemplate({ ...vars, avatar })[".bot/bot.json"]!);
      expect(manifest).not.toHaveProperty("avatar");
    }
    // Only the manifest carries the face; every other file matches a bot without one.
    const without = fillTemplate(vars);
    for (const [path, content] of Object.entries(withFace)) {
      if (path !== ".bot/bot.json") expect(content, path).toBe(without[path]);
    }
  });

  it.each([
    { name: "Scout", title: "Research assistant" },
    {
      name: "Élodie & Co. 🤖",
      title: 'Editor "at large"',
      description: "Review $& and leave {{RULES}} literal.\nKeep the original.",
      rules: "  Keep headings.  \\n  \n  Use café as the example.  \n",
      provider: "codex",
      model: "test-model",
    },
  ])("matches create-bot apart from the app owner wording for $name", (vars) => {
    using temp = NodeFS.mkdtempDisposableSync(NodePath.join(NodeOS.tmpdir(), "t3-bot-template-"));
    const script = NodePath.resolve(import.meta.dirname, "../../../../bots/scripts/create-bot.mjs");
    const args = Object.entries(vars).flatMap(([key, value]) => [`--${key}`, value]);
    NodeChildProcess.execFileSync(process.execPath, [
      script,
      "--no-register",
      "--bots-dir",
      temp.path,
      ...args,
    ]);

    const handle = toHandle(vars.name);
    expect(NodeFS.readdirSync(temp.path)).toEqual([handle]);
    const botDir = NodePath.join(temp.path, handle);
    const { createdAt } = JSON.parse(
      NodeFS.readFileSync(NodePath.join(botDir, ".bot/bot.json"), "utf8"),
    ) as { createdAt: string };
    const actual = fillTemplate({ ...vars, createdAt });
    const expectedPaths = NodeFS.readdirSync(botDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => NodePath.relative(botDir, NodePath.join(entry.parentPath, entry.name)))
      .map((path) => path.replaceAll(NodePath.sep, "/"))
      .filter((path) => !path.startsWith(".git/"));

    expect(Object.keys(actual).sort()).toEqual(expectedPaths.sort());
    for (const [path, content] of Object.entries(actual)) {
      // The standalone CLI has no app profile and leaves the owner token intact.
      const cli = NodeFS.readFileSync(NodePath.join(botDir, path), "utf8");
      expect(content, path).toBe(
        cli
          .replaceAll("{{OWNER}}", "your person")
          .replace("- None yet. Layton will add rules as you work together.", EMPTY_RULES_BULLET),
      );
    }
  });
});
