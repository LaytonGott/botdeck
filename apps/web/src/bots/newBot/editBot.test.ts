import { ProviderInstanceId, type ScopedProjectRef } from "@t3tools/contracts";
import { describe, expect, expectTypeOf, it } from "vite-plus/test";

import { EMPTY_RULES_BULLET, fillTemplate } from "../botTemplate";
import type { Bot } from "../botRoster";
import type { BotAvatarSpec } from "../botManifest";
import { makeBotManifest, makeBotProject } from "../testing/fixtures";
import type { BotFormValues } from "./botFormValues";
import {
  buildEditBotWrites,
  type EditableBotValues,
  editableValuesForBot,
  rulesFromAgentsFile,
} from "./editBot";
import { useEditBot } from "./useEditBot";

const manifest = makeBotManifest({ description: "Find primary sources." });
const modelSelection = {
  instanceId: ProviderInstanceId.make("codex_work"),
  model: "research-model",
  options: [{ id: "reasoningEffort", value: "high" }],
};
const rules = "Be brief\nCite sources";

it("exposes the edit contract used by the dialog", () => {
  expectTypeOf(useEditBot).parameters.toEqualTypeOf<[ScopedProjectRef | null]>();
  expectTypeOf(useEditBot).returns.toEqualTypeOf<{
    readonly initialValues: BotFormValues | null;
    readonly initialAvatar: BotAvatarSpec | null;
    readonly isPending: boolean;
    readonly error: string | null;
    save(
      values: BotFormValues,
      avatar?: BotAvatarSpec | null,
    ): Promise<{ ok: true } | { ok: false; message: string }>;
  }>();
});

describe("rulesFromAgentsFile", () => {
  it("reads rule bullets from generated instructions through the end of the file", () => {
    const agents = fillTemplate({ ...manifest, rules })["AGENTS.md"]!;
    expect(rulesFromAgentsFile(agents)).toBe(rules);
  });

  it.each([fillTemplate(manifest)["AGENTS.md"]!, "## Your style\n- Be brief", "", null])(
    "returns empty rules for the placeholder or missing section (%#)",
    (text) => {
      expect(rulesFromAgentsFile(text)).toBe("");
    },
  );

  it("ignores other sections and non-bullet lines in CRLF files", () => {
    const agents = "## Your rules\r\nNotes\r\n- Be brief\r\n## More\r\n- Cite sources";
    expect(rulesFromAgentsFile(agents)).toBe("Be brief");
  });

  it("reads star, plus and numbered bullets, sub-bullets and continuation lines", () => {
    const agents = [
      "## Your rules",
      "",
      "* Star rule",
      "+ Plus rule",
      "1. Numbered rule",
      "2) Paren rule",
      "- Wrapped rule",
      "that continues",
      "  - Sub bullet",
      "    indented continuation",
      "",
      "  after a blank line",
      "",
      "Closing note",
      "- ",
      "-",
      "## Next",
      "- Not a rule",
    ].join("\n");
    expect(rulesFromAgentsFile(agents)).toBe(
      [
        "Star rule",
        "Plus rule",
        "Numbered rule",
        "Paren rule",
        "Wrapped rule that continues",
        "Sub bullet indented continuation after a blank line",
      ].join("\n"),
    );
  });
});

describe("editableValuesForBot", () => {
  it("prefills manifest fields, parsed rules and the full project model selection", () => {
    const project = makeBotProject({ defaultModelSelection: modelSelection });
    const agents = fillTemplate({ ...manifest, rules })["AGENTS.md"]!;
    expect(editableValuesForBot({ project, manifest }, agents)).toEqual({
      name: manifest.name,
      title: manifest.title,
      description: manifest.description,
      rules,
      modelSelection,
      avatar: null,
    });
  });

  it("prefills the manifest avatar", () => {
    const avatar = { shape: "squircle", color: "teal" } as const;
    const project = makeBotProject();
    expect(
      editableValuesForBot({ project, manifest: { ...manifest, avatar } }, null).avatar,
    ).toEqual(avatar);
  });

  it.each([
    [manifest.provider, manifest.model, { instanceId: manifest.provider, model: manifest.model }],
    [null, manifest.model, null],
    [manifest.provider, null, null],
  ] as const)("uses the manifest fallback for %s and %s", (provider, model, expected) => {
    const bot = { project: makeBotProject(), manifest: { ...manifest, provider, model } };
    expect(editableValuesForBot(bot, null).modelSelection).toEqual(expected);
  });
});

