import { describe, expect, it } from "vite-plus/test";

import {
  classifyBotEnvironment,
  classifyBotFile,
  dataTextError,
  editableText,
  type EnvironmentEntry,
  isSafeBotPath,
  MAX_DATA_CARDS,
  MAX_DEPTH,
  MAX_FILES,
  newSkillPath,
  readableData,
  sectionsByFolder,
  shouldWalkDirectory,
  textToSave,
  walkBotFolder,
} from "./botEnvironment";

/** A fake folder: every path in it, folders implied by their files. */
function lister(paths: readonly string[]) {
  const calls: string[] = [];
  const list = async (directoryPath: string): Promise<EnvironmentEntry[]> => {
    calls.push(directoryPath);
    const prefix = directoryPath === "" ? "" : `${directoryPath}/`;
    const children = new Map<string, EnvironmentEntry["kind"]>();
    for (const path of paths) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) children.set(path, "file");
      else children.set(prefix + rest.slice(0, slash), "directory");
    }
    return [...children].map(([path, kind]) => ({ path, kind }));
  };
  return { list, calls };
}

// The shape of an X writer bot's folder, as it is on disk.
const X_WRITER = [
  ".agents/skills/bot-protocol/SKILL.md",
  ".claude/skills/bot-protocol/SKILL.md",
  ".bot/bot.json",
  ".gitignore",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "MEMORY.md",
  "t3.json",
  ...["layton", "grant"].flatMap((account) =>
    [
      "account.json",
      "exemplars.json",
      "feedback.jsonl",
      "never_write.md",
      "recent_posts.jsonl",
      "distill/proposal-1.md",
    ].map((name) => `accounts/${account}/${name}`),
  ),
  "xw/xw.py",
  "xw/cleanroom.py",
  "xw/distill.py",
  "xw/config.json",
  "xw/__pycache__/xw.cpython-312.pyc",
  "runs/LAST",
  "runs/layton/2026-12-12_124346_x/sent_request.json",
  "inbox/brief.txt",
];

const PLAIN = [
  ".agents/skills/bot-protocol/SKILL.md",
  ".claude/skills/bot-protocol/SKILL.md",
  ".bot/bot.json",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "MEMORY.md",
  "t3.json",
];

describe("isSafeBotPath", () => {
  it("accepts plain relative paths", () => {
    expect(isSafeBotPath("accounts/layton/never_write.md")).toBe(true);
    expect(isSafeBotPath(".mcp.json")).toBe(true);
    expect(isSafeBotPath("notes..md")).toBe(true);
  });

  it("rejects anything that could leave the folder", () => {
    for (const path of [
      "",
      "../secrets.md",
      "a/../../b.md",
      "a/./b.md",
      "./a.md",
      "/etc/passwd",
      "C:/Windows/win.ini",
      "c:secrets",
      "a\\b.md",
      "\\\\server\\share",
      "a//b.md",
      "a/",
      "a\0b",
      "~",
      "~/notes.md",
      "~\\notes.md",
      "~user/notes.md",
    ]) {
      expect(isSafeBotPath(path), path).toBe(false);
    }
  });
});

describe("shouldWalkDirectory", () => {
  it("skips tooling, template copies, distill proposals and the run folders", () => {
    for (const path of [
      ".git",
      "node_modules",
      "xw/__pycache__",
      ".venv",
      ".bot",
      ".claude",
      ".agents",
      "runs",
      "inbox",
      "accounts/layton/distill",
      "a/node_modules",
    ]) {
      expect(shouldWalkDirectory(path), path).toBe(false);
    }
    expect(shouldWalkDirectory("")).toBe(true);
    expect(shouldWalkDirectory("accounts/layton")).toBe(true);
    // Only the top-level run folders move to Developer.
    expect(shouldWalkDirectory("data/runs")).toBe(true);
  });

  it("stops at the depth limit", () => {
    expect(shouldWalkDirectory("a/b/c")).toBe(true);
    expect(shouldWalkDirectory("a/b/c/d")).toBe(false);
    expect(MAX_DEPTH).toBe(4);
  });
});

