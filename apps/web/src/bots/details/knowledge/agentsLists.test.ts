import { describe, expect, it } from "vite-plus/test";

import { EMPTY_RULES_BULLET, fillTemplate } from "../../botTemplate";
import { rulesFromAgentsFile } from "../../newBot/editBot";
import {
  freeReferencePath,
  parseReferences,
  parseRules,
  REFERENCES_HEADING,
  referenceFileName,
  withReferenceAdded,
  withReferenceRemoved,
  withRuleAdded,
  withRuleRemoved,
  withRulesReplaced,
} from "./agentsLists";
import { addReferenceFile, changeAgentsFile, referenceFileText } from "./knowledgeActions";
import { memoryBotFolder } from "./memoryBotFolder";

it("appends and replaces final rules without adding a trailing CR or losing CRLF", () => {
  const source = "## Your rules\r\n- First";
  const expected = source + "\r\n- Second";
  expect(withRuleAdded(source, "Second")).toBe(expected);
  expect(withRulesReplaced(source, "First\nSecond")).toBe(expected);
  expect(withRulesReplaced(expected, "Changed")).toBe("## Your rules\r\n- Changed");
});

it("keeps bullet formatting around a single edit in ten thousand rules and bounds broad rewrites", () => {
  const rules = Array.from({ length: 10_000 }, (_, i) => "Rule " + i);
  const source = "## Your rules\n" + rules.map((rule) => "* " + rule).join("\n");
  rules[5000] = "Updated";
  expect(withRulesReplaced(source, rules.join("\n"))).toBe(
    source.replace("* Rule 5000", "- Updated"),
  );
  const reversed = rules.reverse();
  const prose = "\n\nKeep this paragraph.\n\n";
  const rewritten = withRulesReplaced(
    source.replace("\n* Rule 5000", prose + "* Rule 5000"),
    reversed.join("\n"),
  );
  expect(rewritten).toContain(prose);
  expect(parseRules(rewritten)).toEqual(reversed);
});

const template = fillTemplate({
  name: "Scout",
  title: "Helper",
  createdAt: "2026-12-18T00:00:00Z",
})["AGENTS.md"]!;

/** A hand-edited file: CRLF endings, a custom section before and after the rules, and a fence. */
const CUSTOM = [
  "# Scout",
  "",
  "## Every turn",
  "",
  "1. Read MEMORY.md.  ",
  "",
  "## Accounts",
  "",
  "```md",
  "## Not a heading",
  "```",
  "",
  "## Your rules",
  "",
  "- Ask before posting.",
  "- Keep drafts short,",
  "  and link the source.",
  "",
  "## Notes from Layton",
  "",
  "\tTabs and trailing spaces stay.   ",
  "",
].join("\r\n");

/** Every line of `text` outside the given section, as it is. */
function outside(text: string, heading: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.replace(/\r$/, "") === heading);
  if (start === -1) return text;
  const next = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
  return [...lines.slice(0, start), ...(next === -1 ? [] : lines.slice(next))].join("\n");
}

