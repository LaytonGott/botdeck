import { toHtml } from "hast-util-to-html";
import { describe, expect, it } from "vite-plus/test";

import { wordsHast } from "~/markdown/wordsHast";
import {
  joinBubbleBlocks,
  messageDefinitions,
  rendersNothing,
  splitBubbleBlocks,
  splitTextLinks,
} from "./bubbleBlocks";

describe("splitTextLinks", () => {
  it("finds links and leaves trailing punctuation as text", () => {
    expect(splitTextLinks("See https://t3.codes/docs. And (http://a.io/x)!")).toEqual([
      { kind: "text", text: "See " },
      { kind: "link", text: "https://t3.codes/docs" },
      { kind: "text", text: ". And (" },
      { kind: "link", text: "http://a.io/x" },
      { kind: "text", text: ")!" },
    ]);
  });

  it("keeps balanced brackets inside a link and drops unmatched ones", () => {
    const wiki = "https://en.wikipedia.org/wiki/Rust_(programming_language)";
    expect(splitTextLinks(`Read ${wiki}. Or (${wiki}).`)).toEqual([
      { kind: "text", text: "Read " },
      { kind: "link", text: wiki },
      { kind: "text", text: ". Or (" },
      { kind: "link", text: wiki },
      { kind: "text", text: ")." },
    ]);
  });

  it("keeps text without links whole", () => {
    expect(splitTextLinks("line one\nline two")).toEqual([
      { kind: "text", text: "line one\nline two" },
    ]);
    expect(splitTextLinks("")).toEqual([]);
  });
});

const TABLE = [
  "| Stop | Arrive |",
  "| --- | ---: |",
  "| Saddle | 8:40 |",
  "| Lookout | 10:30 |",
].join("\n");

const NUMBERED_STEPS = [
  "1. Install the tools:",
  "",
  "   ```sh",
  "   vp i",
  "   ```",
  "",
  "   Then open the app.",
  "2. Sign in.",
].join("\n");

// Kind and text of each block, for cases where the separators are not the point.
const parts = (message: string) =>
  splitBubbleBlocks(message).map(({ kind, markdown }) => ({ kind, markdown }));