describe("walkBotFolder", () => {
  it("reads only the folders worth reading", async () => {
    const { list, calls } = lister(X_WRITER);
    const walk = await walkBotFolder(list);
    expect(calls.toSorted()).toEqual(["", "accounts", "accounts/grant", "accounts/layton", "xw"]);
    expect(walk.topFolders.toSorted()).toEqual([
      ".agents",
      ".bot",
      ".claude",
      "accounts",
      "inbox",
      "runs",
      "xw",
    ]);
    expect(walk.files).not.toContain("accounts/layton/distill/proposal-1.md");
    expect(walk.truncated).toBe(false);
  });

  it("drops paths outside the folder it asked for", async () => {
    const walk = await walkBotFolder(async (directoryPath) =>
      directoryPath === ""
        ? [
            { path: "../outside.md", kind: "file" },
            { path: "C:/x.md", kind: "file" },
            { path: "a\\b.md", kind: "file" },
            { path: "rules/nested.md", kind: "file" },
            { path: "ok.md", kind: "file" },
          ]
        : [],
    );
    expect(walk.files).toEqual(["ok.md"]);
  });

  it("caps the number of files and says so", async () => {
    const many = Array.from({ length: MAX_FILES + 5 }, (_, index) => `data/${index}.md`);
    const walk = await walkBotFolder(lister(many).list);
    expect(walk.files).toHaveLength(MAX_FILES);
    expect(walk.truncated).toBe(true);
  });

  it("stops asking for folders once the file cap is hit", async () => {
    const many = Array.from({ length: MAX_FILES }, (_, index) => `${index}.md`);
    const { list, calls } = lister([...many, "rules/a.md", "data/b.md", "skills/c.md"]);
    const walk = await walkBotFolder(list);
    expect(calls).toEqual([""]);
    expect(walk.files).toHaveLength(MAX_FILES);
    expect(walk.truncated).toBe(true);
  });

  it("treats a failed folder as empty", async () => {
    const walk = await walkBotFolder(async (directoryPath) => {
      if (directoryPath === "") {
        return [
          { path: "broken", kind: "directory" },
          { path: "notes.md", kind: "file" },
        ];
      }
      throw new Error("denied");
    });
    expect(walk.files).toEqual(["notes.md"]);
  });
});