describe("rules", () => {
  it("reads the same rules as the edit form, without the None yet placeholder", () => {
    expect(parseRules(template)).toEqual([]);
    expect(
      parseRules(
        template.replace(
          EMPTY_RULES_BULLET,
          "- None yet. Layton will add rules as you work together.",
        ),
      ),
    ).toEqual([]);
    expect(parseRules(CUSTOM)).toEqual([
      "Ask before posting.",
      "Keep drafts short, and link the source.",
    ]);
    expect(parseRules(CUSTOM)).toEqual(rulesFromAgentsFile(CUSTOM).split("\n"));
  });

  it("round trips on the template: the first rule takes the placeholder's line and gives it back", () => {
    const added = withRuleAdded(template, "  Ask before\nposting  ")!;
    expect(parseRules(added)).toEqual(["Ask before posting"]);
    expect(added).not.toContain(EMPTY_RULES_BULLET);
    const removed = withRuleRemoved(added, 0, "Ask before posting")!;
    expect(removed).toBe(template);
    expect(parseRules(removed)).toEqual([]);
  });

  it("keeps every other section byte for byte, CRLF included", () => {
    const added = withRuleAdded(CUSTOM, "Never post on weekends.")!;
    expect(parseRules(added)).toEqual([
      "Ask before posting.",
      "Keep drafts short, and link the source.",
      "Never post on weekends.",
    ]);
    expect(added).toContain("  and link the source.\r\n- Never post on weekends.\r\n\r\n## Notes");
    expect(outside(added, "## Your rules")).toBe(outside(CUSTOM, "## Your rules"));

    const removed = withRuleRemoved(added, 1, "Keep drafts short, and link the source.")!;
    expect(parseRules(removed)).toEqual(["Ask before posting.", "Never post on weekends."]);
    expect(outside(removed, "## Your rules")).toBe(outside(CUSTOM, "## Your rules"));
    expect(
      withRuleRemoved(
        withRuleRemoved(removed, 1, "Never post on weekends.")!,
        0,
        "Ask before posting.",
      ),
    ).toContain(`## Your rules\r\n\r\n${EMPTY_RULES_BULLET}\r\n\r\n## Notes from Layton`);
  });

  it("refuses to remove a rule that changed, and ignores an empty one", () => {
    expect(withRuleRemoved(CUSTOM, 0, "Something else")).toBeNull();
    expect(withRuleAdded(CUSTOM, "   ")).toBeNull();
  });

  it("adds the section when the file has none", () => {
    expect(withRuleAdded("# Scout\n", "Be brief.")).toBe(
      "# Scout\n\n## Your rules\n\n- Be brief.\n",
    );
  });
});

