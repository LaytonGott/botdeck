import { describe, expect, it } from "vite-plus/test";

import { folderInDefaultBranch, parseGitHubSkillUrl } from "./githubSkillUrl";

const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("parseGitHubSkillUrl", () => {
  it.each([
    ["github.com/anthropics/skills", { owner: "anthropics", repo: "skills", refAndPath: null }],
    [
      "https://github.com/anthropics/skills.git",
      { owner: "anthropics", repo: "skills", refAndPath: null },
    ],
    [
      "https://github.com/anthropics/skills/tree/main/skills/pdf",
      { owner: "anthropics", repo: "skills", refAndPath: ["main", "skills", "pdf"], isFile: false },
    ],
    [
      "https://www.github.com/a/b/blob/main/x/SKILL.md",
      { owner: "a", repo: "b", refAndPath: ["main", "x", "SKILL.md"], isFile: true },
    ],
  ])("reads %s", (url, expected) => {
    expect(parseGitHubSkillUrl(url)).toMatchObject(expected);
  });

  it.each([
    [""],
    ["https://gitlab.com/a/b"],
    ["https://github.com/a"],
    ["https://github.com/a/b/issues/1"],
    ["https://user:pass@github.com/a/b"],
    ["https://github.com/a/b/tree/main/a%5Cb"],
    ["https://github.com/a/b/tree/main/x%3Ay"],
    ["ftp://github.com/a/b"],
  ])("refuses %s", (url) => {
    expect(parseGitHubSkillUrl(url)).toBeNull();
  });
});

describe("folderInDefaultBranch", () => {
  const link = (url: string) => parseGitHubSkillUrl(url)!;

  it("strips the default branch, even one with a slash", () => {
    expect(folderInDefaultBranch(link("github.com/a/b/tree/main/skills/pdf"), "main", SHA)).toBe(
      "skills/pdf",
    );
    expect(folderInDefaultBranch(link("github.com/a/b/tree/release/v2/x"), "release/v2", SHA)).toBe(
      "x",
    );
    expect(folderInDefaultBranch(link("github.com/a/b"), "main", SHA)).toBe("");
  });

  it("accepts the head commit and takes a file's folder", () => {
    expect(folderInDefaultBranch(link("github.com/a/b/blob/0123456/x/SKILL.md"), "main", SHA)).toBe(
      "x",
    );
  });

  it("refuses another branch or commit", () => {
    expect(folderInDefaultBranch(link("github.com/a/b/tree/dev/x"), "main", SHA)).toBeNull();
    expect(folderInDefaultBranch(link("github.com/a/b/tree/fffffff/x"), "main", SHA)).toBeNull();
  });
});