describe("classifyBotEnvironment", () => {
  it("sorts an X writer bot into rules and data, scripts and Developer", async () => {
    const env = classifyBotEnvironment(await walkBotFolder(lister(X_WRITER).list));
    expect(env.skills).toEqual([]);
    expect(env.rules).toEqual(
      ["grant", "layton"].flatMap((account) =>
        [
          "account.json",
          "exemplars.json",
          "feedback.jsonl",
          "never_write.md",
          "recent_posts.jsonl",
        ].map((name) => `accounts/${account}/${name}`),
      ),
    );
    expect(env.tools).toEqual(["xw/cleanroom.py", "xw/distill.py", "xw/xw.py"]);
    expect(env.developerFiles).toEqual(["AGENTS.md", "GEMINI.md", "xw/config.json"]);
    expect(env.developerFolders).toEqual(["inbox", "runs"]);
  });

  it("keeps prompt and proposal JSON out of the generic writer editor", () => {
    const files = ["accounts/layton/prompt.json", "accounts/layton/proposal.json"];
    const env = classifyBotEnvironment({
      files: [...files, "xw/xw.py"],
      topFolders: [],
      truncated: false,
    });
    expect(env.rules).toEqual([]);
    expect(env.developerFiles).toEqual(files);
  });

  it("shows nothing new for a plain bot", async () => {
    const env = classifyBotEnvironment(await walkBotFolder(lister(PLAIN).list));
    expect([...env.skills, ...env.rules, ...env.tools]).toEqual([]);
    expect(env.developerFiles).toEqual(["AGENTS.md", "GEMINI.md"]);
    expect(env.developerFolders).toEqual([]);
  });

  it("finds skills, modes, rules, data and loose files", () => {
    const home = (path: string) => classifyBotFile(path);
    expect(home("skills/research.md")).toBe("skills");
    expect(home("skills/deep/SKILL.md")).toBe("skills");
    expect(home("modes/quiet.md")).toBe("skills");
    expect(home("skills/helper.py")).toBe("tools");
    expect(home("rules/tone.txt")).toBe("rules");
    expect(home("data/feeds.csv")).toBe("rules");
    expect(home("data/logo.png")).toBe(null);
    expect(home("accounts/a/notes.txt")).toBe(null);
    expect(home("README.md")).toBe("rules");
    expect(home("sources.jsonl")).toBe("rules");
    expect(home("package.json")).toBe(null);
    expect(home("package-lock.json")).toBe(null);
    expect(home("MEMORY.md")).toBe(null);
    expect(home("CLAUDE.md")).toBe(null);
    expect(home("t3.json")).toBe(null);
    expect(home("tsconfig.json")).toBe("developer");
    expect(home("scripts/run.bat")).toBe("tools");
    expect(home("tool.mjs")).toBe("tools");
    expect(home(".mcp.json")).toBe("tools");
    expect(home(".env")).toBe(null);
    expect(home("other/notes.md")).toBe(null);
  });

  it("never puts agent instruction or memory files in an editable row", () => {
    for (const path of [
      "skills/AGENTS.md",
      "skills/deep/CLAUDE.md",
      "modes/GEMINI.md",
      "rules/MEMORY.md",
      "data/agents.md",
      "accounts/a/Memory.md",
    ]) {
      expect(classifyBotFile(path), path).toBe("developer");
    }
    expect(classifyBotFile("AGENTS.md")).toBe("developer");
    expect(classifyBotFile("CLAUDE.md")).toBe(null);
    expect(classifyBotFile("MEMORY.md")).toBe(null);
  });
});

describe("sectionsByFolder", () => {
  it("groups sorted paths by folder", () => {
    expect(sectionsByFolder(["a.md", "x/b.md", "x/c.md", "y/d.md"])).toEqual([
      { folder: "", files: ["a.md"] },
      { folder: "x", files: ["x/b.md", "x/c.md"] },
      { folder: "y", files: ["y/d.md"] },
    ]);
  });
});

describe("newSkillPath", () => {
  it("turns a name into a file under skills/", () => {
    expect(newSkillPath("Find Sources")).toBe("skills/find-sources.md");
    expect(newSkillPath("  Café: notes!  ")).toBe("skills/cafe-notes.md");
    expect(newSkillPath("../../etc")).toBe("skills/etc.md");
    expect(newSkillPath("!!!")).toBe(null);
    expect(newSkillPath("a".repeat(80))).toBe(`skills/${"a".repeat(60)}.md`);
  });
});

describe("dataTextError", () => {
  it("accepts valid data and plain text", () => {
    expect(dataTextError("a.json", '{"a": 1}')).toBe(null);
    expect(dataTextError("a.jsonl", '{"a": 1}\n\n{"b": 2}\n')).toBe(null);
    expect(dataTextError("a.md", "{ not json")).toBe(null);
  });

  it("refuses an empty JSON file but not empty JSON Lines", () => {
    expect(dataTextError("a.json", "")).toEqual({ line: null });
    expect(dataTextError("a.json", "  \n")).toEqual({ line: null });
    expect(dataTextError("a.jsonl", "")).toBe(null);
    expect(dataTextError("a.jsonl", "\n\n")).toBe(null);
  });

  it("points at the first bad line", () => {
    expect(dataTextError("a.json", "{")).toEqual({ line: null });
    expect(dataTextError("a.jsonl", '{"a": 1}\nnope\n')).toEqual({ line: 2 });
  });
});