describe("references", () => {
  it("round trips: the first one adds the section at the end, the last one takes it away", () => {
    const added = withReferenceAdded(CUSTOM, "Style [v2]", "https://example.com/style guide")!;
    expect(added.startsWith(CUSTOM)).toBe(true);
    expect(added.slice(CUSTOM.length)).toBe(
      `\r\n${REFERENCES_HEADING}\r\n\r\nFiles and links to know about. Open one when the work needs it.\r\n\r\n- [Style \\[v2\\]](https://example.com/style%20guide)\r\n`,
    );
    expect(parseReferences(added)).toEqual([
      { label: "Style [v2]", target: "https://example.com/style%20guide", kind: "link" },
    ]);

    const two = withReferenceAdded(added, "Brief", "references/brief.md")!;
    expect(parseReferences(two).map((reference) => reference.kind)).toEqual(["link", "file"]);
    const one = withReferenceRemoved(two, 1, parseReferences(two)[1]!)!;
    expect(one).toBe(added);
    expect(withReferenceRemoved(one, 0, parseReferences(one)[0]!)).toBe(CUSTOM);
  });

  it("keeps the sections after it when it sits in the middle", () => {
    const middle = `# Scout\n\n${REFERENCES_HEADING}\n\n- [A](https://a.dev)\n\n## Your rules\n\n- Be brief.\n`;
    const removed = withReferenceRemoved(middle, 0, parseReferences(middle)[0]!)!;
    expect(removed).toBe("# Scout\n\n## Your rules\n\n- Be brief.\n");
    expect(withReferenceRemoved(middle, 0, { label: "B", target: null, kind: "note" })).toBeNull();
  });

  it("copies a file into references under a free name, then lists it", async () => {
    const folder = memoryBotFolder("scout", {
      "AGENTS.md": template,
      "GEMINI.md": template,
      "references/Brand-Guide.md": "taken",
    });
    expect(
      await addReferenceFile(folder, { name: "Brand Guide.md", text: "# Brand" }, "Brand Guide.md"),
    ).toBe("ok");
    expect(folder.files.get("references/Brand-Guide-2.md")).toBe("# Brand");
    expect(parseReferences(folder.files.get("AGENTS.md")!)).toEqual([
      { label: "Brand Guide.md", target: "references/Brand-Guide-2.md", kind: "file" },
    ]);
    expect(folder.files.get("GEMINI.md")).toBe(folder.files.get("AGENTS.md"));
    expect(referenceFileName("../../.env")).toBe("env");
    expect(await freeReferencePath("a.txt", async () => false)).toBe("references/a.txt");
  });

  it("stops on a read that fails, writing nothing, and on a name search that never ends", async () => {
    const folder = memoryBotFolder("scout", {
      "AGENTS.md": template,
      "GEMINI.md": template,
      "references/Brand-Guide.md": "taken",
    });
    const before = new Map(folder.files);
    let reads = 0;
    // The connection dropped: every read of the references folder fails.
    const dropped = {
      ...folder,
      read: async (path: string) => {
        if (!path.startsWith("references/")) return folder.read(path);
        reads += 1;
        return { ok: false, reason: "unreadable" } as const;
      },
    };
    expect(
      await addReferenceFile(
        dropped,
        { name: "Brand Guide.md", text: "# Brand" },
        "Brand Guide.md",
      ),
    ).toBe("names-unchecked");
    expect(reads).toBe(1);
    expect(folder.files).toEqual(before);

    // A file there that is not text still holds its name.
    const binary = {
      ...folder,
      read: async (path: string) =>
        path === "references/Brand-Guide.md"
          ? ({ ok: false, reason: "binary" } as const)
          : folder.read(path),
    };
    expect(
      await addReferenceFile(binary, { name: "Brand Guide.md", text: "# Brand" }, "Brand Guide.md"),
    ).toBe("ok");
    expect(folder.files.get("references/Brand-Guide-2.md")).toBe("# Brand");

    let tries = 0;
    expect(
      await freeReferencePath("a.txt", async () => {
        tries += 1;
        return true;
      }),
    ).toBeNull();
    expect(tries).toBe(100);
  });

  it("reads a picked file as strict UTF-8 text", async () => {
    expect(await referenceFileText(new Blob(["# Brand\n"]))).toEqual({ text: "# Brand\n" });
    // Latin-1 "café": the é byte alone is not UTF-8, so nothing is turned into U+FFFD.
    expect(await referenceFileText(new Blob([new Uint8Array([0x63, 0x61, 0x66, 0xe9])]))).toBe(
      "not-utf8",
    );
    expect(await referenceFileText(new Blob(["a\u0000b"]))).toBe("binary");
  });

  it("writes nothing when the change no longer applies", async () => {
    const folder = memoryBotFolder("scout", { "AGENTS.md": template });
    expect(await changeAgentsFile(folder, () => null)).toBe("changed");
    expect(folder.files.has("GEMINI.md")).toBe(false);
  });
});

/** Example blocks that hold a "## Your rules" and a "## References" before the real ones. */
const FENCED = [
  "# Scout",
  "",
  "## How to write instructions",
  "",
  "```md",
  "## Your rules",
  "",
  "- Example rule.",
  "```",
  "",
  "~~~",
  "## References",
  "",
  "- [Example](https://example.com)",
  "~~~",
  "",
  "## Your rules",
  "",
  "- Real rule.",
  "",
  "## References",
  "",
  "- [Real](https://real.dev)",
  "",
].join("\n");

describe("fenced examples", () => {
  it("reads and changes only the real sections", () => {
    expect(parseRules(FENCED)).toEqual(["Real rule."]);
    expect(parseReferences(FENCED)).toEqual([
      { label: "Real", target: "https://real.dev", kind: "link" },
    ]);

    const added = withRuleAdded(FENCED, "Second.")!;
    expect(added).toBe(FENCED.replace("- Real rule.\n", "- Real rule.\n- Second.\n"));
    expect(withRuleRemoved(added, 1, "Second.")).toBe(FENCED);
    expect(withRuleRemoved(FENCED, 0, "Real rule.")).toBe(
      FENCED.replace("- Real rule.\n", `${EMPTY_RULES_BULLET}\n`),
    );

    const linked = withReferenceAdded(FENCED, "Docs", "https://docs.dev")!;
    expect(linked).toBe(
      `${FENCED}- [Docs](https://docs.dev)\n`.replace("\n\n- [Docs]", "\n- [Docs]"),
    );
    expect(withReferenceRemoved(linked, 1, parseReferences(linked)[1]!)).toBe(FENCED);
  });

  it("skips a fence inside the rules section itself", () => {
    const text = [
      "## Your rules",
      "",
      "- Real rule.",
      "",
      "```sh",
      "- not a rule",
      "## Not a heading",
      "```",
      "",
      "## Notes",
      "",
    ].join("\n");
    expect(parseRules(text)).toEqual(["Real rule."]);
    expect(withRulesReplaced(text, "Real rule.\nNew one.")).toBe(
      text.replace("- Real rule.\n", "- Real rule.\n- New one.\n"),
    );
  });
});

