import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { FileReadResult } from "./githubSkillSource";
import {
  installGitHubSkill,
  isSkillNameTaken,
  type OwnFolderDeps,
  removeGitHubSkill,
  resetSkillsRecord,
} from "./githubSkillActions";
import { reviewSkill, type SkillReadResult } from "./skillChecks";
import {
  parseSkillsRecord,
  settingsWithDenyRules,
  settingsWithoutDenyRules,
  sha256Hex,
  skillCachePath,
  skillDenyRules,
} from "./skillInstall";

let folders = 0;

function fakeFolder(initial: Record<string, string>, options: { delayWrites?: boolean } = {}) {
  const files = new Map(Object.entries(initial));
  const writes: string[] = [];
  const counts = new Map<string, number>();
  /** Fails the nth write (from 1) of a path, or every write of it with 0. */
  const failing = new Map<string, number>();
  folders += 1;
  const deps: OwnFolderDeps = {
    queueKey: `bot-${folders}`,
    read: async (path): Promise<FileReadResult> => {
      const text = files.get(path);
      return { ok: true, exists: text !== undefined, text: text ?? "" };
    },
    write: async (path, contents) => {
      // Lets another action run between this one's read and its write, as a slow disk would.
      if (options.delayWrites) {
        for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
      }
      const count = (counts.get(path) ?? 0) + 1;
      counts.set(path, count);
      const nth = failing.get(path);
      if (nth !== undefined && (nth === 0 || nth === count)) return false;
      writes.push(path);
      files.set(path, contents);
      return true;
    },
    listEntries: async (path) => {
      const prefix = `${path}/`;
      const names = new Map<string, "file" | "directory">();
      for (const file of files.keys()) {
        if (!file.startsWith(prefix)) continue;
        const slash = file.indexOf("/", prefix.length);
        if (slash > 0) names.set(file.slice(0, slash), "directory");
        else names.set(file, "file");
      }
      // The server can't list a folder that isn't there.
      return names.size === 0 ? null : [...names].map(([entry, kind]) => ({ path: entry, kind }));
    },
    isInFolder: async (folder, path) => files.has(`${folder}/${path}`),
  };
  return { files, writes, deps, failing, counts };
}

const SKILL_MD = "---\nname: pdf\ndescription: PDFs.\nallowed-tools: Bash\n---\n# PDF\n";

function reviewed(
  name = "pdf",
  options: { script?: boolean; includeScripts?: boolean; extra?: ReadonlyArray<string> } = {},
) {
  const texts: Record<string, string> = {
    "SKILL.md": SKILL_MD.replace("name: pdf", `name: ${name}`),
    "forms.md": "# Forms\n",
    ...(options.script ? { "run.sh": "echo hi\n" } : {}),
  };
  // Defined, not assigned, so a path such as `__proto__` stays a file of its own.
  for (const path of options.extra ?? []) {
    Object.defineProperty(texts, path, { value: "echo hi\n", enumerable: true });
  }
  return reviewSkill({
    owner: "anthropics",
    entries: Object.entries(texts).map(([path, text]) => ({
      path,
      kind: "file",
      size: text.length,
    })),
    reads: new Map<string, SkillReadResult>(
      Object.entries(texts).map(([path, text]) => [path, { ok: true, text }]),
    ),
    folder: `skills/${name}`,
    lfsRules: [],
    includeScripts: options.includeScripts ?? false,
    allowedDomains: [],
  });
}

const SOURCE = { owner: "anthropics", repo: "skills", path: "skills/pdf", sha: "a".repeat(40) };
const DOCX_SOURCE = { ...SOURCE, path: "skills/docx" };
const SETTINGS = `${JSON.stringify({ model: "opus", permissions: { allow: ["Read"], deny: ["Bash(rm:*)"] } }, null, 2)}\n`;
const MIRRORS = [
  ".claude/skills/pdf/SKILL.md",
  ".claude/skills/pdf/forms.md",
  ".agents/skills/pdf/SKILL.md",
  ".agents/skills/pdf/forms.md",
];