describe("splitBubbleBlocks", () => {
  it("puts a table in its own block between the prose around it", () => {
    const message = `Here is the plan:\n\n${TABLE}\n\nStart **early**.\n\nThe climb comes first.`;
    expect(parts(message)).toEqual([
      { kind: "text", markdown: "Here is the plan:" },
      { kind: "table", markdown: TABLE },
      { kind: "text", markdown: "Start **early**.\n\nThe climb comes first." },
    ]);
  });

  it("keeps a body row without pipes in the table", () => {
    const table = "| Name | Role |\n| --- | --- |\nAlice\n| Bob | Guide |";
    expect(parts(`${table}\n\nThat is everyone.`)).toEqual([
      { kind: "table", markdown: table },
      { kind: "text", markdown: "That is everyone." },
    ]);
  });

  it("keeps a row that starts with an autolink or an inline tag in the table", () => {
    const table = [
      "| Site | Status |",
      "| --- | --- |",
      "<https://example.org> | Ready",
      "<b>Docs</b> | Draft",
    ].join("\n");
    expect(parts(`${table}\n\nAll good.`)).toEqual([
      { kind: "table", markdown: table },
      { kind: "text", markdown: "All good." },
    ]);
  });

  it("ends a table at a heading or an HTML block that follows it", () => {
    const table = "| Name | Role |\n| --- | --- |\n| Bob | Guide |";
    expect(parts(`${table}\n## Totals | 1`)).toEqual([
      { kind: "table", markdown: table },
      { kind: "text", markdown: "## Totals | 1" },
    ]);
    expect(parts(`${table}\n<div>Totals</div>`)).toEqual([
      { kind: "table", markdown: table },
      { kind: "text", markdown: "<div>Totals</div>" },
    ]);
  });

  it("splits a fence or table indented at the top level, but not one under a numbered step", () => {
    const fence = "   ```sh\n   vp i\n   ```";
    expect(parts(`Run this:\n\n${fence}\n\nDone.`)).toEqual([
      { kind: "text", markdown: "Run this:" },
      { kind: "code", markdown: fence },
      { kind: "text", markdown: "Done." },
    ]);
    const table = "  | a | b |\n  | - | - |\n  | 1 | 2 |";
    expect(parts(`Totals:\n\n${table}`)).toEqual([
      { kind: "text", markdown: "Totals:" },
      { kind: "table", markdown: table },
    ]);
    expect(parts(NUMBERED_STEPS)).toEqual([{ kind: "text", markdown: NUMBERED_STEPS }]);
  });

  it("gives a fence in CRLF text its own block and keeps every line break", () => {
    const message = "Run this:\r\n\r\n```sh\r\nvp i\r\n```\r\n\r\nDone.\r\n";
    const blocks = splitBubbleBlocks(message);
    expect(blocks).toEqual([
      { kind: "text", markdown: "Run this:", separator: "" },
      { kind: "code", markdown: "```sh\r\nvp i\r\n```", separator: "\r\n\r\n" },
      { kind: "text", markdown: "Done.", separator: "\r\n\r\n" },
    ]);
    expect(joinBubbleBlocks(blocks)).toBe("Run this:\r\n\r\n```sh\r\nvp i\r\n```\r\n\r\nDone.");
  });

  it("keeps the exact text between blocks so the join gives the message back", () => {
    const message =
      "Intro.\n\n\n```sh\nvp i\n```\n\n\n\nOutro.\n\n| a | b |\n| - | - |\n\n \n\nEnd.";
    const blocks = splitBubbleBlocks(message);
    expect(blocks.map((block) => block.kind)).toEqual(["text", "code", "text", "table", "text"]);
    expect(blocks.map((block) => block.separator)).toEqual([
      "",
      "\n\n\n",
      "\n\n\n\n",
      "\n\n",
      "\n\n \n\n",
    ]);
    expect(blocks[1]!.markdown).toBe("```sh\nvp i\n```");
    expect(joinBubbleBlocks(blocks)).toBe(message);

    const spaced = "Intro\n \n~~~\nx\n~~~";
    const spacedBlocks = splitBubbleBlocks(spaced);
    expect(spacedBlocks).toEqual([
      { kind: "text", markdown: "Intro", separator: "" },
      { kind: "code", markdown: "~~~\nx\n~~~", separator: "\n \n" },
    ]);
    expect(joinBubbleBlocks(spacedBlocks)).toBe(spaced);

    const tight = "Text\n| a | b |\n| - | - |\nAfter\n\n```\nx\n```";
    const tightBlocks = splitBubbleBlocks(tight);
    expect(tightBlocks.map((block) => block.kind)).toEqual(["text", "table", "code"]);
    expect(tightBlocks[1]!.separator).toBe("\n");
    expect(joinBubbleBlocks(tightBlocks)).toBe(tight);
  });

  it("gives each of two fences its own block", () => {
    const message = "Run this:\n\n```sh\nvp i\n```\n\nThen:\n\n~~~ts\nconst a = 1;\n~~~";
    expect(parts(message)).toEqual([
      { kind: "text", markdown: "Run this:" },
      { kind: "code", markdown: "```sh\nvp i\n```" },
      { kind: "text", markdown: "Then:" },
      { kind: "code", markdown: "~~~ts\nconst a = 1;\n~~~" },
    ]);
  });

  it("keeps a table-shaped fence body inside the code block", () => {
    const fence = "```md\n| a | b |\n| - | - |\n| 1 | 2 |\n```";
    expect(parts(`Example:\n\n${fence}`)).toEqual([
      { kind: "text", markdown: "Example:" },
      { kind: "code", markdown: fence },
    ]);
  });

  it("keeps a fence marker inside a table cell in the table", () => {
    const table = "| Syntax | Meaning |\n| --- | --- |\n| ``` | a fence |";
    expect(parts(table)).toEqual([{ kind: "table", markdown: table }]);
  });

  it("does not treat a pipe in prose or a setext heading as a table", () => {
    const message = "Use `a | b` here\nnext line\n\nleft | right\n---";
    expect(parts(message)).toEqual([{ kind: "text", markdown: message }]);
  });

  it("runs an unclosed fence to the end, as while streaming", () => {
    expect(parts("Here:\n\n```ts\nconst a")).toEqual([
      { kind: "text", markdown: "Here:" },
      { kind: "code", markdown: "```ts\nconst a" },
    ]);
  });

  it("joins back to the input without its leading and trailing blank lines", () => {
    const body = `  Intro line\n\n${TABLE}\n\n\`\`\`js\nx()\n\`\`\`\n\n\tOutro.`;
    const blocks = splitBubbleBlocks(`\n \n${body}\n\n\t\n`);
    expect(blocks.map((block) => block.kind)).toEqual(["text", "table", "code", "text"]);
    expect(joinBubbleBlocks(blocks)).toBe(body);
    expect(blocks.map((block) => block.markdown).join("\n\n")).toBe(body);
  });

  it("keeps the leading spaces and tabs of every block", () => {
    const indented = "    const a = 1;\n    const b = 2;";
    expect(parts(`\n${indented}\n`)).toEqual([{ kind: "text", markdown: indented }]);
    expect(parts("\tfirst\n\tsecond")).toEqual([{ kind: "text", markdown: "\tfirst\n\tsecond" }]);

    const fence = "  ```python\n  print('hi')\n    nested()\n  ```";
    expect(parts(`${fence}\n\n  Indented prose.`)).toEqual([
      { kind: "code", markdown: fence },
      { kind: "text", markdown: "  Indented prose." },
    ]);
    expect(parts(`Before:\n\n  | a | b |\n  | - | - |`)).toEqual([
      { kind: "text", markdown: "Before:" },
      { kind: "table", markdown: "  | a | b |\n  | - | - |" },
    ]);
  });

  it("collects the message's reference definitions, not ones inside code", () => {
    const message =
      "See [guide][docs].\n\n```md\n[code]: https://not.a/link\n```\n\n[docs]: https://example.org";
    expect(messageDefinitions(message)).toBe("[docs]: <https://example.org>\n\n");
    expect(messageDefinitions("No definitions here.")).toBe("");
    expect(rendersNothing("[docs]: https://example.org")).toBe(true);
    expect(rendersNothing("See [docs].")).toBe(false);
  });

  it("returns no blocks for empty or blank text", () => {
    expect(parts("")).toEqual([]);
    expect(parts(" \n\n \t")).toEqual([]);
  });

  // The top-level tables and fenced code blocks in T3's rendering of `markdown`, as HTML.
  const renderedSpecials = (markdown: string) => {
    const tree = wordsHast(markdown, {
      math: false,
      breaks: false,
      escapeHtml: false,
      insights: false,
      extensions: {},
    });
    return tree.children.flatMap((node) => {
      if (node.type !== "element") return [];
      const fenced =
        node.tagName === "pre" &&
        node.position !== undefined &&
        /^[ \t]*(?:```|~~~)/.test(markdown.slice(node.position.start.offset));
      if (node.tagName !== "table" && !fenced) return [];
      return [toHtml(node).replaceAll(/ data-sourcepos="[^"]*"/g, "")];
    });
  };

  it.each([
    `Here is the plan:\n\n${TABLE}\n\nStart early.`,
    NUMBERED_STEPS,
    "Run this:\n\n   ```sh\n   vp i\n   ```",
    "Totals:\n\n  | a | b |\n  | - | - |\n  | 1 | 2 |",
    "Run this:\r\n\r\n```sh\r\nvp i\r\n```\r\n\r\nDone.",
    "| Site | Status |\n| --- | --- |\n<https://example.org> | Ready\n<span>\nafter",
    "| a | b |\n| - | - |\n| 1 | 2 |\n    | 3 | 4 |\n- item\n\n| c |\n| - |\n<!-- note -->",
    "Text\n| a | b |\n| - | - |\n| 1 | 2 |",
    "- item\n| a | b |\n| - | - |",
    "> quote\n| a | b |\n| - | - |",
    "- item\n\n| a | b |\n| - | - |",
    "- a\n  - b\n\n    ```js\n    x\n    ```\n\n  ```js\n  y\n  ```",
    "- item\n\n  ```js\n  x\n```\nafter",
    "- item\ncontinued\n\n  ```js\n  x\n  ```",
    "1. ```sh\n   vp i\n   ```\n   Some text\nmore\n\n   ```js\n   y\n   ```",
    "Text\n2. not a list\n\n   ```sh\n   x\n   ```",
    "10. wide marker\n\n   ```sh\n   x\n   ```\n\n10. again\n\n    ```sh\n    y\n    ```",
    "-\ttab\n\n  ```sh\n  x\n  ```",
    "Para\n\n\t| a | b |\n\t| - | - |",
    "```md\n    ```\nstill code\n```\nafter",
    "``` js `x`\nnot a fence\n```",
    "<details>\n<summary>Logs</summary>\n\n```\nlog\n```\n\n| a |\n| - |\n\n</details>\n\n```\nout\n```",
    "<pre>\n```\nnot a fence\n```\n</pre>\n\n```\nfence\n```",
    "<!-- note\n```js\nx\n```\n-->\n\n| a |\n| - |",
    "<span>\n```js\nx\n```",
    "Text\n<span>\n```js\ny\n```",
    "  ```python\n  print('hi')\n  ```\n\n  After.",
  ])("splits out exactly the tables and fences the renderer shows at the top level: %j", (text) => {
    const blocks = splitBubbleBlocks(text);
    expect(blocks.flatMap((block) => renderedSpecials(block.markdown))).toEqual(
      renderedSpecials(text),
    );
    for (const block of blocks) {
      expect(renderedSpecials(block.markdown)).toHaveLength(block.kind === "text" ? 0 : 1);
    }
  });
});