describe("buildEditBotWrites", () => {
  const bot = { manifest: { ...manifest, nickname: "Scout" } };
  const values: EditableBotValues = {
    name: "Scout Two",
    title: "Editor",
    description: "Review sources.",
    rules,
    modelSelection,
    avatar: null,
  };

  it("rewrites the two instructions files and preserves the bot's identity and extra metadata", () => {
    const writes = buildEditBotWrites(bot, values);
    const paths = writes.map((write) => write.relativePath);
    expect(paths).toEqual(["AGENTS.md", "GEMINI.md", ".bot/bot.json"]);
    expect(paths).not.toContain("MEMORY.md");
    const agents = writes[0]!.contents;
    expect(agents).toBe(fillTemplate({ ...manifest, ...values })["AGENTS.md"]);
    expect(writes[1]!.contents).toBe(agents);
    expect(writes[2]!.contents).toBe(
      JSON.stringify(
        {
          ...bot.manifest,
          name: "Scout Two",
          title: "Editor",
          description: "Review sources.",
          provider: modelSelection.instanceId,
          model: modelSelection.model,
        },
        null,
        2,
      ) + "\n",
    );
  });

  it("keeps rules written in other bullet forms when saving an unchanged form", () => {
    const original = fillTemplate(manifest)["AGENTS.md"]!.replace(
      EMPTY_RULES_BULLET,
      "* Star rule\n1. Numbered rule\n- Wrapped rule\n  that continues\n  - Sub bullet",
    );
    const project = makeBotProject({ defaultModelSelection: modelSelection });
    const saved = buildEditBotWrites(
      { manifest },
      editableValuesForBot({ project, manifest }, original),
    )[0]!.contents;
    const expected = ["Star rule", "Numbered rule", "Wrapped rule that continues", "Sub bullet"];
    expect(saved).toContain(expected.map((rule) => `- ${rule}`).join("\n"));
    expect(rulesFromAgentsFile(saved)).toBe(expected.join("\n"));
  });

  it("keeps sections added by hand, in place, when the template sections are rewritten", () => {
    const template = fillTemplate(manifest)["AGENTS.md"]!;
    const custom = [
      "## How you write posts",
      "",
      "Run the script. Never write a post yourself.",
      "",
      "```md",
      "## Example",
      "not a heading inside a code block",
      "```",
    ].join("\n");
    const firstHeading = template.indexOf("\n## ");
    const current = template.replace("\n## Your rules", `\n${custom}\n\n## Your rules`);
    expect(current).not.toBe(template);
    const agents = buildEditBotWrites(bot, values, current)[0]!.contents;
    expect(agents).toContain(custom);
    expect(agents.indexOf(custom)).toBeLessThan(agents.indexOf("\n## Your rules\n"));
    expect(agents).toContain("Editor");
    expect(rulesFromAgentsFile(agents)).toBe(rules);
    // Saving again keeps exactly one copy.
    expect(buildEditBotWrites(bot, values, agents)[0]!.contents).toBe(agents);
    // Nothing added by hand: the template output is written unchanged.
    expect(buildEditBotWrites(bot, values, template)[0]!.contents).toBe(
      fillTemplate({ ...manifest, ...values })["AGENTS.md"],
    );
    expect(firstHeading).toBeGreaterThan(0);
  });

  it("keeps a repeated template heading and a fence closed only by a bare marker", () => {
    const template = fillTemplate(manifest)["AGENTS.md"]!;
    const extra = "## Your rules\n\n- A second rules list written by hand";
    const fenced = "## Notes\n\n```md\n``` not a close\n## Inside\n```";
    const current = `${template.trimEnd()}\n\n${extra}\n\n${fenced}\n`;
    const agents = buildEditBotWrites(bot, values, current)[0]!.contents;
    expect(agents).toContain(extra);
    expect(agents).toContain(fenced);
    expect(agents.split("## Your rules").length - 1).toBe(2);
    expect(buildEditBotWrites(bot, values, agents)[0]!.contents).toBe(agents);
  });

  it("keeps a fenced '## Your rules' example and reads the real rules under it", () => {
    const template = fillTemplate({ ...manifest, rules: "Real rule" })["AGENTS.md"]!;
    // An example block before the real heading, in a section written by hand.
    const example = [
      "## How to write rules",
      "",
      "```md",
      "## Your rules",
      "",
      "- Example rule",
      "```",
    ].join("\n");
    const current = template.replace("\n## Your rules", `\n${example}\n\n## Your rules`);
    const project = makeBotProject({ defaultModelSelection: modelSelection });
    const editable = editableValuesForBot({ project, manifest }, current);
    expect(editable.rules).toBe("Real rule");
    expect(rulesFromAgentsFile(current)).toBe("Real rule");

    // Saving only the name keeps the example and the real rules as they were.
    const saved = buildEditBotWrites({ manifest }, { ...editable, name: "Scout Two" }, current)[0]!
      .contents;
    expect(saved).toContain(example);
    expect(saved).toContain("- Real rule");
    expect(saved.split("## Your rules").length - 1).toBe(2);
    expect(rulesFromAgentsFile(saved)).toBe("Real rule");
    expect(
      buildEditBotWrites({ manifest }, { ...editable, name: "Scout Two" }, saved)[0]!.contents,
    ).toBe(saved);
  });

  it("keeps a fenced '## Your rules' example directly under the real rules in both files", () => {
    const template = fillTemplate({ ...manifest, rules: "Real rule" })["AGENTS.md"]!;
    const example = ["```md", "## Your rules", "", "- Example rule", "```"].join("\n");
    const styleExample = ["~~~", "## Every turn", "~~~"].join("\n");
    const current = `${template.trimEnd()}\n\n${example}\n`.replace(
      "\n## Your rules",
      `\n${styleExample}\n\n## Your rules`,
    );
    const project = makeBotProject({ defaultModelSelection: modelSelection });
    const editable = editableValuesForBot({ project, manifest }, current);
    expect(editable.rules).toBe("Real rule");

    const writes = buildEditBotWrites({ manifest }, { ...editable, name: "Scout Two" }, current);
    for (const write of writes.slice(0, 2)) {
      expect(write.contents).toContain(`- Real rule\n\n${example}\n`);
      expect(write.contents).toContain(styleExample);
      expect(write.contents).toContain("Scout Two");
      expect(rulesFromAgentsFile(write.contents)).toBe("Real rule");
    }
    expect(writes.map((write) => write.relativePath).slice(0, 2)).toEqual([
      "AGENTS.md",
      "GEMINI.md",
    ]);
    const saved = writes[0]!.contents;
    expect(writes[1]!.contents).toBe(saved);
    // Saving again keeps one copy of each example.
    const again = buildEditBotWrites({ manifest }, { ...editable, name: "Scout Two" }, saved);
    expect(again[0]!.contents).toBe(saved);
    expect(again[1]!.contents).toBe(saved);
    expect(saved.split(example).length - 1).toBe(1);
    // A rules edit keeps the example too.
    const edited = buildEditBotWrites({ manifest }, { ...editable, rules: "New rule" }, saved)[0]!
      .contents;
    expect(edited).toContain(`- New rule\n\n${example}\n`);
    expect(rulesFromAgentsFile(edited)).toBe("New rule");
  });

  it("replaces or drops a fenced example in the instructions, keeping hand-added ones", () => {
    const oldJson = ["```json", '{ "old": true }', "```"].join("\n");
    const newJson = ["```json", '{ "new": true }', "```"].join("\n");
    const withJson = { ...manifest, description: `Reply like this:\n\n${oldJson}` };
    const handPreamble = ["~~~", "## Every turn (an example of mine)", "~~~"].join("\n");
    const handRules = ["```md", "## Your rules", "- Example rule", "```"].join("\n");
    const current =
      `${fillTemplate({ ...withJson, rules: "Real rule" })["AGENTS.md"]!.trimEnd()}\n\n${handRules}\n`.replace(
        "\n## Every turn",
        `\n${handPreamble}\n\n## Every turn`,
      );
    const project = makeBotProject({ defaultModelSelection: modelSelection });
    const editable = editableValuesForBot({ project, manifest: withJson }, current);
    const save = (description: string) =>
      buildEditBotWrites({ manifest: withJson }, { ...editable, description }, current);

    for (const [description, kept, gone] of [
      [`Reply like this:\n\n${newJson}`, [newJson], [oldJson]],
      ["Reply in plain text.", [], [oldJson, newJson]],
      [withJson.description, [oldJson], [newJson]],
    ] as const) {
      const writes = save(description).slice(0, 2);
      expect(writes.map((write) => write.relativePath)).toEqual(["AGENTS.md", "GEMINI.md"]);
      for (const { contents } of writes) {
        for (const block of kept) expect(contents.split(block).length - 1).toBe(1);
        for (const block of gone) expect(contents).not.toContain(block);
        expect(contents).toContain(handPreamble);
        expect(contents).toContain(`- Real rule\n\n${handRules}\n`);
        expect(rulesFromAgentsFile(contents)).toBe("Real rule");
      }
    }
  });

  it("keeps the manifest provider and model when no selection is supplied", () => {
    const writes = buildEditBotWrites(bot, { ...values, modelSelection: null });
    expect(JSON.parse(writes[2]!.contents)).toMatchObject({
      provider: manifest.provider,
      model: manifest.model,
    });
  });

  it("writes the chosen avatar, keeps an unchanged one and removes it when reset", () => {
    const avatar = { shape: "squircle", color: "teal" } as const;
    const written = (b: Pick<Bot, "manifest">, v: EditableBotValues) =>
      JSON.parse(buildEditBotWrites(b, v)[2]!.contents);
    expect(written(bot, { ...values, avatar })).toMatchObject({ avatar });
    const withAvatar = { manifest: { ...bot.manifest, avatar } };
    const project = makeBotProject({ defaultModelSelection: modelSelection });
    expect(
      written(withAvatar, editableValuesForBot({ project, ...withAvatar }, null)),
    ).toMatchObject({
      avatar,
    });
    expect(written(withAvatar, { ...values, avatar: null })).not.toHaveProperty("avatar");
  });
});