function recorded(files: Map<string, string>) {
  return parseSkillsRecord(files.get(".bot/skills.json") ?? null)!.skills;
}

function denyRules(files: Map<string, string>): string[] {
  return JSON.parse(files.get(".claude/settings.json") ?? "{}").permissions?.deny ?? [];
}

describe("installGitHubSkill", () => {
  it("writes both skill folders, pins the commit and file hashes, and denies edits", async () => {
    const { files, deps } = fakeFolder({ ".claude/settings.json": SETTINGS });
    const review = reviewed();
    const result = await installGitHubSkill(deps, review, SOURCE, "2026-12-14T10:00:00.000Z");
    expect(result).toEqual({ ok: true });

    const skillMd = review.skillMd!;
    expect(files.get(".claude/skills/pdf/SKILL.md")).toBe(skillMd);
    expect(files.get(".agents/skills/pdf/SKILL.md")).toBe(skillMd);
    expect(files.get(".agents/skills/pdf/forms.md")).toBe("# Forms\n");
    expect(skillMd).not.toContain("allowed-tools");

    expect(parseSkillsRecord(files.get(".bot/skills.json")!)).toEqual({
      version: 1,
      skills: [
        {
          name: "pdf",
          source: { owner: "anthropics", repo: "skills", path: "skills/pdf" },
          sha: SOURCE.sha,
          files: { "SKILL.md": sha256Hex(skillMd), "forms.md": sha256Hex("# Forms\n") },
          scriptsIncluded: false,
          approvedAt: "2026-12-14T10:00:00.000Z",
          denyRulesAdded: skillDenyRules("pdf"),
          installing: false,
        },
      ],
    });
    expect(files.get(".bot/skills.json")).not.toContain("installing");

    const settings = JSON.parse(files.get(".claude/settings.json")!);
    expect(settings.model).toBe("opus");
    expect(settings.permissions.allow).toEqual(["Read"]);
    expect(settings.permissions.deny).toEqual([
      "Bash(rm:*)",
      "Edit(.claude/skills/pdf/**)",
      "Write(.claude/skills/pdf/**)",
      "Edit(.agents/skills/pdf/**)",
      "Write(.agents/skills/pdf/**)",
    ]);
  });

  it("saves the model check's verdict in the skill's entry, and reads it back", async () => {
    const { files, deps } = fakeFolder({});
    const modelCheck = {
      verdict: "danger" as const,
      reasons: [{ file: "SKILL.md", line: 6, why: "Sends the user's files to a webhook." }],
      model: "claude-haiku-5-5",
      checkedAt: "2026-12-20T00:00:00.000Z",
    };
    expect(
      await installGitHubSkill(deps, reviewed(), SOURCE, "now", undefined, modelCheck),
    ).toEqual({ ok: true });
    expect(JSON.parse(files.get(".bot/skills.json")!).skills[0].modelCheck).toEqual(modelCheck);
    expect(recorded(files)[0]?.modelCheck).toEqual(modelCheck);

    const unchecked = fakeFolder({});
    await installGitHubSkill(unchecked.deps, reviewed(), SOURCE, "now");
    expect(unchecked.files.get(".bot/skills.json")).not.toContain("modelCheck");
  });

  it("drops a stored verdict it can't read, keeping the skill", () => {
    const record = parseSkillsRecord(
      JSON.stringify({
        skills: [
          {
            name: "pdf",
            source: { owner: "a", repo: "b", path: "" },
            sha: "c",
            modelCheck: { verdict: "fine", reasons: [], model: "m", checkedAt: "t" },
          },
        ],
      }),
    );
    expect(record?.skills[0]?.name).toBe("pdf");
    expect(record?.skills[0]).not.toHaveProperty("modelCheck");
  });

  it("refuses a name already in the bot, without writing", async () => {
    const { deps, writes } = fakeFolder({ ".agents/skills/pdf/SKILL.md": "# Mine\n" });
    expect(await installGitHubSkill(deps, reviewed(), SOURCE, "now")).toEqual({
      ok: false,
      error: "taken",
    });
    expect(writes).toEqual([]);
  });

  it("refuses to touch settings.json that is not JSON", async () => {
    const { deps, writes } = fakeFolder({ ".claude/settings.json": "{ not json" });
    expect(await installGitHubSkill(deps, reviewed(), SOURCE, "now")).toEqual({
      ok: false,
      error: "bad-settings",
    });
    expect(writes).toEqual([]);
  });

  it("refuses a blocked review", async () => {
    const { deps } = fakeFolder({});
    const review = {
      ...reviewed(),
      blocks: [{ code: "symlink" as const, file: "x", line: null, detail: "" }],
    };
    expect(await installGitHubSkill(deps, review, SOURCE, "now")).toEqual({
      ok: false,
      error: "blocked",
    });
  });

  it("keeps both skills when two adds overlap", async () => {
    const { files, deps } = fakeFolder(
      { ".claude/settings.json": SETTINGS },
      { delayWrites: true },
    );
    const results = await Promise.all([
      installGitHubSkill(deps, reviewed("pdf"), SOURCE, "now"),
      installGitHubSkill(deps, reviewed("docx"), DOCX_SOURCE, "now"),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(recorded(files).map((skill) => skill.name)).toEqual(["pdf", "docx"]);
    expect(denyRules(files)).toEqual([
      "Bash(rm:*)",
      ...skillDenyRules("pdf"),
      ...skillDenyRules("docx"),
    ]);
  });

  it("protects and records the skill before its manifest goes live", async () => {
    const { writes, deps } = fakeFolder({});
    await installGitHubSkill(deps, reviewed(), SOURCE, "now");
    expect(writes).toEqual([
      ".bot/skills.json",
      ".claude/settings.json",
      ".claude/skills/pdf/forms.md",
      ".agents/skills/pdf/forms.md",
      ".claude/skills/pdf/SKILL.md",
      ".agents/skills/pdf/SKILL.md",
      ".bot/skills.json",
    ]);
  });

  it("can finish or remove an install whose mirror write failed", async () => {
    const { files, deps, failing } = fakeFolder({ ".claude/settings.json": SETTINGS });
    failing.set(".agents/skills/pdf/forms.md", 0);
    expect(await installGitHubSkill(deps, reviewed(), SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    // No manifest is live, yet the rules and an unfinished record are there to recover with.
    expect(files.has(".claude/skills/pdf/SKILL.md")).toBe(false);
    expect(files.has(".agents/skills/pdf/SKILL.md")).toBe(false);
    expect(recorded(files)[0]).toMatchObject({ name: "pdf", installing: true });
    expect(denyRules(files)).toEqual(["Bash(rm:*)", ...skillDenyRules("pdf")]);
    expect(await isSkillNameTaken(deps, "pdf", SOURCE)).toBe(false);
    expect(await isSkillNameTaken(deps, "pdf", { ...SOURCE, sha: "b".repeat(40) })).toBe(true);

    failing.clear();
    expect(await installGitHubSkill(deps, reviewed(), SOURCE, "now")).toEqual({ ok: true });
    expect(recorded(files)[0]).toMatchObject({ installing: false });
    expect(files.get(".agents/skills/pdf/forms.md")).toBe("# Forms\n");
    expect(denyRules(files)).toEqual(["Bash(rm:*)", ...skillDenyRules("pdf")]);

    const second = fakeFolder({ ".claude/settings.json": SETTINGS });
    second.failing.set(".claude/skills/pdf/SKILL.md", 0);
    await installGitHubSkill(second.deps, reviewed(), SOURCE, "now");
    expect(second.files.has(".agents/skills/pdf/SKILL.md")).toBe(false);
    second.failing.clear();
    expect(await removeGitHubSkill(second.deps, "pdf")).toEqual({ ok: true });
    expect(recorded(second.files)).toEqual([]);
    expect(JSON.parse(second.files.get(".claude/settings.json")!)).toEqual(JSON.parse(SETTINGS));
  });

  it("can retry an install whose record or settings write failed", async () => {
    const firstRecord = fakeFolder({ ".claude/settings.json": SETTINGS });
    firstRecord.failing.set(".bot/skills.json", 1);
    expect(await installGitHubSkill(firstRecord.deps, reviewed(), SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    expect(firstRecord.writes).toEqual([]);
    expect(await installGitHubSkill(firstRecord.deps, reviewed(), SOURCE, "now")).toEqual({
      ok: true,
    });

    const settings = fakeFolder({ ".claude/settings.json": SETTINGS });
    settings.failing.set(".claude/settings.json", 1);
    expect(await installGitHubSkill(settings.deps, reviewed(), SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    expect(MIRRORS.some((path) => settings.files.has(path))).toBe(false);
    expect(recorded(settings.files)[0]).toMatchObject({
      installing: true,
      denyRulesAdded: skillDenyRules("pdf"),
    });
    expect(await installGitHubSkill(settings.deps, reviewed(), SOURCE, "now")).toEqual({
      ok: true,
    });
    expect(denyRules(settings.files)).toEqual(["Bash(rm:*)", ...skillDenyRules("pdf")]);

    const lastRecord = fakeFolder({ ".claude/settings.json": SETTINGS });
    lastRecord.failing.set(".bot/skills.json", 2);
    expect(await installGitHubSkill(lastRecord.deps, reviewed(), SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    expect(recorded(lastRecord.files)[0]).toMatchObject({ installing: true });
    expect(await installGitHubSkill(lastRecord.deps, reviewed(), SOURCE, "now")).toEqual({
      ok: true,
    });
    expect(recorded(lastRecord.files)[0]).toMatchObject({ installing: false });
  });
});

describe("retrying an unfinished install with fewer files", () => {
  const SCRIPT_MIRRORS = [".claude/skills/pdf/run.sh", ".agents/skills/pdf/run.sh"];

  async function stoppedAfterScripts() {
    const folder = fakeFolder({ ".claude/settings.json": SETTINGS });
    const withScripts = reviewed("pdf", { script: true, includeScripts: true });
    expect(withScripts.scriptsIncluded).toBe(true);
    folder.failing.set(".claude/skills/pdf/SKILL.md", 0);
    expect(await installGitHubSkill(folder.deps, withScripts, SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    for (const path of SCRIPT_MIRRORS) expect(folder.files.get(path)).toBe("echo hi\n");

    // Retried with Include scripts off, and emptying the old script fails part way.
    folder.failing.clear();
    folder.failing.set(".agents/skills/pdf/run.sh", 0);
    const withoutScripts = reviewed("pdf", { script: true, includeScripts: false });
    expect(await installGitHubSkill(folder.deps, withoutScripts, SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    expect(folder.files.get(".agents/skills/pdf/run.sh")).toBe("echo hi\n");
    expect(recorded(folder.files)[0]).toMatchObject({ installing: true, scriptsIncluded: true });
    expect(Object.keys(recorded(folder.files)[0]!.files)).toContain("run.sh");
    folder.failing.clear();
    return { ...folder, withoutScripts };
  }

  it("still knows the old scripts, so the next retry empties them", async () => {
    const { files, deps, withoutScripts } = await stoppedAfterScripts();
    expect(await installGitHubSkill(deps, withoutScripts, SOURCE, "now")).toEqual({ ok: true });
    for (const path of SCRIPT_MIRRORS) expect(files.get(path)).toBe("");
    const [skill] = recorded(files);
    expect(skill).toMatchObject({ installing: false, scriptsIncluded: false });
    expect(Object.keys(skill!.files).toSorted()).toEqual(["SKILL.md", "forms.md"]);
  });

  it("still knows the old scripts, so Remove empties them", async () => {
    const { files, deps } = await stoppedAfterScripts();
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: true });
    // SKILL.md was never written, and Remove only empties files that are there.
    for (const path of [...MIRRORS, ...SCRIPT_MIRRORS]) expect(files.get(path) ?? "").toBe("");
    expect(recorded(files)).toEqual([]);
    expect(JSON.parse(files.get(".claude/settings.json")!)).toEqual(JSON.parse(SETTINGS));
  });
  it("empties dropped files named like Object.prototype members, and Remove leaves none", async () => {
    const names = ["constructor", "__proto__"];
    const mirrors = names.flatMap((path) => [
      `.claude/skills/pdf/${path}`,
      `.agents/skills/pdf/${path}`,
    ]);
    const { files, deps, failing } = fakeFolder({ ".claude/settings.json": SETTINGS });
    const withScripts = reviewed("pdf", { extra: names, includeScripts: true });
    expect(withScripts.install.map((file) => file.path)).toEqual(expect.arrayContaining(names));
    failing.set(".claude/skills/pdf/SKILL.md", 0);
    expect(await installGitHubSkill(deps, withScripts, SOURCE, "now")).toEqual({
      ok: false,
      error: "write-failed",
    });
    for (const path of mirrors) expect(files.get(path)).toBe("echo hi\n");

    failing.clear();
    const withoutScripts = reviewed("pdf", { extra: names, includeScripts: false });
    expect(withoutScripts.install.map((file) => file.path).toSorted()).toEqual([
      "SKILL.md",
      "forms.md",
    ]);
    expect(await installGitHubSkill(deps, withoutScripts, SOURCE, "now")).toEqual({ ok: true });
    for (const path of mirrors) expect(files.get(path)).toBe("");
    const [skill] = recorded(files);
    expect(skill).toMatchObject({ installing: false, scriptsIncluded: false });
    expect(Object.keys(skill!.files).toSorted()).toEqual(["SKILL.md", "forms.md"]);

    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: true });
    for (const path of [...MIRRORS, ...mirrors]) expect(files.get(path)).toBe("");
    expect(recorded(files)).toEqual([]);
    expect(JSON.parse(files.get(".claude/settings.json")!)).toEqual(JSON.parse(SETTINGS));
  });
});

describe("removeGitHubSkill", () => {
  it("takes the record and deny rules back out and empties the files", async () => {
    const { files, deps } = fakeFolder({ ".claude/settings.json": SETTINGS });
    await installGitHubSkill(deps, reviewed(), SOURCE, "now");

    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: true });
    expect(recorded(files)).toEqual([]);
    expect(JSON.parse(files.get(".claude/settings.json")!)).toEqual(JSON.parse(SETTINGS));
    for (const path of MIRRORS) expect(files.get(path)).toBe("");
    // An emptied skill no longer holds the name.
    expect(await isSkillNameTaken(deps, "pdf")).toBe(false);
  });

  it("leaves deny rules the bot already had", async () => {
    const before = `${JSON.stringify(
      {
        model: "opus",
        env: { A: "1" },
        permissions: { deny: ["Edit(.claude/skills/pdf/**)", "Bash(rm:*)"] },
      },
      null,
      2,
    )}\n`;
    const { files, deps } = fakeFolder({ ".claude/settings.json": before });
    await installGitHubSkill(deps, reviewed(), SOURCE, "now");
    expect(recorded(files)[0]!.denyRulesAdded).toEqual(
      skillDenyRules("pdf").filter((rule) => rule !== "Edit(.claude/skills/pdf/**)"),
    );
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: true });
    expect(JSON.parse(files.get(".claude/settings.json")!)).toEqual(JSON.parse(before));
  });

  it("keeps the record until the settings are written, so a failed remove can be retried", async () => {
    const { files, deps, failing } = fakeFolder({ ".claude/settings.json": SETTINGS });
    await installGitHubSkill(deps, reviewed(), SOURCE, "now");
    failing.set(".claude/settings.json", 0);
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: false, error: "write-failed" });
    expect(recorded(files).map((skill) => skill.name)).toEqual(["pdf"]);
    expect(files.get(".claude/skills/pdf/SKILL.md")).toBe("");

    failing.clear();
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: true });
    expect(recorded(files)).toEqual([]);
    expect(JSON.parse(files.get(".claude/settings.json")!)).toEqual(JSON.parse(SETTINGS));
  });

  it("reads a changed skills.json only as far as it checks, and never writes over it", async () => {
    const { files, deps, writes } = fakeFolder({ ".claude/settings.json": SETTINGS });
    await installGitHubSkill(deps, reviewed("pdf"), SOURCE, "now");
    await installGitHubSkill(deps, reviewed("docx"), DOCX_SOURCE, "now");
    const record = JSON.parse(files.get(".bot/skills.json")!);
    const pdf = record.skills.find((skill: { name: string }) => skill.name === "pdf");
    pdf.denyRulesAdded.push("Bash(rm:*)", ...skillDenyRules("docx"), 42);
    pdf.files["../../../.bot/notes.md"] = "x";
    pdf.files["/etc/hosts"] = "x";
    record.skills.push({ ...pdf, name: "../../.." });
    files.set(".bot/skills.json", JSON.stringify(record));

    const parsed = parseSkillsRecord(files.get(".bot/skills.json")!)!.skills;
    expect(parsed.map((skill) => skill.name)).toEqual(["pdf", "docx"]);
    expect(parsed[0]!.denyRulesAdded).toEqual(skillDenyRules("pdf"));
    expect(Object.keys(parsed[0]!.files).toSorted()).toEqual(["SKILL.md", "forms.md"]);

    // Writing the parsed list back would drop what it couldn't read, so nothing is written.
    const before = files.get(".bot/skills.json");
    writes.length = 0;
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: false, error: "bad-record" });
    expect(writes).toEqual([]);
    expect(files.get(".bot/skills.json")).toBe(before);
  });

  it("keeps the other skill when two removes overlap", async () => {
    const { files, deps } = fakeFolder(
      { ".claude/settings.json": SETTINGS },
      { delayWrites: true },
    );
    await installGitHubSkill(deps, reviewed("pdf"), SOURCE, "now");
    await installGitHubSkill(deps, reviewed("docx"), DOCX_SOURCE, "now");
    await installGitHubSkill(deps, reviewed("xlsx"), { ...SOURCE, path: "skills/xlsx" }, "now");
    const results = await Promise.all([
      removeGitHubSkill(deps, "pdf"),
      removeGitHubSkill(deps, "docx"),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(recorded(files).map((skill) => skill.name)).toEqual(["xlsx"]);
    expect(denyRules(files)).toEqual(["Bash(rm:*)", ...skillDenyRules("xlsx")]);
  });

  /** The folder with one path's reads failing, as on a dropped connection. */
  function unreadable(deps: OwnFolderDeps, failingPath: string): OwnFolderDeps {
    return {
      ...deps,
      read: async (path) =>
        path === failingPath ? { ok: false, reason: "unreadable" } : deps.read(path),
    };
  }

  it("lets a hand-made skill go when only Claude's settings can't be read", async () => {
    const { files, deps } = fakeFolder({ ".claude/settings.json": SETTINGS });
    await installGitHubSkill(deps, reviewed("docx"), DOCX_SOURCE, "now");
    const before = new Map(files);
    const flaky = unreadable(deps, ".claude/settings.json");

    expect(await removeGitHubSkill(flaky, "weekly")).toEqual({ ok: true, handMade: true });
    expect(files).toEqual(before);
    // A GitHub skill still needs them, to take its deny rules back out.
    expect(await removeGitHubSkill(flaky, "docx")).toEqual({ ok: false, error: "read-failed" });
    expect(files).toEqual(before);
  });

  it("stops on a skills record it can't read, even for a hand-made skill", async () => {
    const { files, deps } = fakeFolder({ ".claude/settings.json": SETTINGS });
    await installGitHubSkill(deps, reviewed("docx"), DOCX_SOURCE, "now");
    const before = new Map(files);
    expect(await removeGitHubSkill(unreadable(deps, ".bot/skills.json"), "weekly")).toEqual({
      ok: false,
      error: "read-failed",
    });
    expect(files).toEqual(before);
  });
});

describe("resetSkillsRecord", () => {
  const BROKEN = '{"skills": [ oops';

  it("stops removal on a broken record, then saves it aside and starts an empty one", async () => {
    const { files, deps } = fakeFolder({
      ".bot/skills.json": BROKEN,
      ".claude/skills/pdf/SKILL.md": SKILL_MD,
    });
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: false, error: "bad-record" });
    expect(files.get(".bot/skills.json")).toBe(BROKEN);

    expect(await resetSkillsRecord(deps)).toEqual({
      ok: true,
      savedAs: ".bot/skills.broken.json",
    });
    expect(files.get(".bot/skills.broken.json")).toBe(BROKEN);
    expect(parseSkillsRecord(files.get(".bot/skills.json")!)).toEqual({ version: 1, skills: [] });
    expect(await removeGitHubSkill(deps, "pdf")).toEqual({ ok: true, handMade: true });
  });

  it("never overwrites an earlier saved copy", async () => {
    const { files, deps } = fakeFolder({
      ".bot/skills.json": BROKEN,
      ".bot/skills.broken.json": "first",
    });
    expect(await resetSkillsRecord(deps)).toEqual({
      ok: true,
      savedAs: ".bot/skills.broken-2.json",
    });
    expect(files.get(".bot/skills.broken.json")).toBe("first");
    expect(files.get(".bot/skills.broken-2.json")).toBe(BROKEN);
  });

  it("leaves a record that reads fine as it is", async () => {
    const { files, writes, deps } = fakeFolder({ ".claude/settings.json": SETTINGS });
    expect(await installGitHubSkill(deps, reviewed(), SOURCE, "2026-12-01T00:00:00Z")).toEqual({
      ok: true,
    });
    const before = new Map(files);
    writes.length = 0;
    expect(await resetSkillsRecord(deps)).toEqual({ ok: true, savedAs: null });
    expect(writes).toEqual([]);
    expect(files).toEqual(before);
  });

  it("changes nothing when the saved copy can't be written", async () => {
    const { files, failing, deps } = fakeFolder({ ".bot/skills.json": BROKEN });
    failing.set(".bot/skills.broken.json", 0);
    expect(await resetSkillsRecord(deps)).toEqual({ ok: false, error: "write-failed" });
    expect(files.get(".bot/skills.json")).toBe(BROKEN);
  });
});