describe("line endings", () => {
  it("edits as LF and writes the file's CRLF back", () => {
    const original = "# Never\r\n\r\n- metaphors\r\n";
    expect(editableText(original)).toBe("# Never\n\n- metaphors\n");
    expect(textToSave("# Never\n\n- metaphors\n- slogans\n", original)).toBe(
      "# Never\r\n\r\n- metaphors\r\n- slogans\r\n",
    );
    expect(textToSave("a\nb\n", "x\ny\n")).toBe("a\nb\n");
  });

  it("keeps a trailing newline the file had, and leaves none it lacked", () => {
    expect(textToSave("a\nb", "x\n")).toBe("a\nb\n");
    expect(textToSave("a\nb\n", "x")).toBe("a\nb");
    expect(textToSave("a\r\nb", "x\r\ny\r\n")).toBe("a\r\nb\r\n");
    expect(textToSave("new\n", "")).toBe("new\n");
  });
});

describe("readableData", () => {
  it("makes one card per JSON Lines record and keeps bad lines as text", () => {
    const doc = readableData(
      "feedback.jsonl",
      '{"text": "first\\nline", "added": "2026-12-12"}\nnot json\n\n{"text": "second"}\n',
    )!;
    expect(doc.badLines).toBe(1);
    expect(doc.sections).toHaveLength(1);
    expect(doc.sections[0]!.total).toBe(3);
    expect(doc.sections[0]!.cards[0]!.fields).toEqual([
      { key: "text", value: "first\nline", code: false },
      { key: "added", value: "2026-12-12", code: false },
    ]);
    expect(doc.sections[0]!.cards[1]!.fields).toEqual([
      { key: null, value: "not json", code: false },
    ]);
  });

  it("splits a JSON object into plain values, maps and lists", () => {
    const doc = readableData(
      "exemplars.json",
      JSON.stringify({
        seeded: "2026-12-12",
        tags: ["a", "b"],
        shapes: { short_reaction: "At most 4 lines" },
        posts: [
          { id: "1", post: "hello" },
          { id: "2", post: "again" },
        ],
      }),
    )!;
    expect(doc.sections.map((section) => [section.title, section.total])).toEqual([
      [null, 1],
      ["shapes", 1],
      ["posts", 2],
    ]);
    expect(doc.sections[0]!.cards[0]!.fields).toEqual([
      { key: "seeded", value: "2026-12-12", code: false },
      { key: "tags", value: "a, b", code: false },
    ]);
    expect(doc.sections[2]!.cards[1]!.fields[1]).toEqual({
      key: "post",
      value: "again",
      code: false,
    });
  });

  it("gives each entry of an object of objects its own titled card", () => {
    const doc = readableData(
      ".mcp.json",
      JSON.stringify({ mcpServers: { files: { command: "npx", args: ["-y", "fs"] } } }),
    )!;
    expect(doc.sections).toEqual([
      {
        title: "mcpServers",
        total: 1,
        cards: [
          {
            title: "files",
            fields: [
              { key: "command", value: "npx", code: false },
              { key: "args", value: "-y, fs", code: false },
            ],
          },
        ],
      },
    ]);
  });

  it("caps long lists and refuses text that is not data", () => {
    const many = Array.from({ length: MAX_DATA_CARDS + 3 }, (_, index) => ({ index }));
    const doc = readableData("list.json", JSON.stringify(many))!;
    expect(doc.sections[0]!.total).toBe(MAX_DATA_CARDS + 3);
    expect(doc.sections[0]!.cards).toHaveLength(MAX_DATA_CARDS);
    expect(readableData("bad.json", "{")).toBe(null);
    expect(readableData("notes.md", "# hi")).toBe(null);
    expect(readableData("nested.json", '{"a": {"b": [1, {"c": 2}]}}')!.sections).toEqual([
      {
        title: "a",
        total: 1,
        cards: [
          {
            title: null,
            fields: [{ key: "b", value: '[\n  1,\n  {\n    "c": 2\n  }\n]', code: true }],
          },
        ],
      },
    ]);
  });
});