describe("withRulesReplaced", () => {
  it("changes only the rules, keeping every other byte of a hand-edited file", () => {
    const replaced = withRulesReplaced(CUSTOM, "Ask before posting.\n\n  Cite sources.  \n");
    expect(parseRules(replaced)).toEqual(["Ask before posting.", "Cite sources."]);
    expect(outside(replaced, "## Your rules")).toBe(outside(CUSTOM, "## Your rules"));
    expect(replaced.split("\r\n").length).toBe(replaced.split("\n").length);
    expect(withRulesReplaced(CUSTOM, parseRules(CUSTOM).join("\n"))).toBe(CUSTOM);
  });

  it("keeps an example or a paragraph between two rules byte for byte on every edit", () => {
    const between = [
      "Before posting, say why:",
      "",
      "```md",
      "- Not a rule, an example.",
      "## Not a heading",
      "```",
      "",
      "Plain prose about the next rule.  ",
    ];
    const text = [
      "# Scout",
      "",
      "## Your rules",
      "",
      "- Ask before posting.",
      "",
      ...between,
      "",
      "- Cite sources.",
      "",
      "## Notes",
      "",
      "Keep this.",
      "",
    ].join("\r\n");
    const middle = between.join("\r\n");
    expect(parseRules(text)).toEqual(["Ask before posting.", "Cite sources."]);

    const cases: [string, string[]][] = [
      ["Ask before posting.\nCite sources.", ["Ask before posting.", "Cite sources."]],
      ["Ask first.\nCite sources.", ["Ask first.", "Cite sources."]],
      ["Ask before posting.\nCite every source.", ["Ask before posting.", "Cite every source."]],
      ["Cite sources.", ["Cite sources."]],
      ["Ask before posting.", ["Ask before posting."]],
      [
        "New first.\nAsk before posting.\nCite sources.\nNew last.",
        ["New first.", "Ask before posting.", "Cite sources.", "New last."],
      ],
      ["", []],
    ];
    for (const [edited, rules] of cases) {
      const saved = withRulesReplaced(text, edited);
      expect(saved).toContain(`\r\n\r\n${middle}\r\n\r\n`);
      expect(saved).toContain("## Notes\r\n\r\nKeep this.\r\n");
      expect(saved.split("\r\n").length).toBe(saved.split("\n").length);
      expect(parseRules(saved)).toEqual(rules);
    }
    // Rules that stay keep their own place around the example.
    expect(withRulesReplaced(text, "Cite sources.")).toBe(
      text.replace("- Ask before posting.\r\n", ""),
    );
    expect(withRulesReplaced(text, "Ask before posting.\nAlso this.\nCite sources.")).toBe(
      text.replace("- Ask before posting.\r\n", "- Ask before posting.\r\n- Also this.\r\n"),
    );
    expect(withRulesReplaced(text, "")).toBe(
      text
        .replace("- Ask before posting.\r\n", `${EMPTY_RULES_BULLET}\r\n`)
        .replace("- Cite sources.\r\n", ""),
    );
  });

  it("gives back the placeholder when every rule goes, and the first rule takes it again", () => {
    const empty = withRulesReplaced(template, "");
    expect(empty).toBe(template);
    const one = withRulesReplaced(template, "Be brief.");
    expect(parseRules(one)).toEqual(["Be brief."]);
    expect(withRulesReplaced(one, "")).toBe(template);
  });
});