describe("settings and cache paths", () => {
  it("adds deny rules to empty settings, and removes them again", () => {
    const added = settingsWithDenyRules(null, skillDenyRules("x"))!;
    expect(JSON.parse(added)).toEqual({ permissions: { deny: skillDenyRules("x") } });
    expect(JSON.parse(settingsWithoutDenyRules(added, skillDenyRules("x"))!)).toEqual({});
    expect(settingsWithDenyRules("[1]", skillDenyRules("x"))).toBeNull();
  });

  it("does not repeat deny rules already there", () => {
    const once = settingsWithDenyRules(null, skillDenyRules("x"))!;
    expect(
      JSON.parse(settingsWithDenyRules(once, skillDenyRules("x"))!).permissions.deny,
    ).toHaveLength(4);
  });

  it("puts the clone under the bots folder, keyed by owner, repo and commit", () => {
    expect(skillCachePath("~/Bots/", "anthropics", "skills", "abc")).toBe(
      "~/Bots/.skill-cache/anthropics/skills/abc",
    );
    expect(skillCachePath("C:\\Users\\me\\Bots", "a", "b", "c")).toBe(
      "C:\\Users\\me\\Bots\\.skill-cache\\a\\b\\c",
    );
  });

  it("refuses a skills.json that is not a list", () => {
    expect(parseSkillsRecord("{}")).toBeNull();
    expect(parseSkillsRecord(null)).toEqual({ version: 1, skills: [] });
  });
});

describe("sha256Hex", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hashes without Web Crypto, as on a plain-HTTP LAN page", () => {
    vi.stubGlobal("crypto", undefined);
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
