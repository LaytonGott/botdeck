import { VcsProcessSpawnError, type BotTemplateShareInput } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as BotTemplateSharing from "./BotTemplateSharing.ts";

type Call = { args: ReadonlyArray<string>; stdin?: string };
type Reply = { exitCode?: number; stdout?: string; stderr?: string } | "spawn-error";

/** A fake `gh` that records each call and answers from the first matching rule. */
function fakeGh(rules: ReadonlyArray<[RegExp, Reply]>) {
  const calls: Call[] = [];
  const layer = Layer.mock(VcsProcess.VcsProcess)({
    run: (input) => {
      calls.push({
        args: input.args,
        ...(input.stdin === undefined ? {} : { stdin: input.stdin }),
      });
      const line = input.args.join(" ");
      const reply = rules.find(([pattern]) => pattern.test(line))?.[1] ?? {};
      if (reply === "spawn-error")
        return Effect.fail(
          new VcsProcessSpawnError({
            operation: input.operation,
            command: input.command,
            cwd: input.cwd,
            cause: "ENOENT",
          }),
        );
      return Effect.succeed({
        exitCode: (reply.exitCode ?? 0) as never,
        stdout: reply.stdout ?? "",
        stderr: reply.stderr ?? "",
        stdoutTruncated: false,
        stderrTruncated: false,
      });
    },
  });
  return { calls, layer };
}

const share = (input: BotTemplateShareInput) =>
  BotTemplateSharing.make.pipe(Effect.flatMap((service) => service.share(input)));

const gistId = "aa11bb22cc33dd44ee55";
const templateId = "01234567-1234-4123-8123-123456789abc";
/** `gh api gists/<id>` for a gist owned by `owner` holding a template with `id`. */
const gistDetail = (owner: string, id: string, extra: Record<string, object> = {}) =>
  JSON.stringify({
    owner: { login: owner },
    files: {
      "template.json": { content: JSON.stringify({ schema: 1, id }) },
      "AGENTS.md": { content: "Help." },
      ...extra,
    },
  });
const ownGist: [RegExp, { stdout: string }] = [
  new RegExp(`^api gists/${gistId}$`),
  { stdout: gistDetail("sam", templateId) },
];
const files = {
  "template.json": '{"name":"Scout"}',
  "AGENTS.md": "Help with research.",
  ".agents~skills~research~SKILL.md": "Find sources.",
  "memory~general.md": "",
};

describe("BotTemplateSharing", () => {
  it.effect("publishes a link-only template as a secret gist", () => {
    const gh = fakeGh([
      [/^api user/, { stdout: "sam\n" }],
      [/^api gists --method POST/, { stdout: JSON.stringify({ id: gistId }) }],
    ]);
    return Effect.gen(function* () {
      const result = yield* share({
        action: "publish",
        audience: "link",
        name: "Scout",
        description: "Finds sources",
        category: "general",
        files,
      });
      expect(result).toEqual({ login: "sam", gistId });
      expect(gh.calls.map((call) => call.args)).toEqual([
        ["api", "user", "--jq", ".login"],
        ["api", "gists", "--method", "POST", "--input", "-"],
      ]);
      expect(JSON.parse(gh.calls[1]!.stdin!)).toEqual({
        description: "BotDeck template: Scout - Finds sources",
        public: false,
        files: {
          "template.json": { content: '{"name":"Scout"}' },
          "AGENTS.md": { content: "Help with research." },
          ".agents~skills~research~SKILL.md": { content: "Find sources." },
        },
      });
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect("publishes to the gallery as a public gist and opens a pull request", () => {
    const existing = [{ gistId: "ff", name: "Old", description: "", author: "x", category: "a" }];
    const gh = fakeGh([
      [/^api user/, { stdout: "sam" }],
      [/^api gists --method POST/, { stdout: JSON.stringify({ id: gistId }) }],
      [/forks --method POST/, { stdout: JSON.stringify({ full_name: "sam/botdeck" }) }],
      [/git\/ref\/heads\/bot-mode/, { stdout: "basesha" }],
      [
        /contents\/templates\/index\.json\?ref=bot-mode/,
        {
          stdout: JSON.stringify({
            sha: "indexsha",
            content: Buffer.from(JSON.stringify(existing)).toString("base64"),
          }),
        },
      ],
    ]);
    return Effect.gen(function* () {
      yield* share({
        action: "publish",
        audience: "gallery",
        name: "Scout",
        description: "Finds sources",
        category: "general",
        files,
      });
      const args = gh.calls.map((call) => call.args);
      expect(args).toEqual([
        ["api", "user", "--jq", ".login"],
        ["api", "gists", "--method", "POST", "--input", "-"],
        ["api", "repos/LaytonGott/botdeck/forks", "--method", "POST"],
        ["api", "repos/LaytonGott/botdeck/git/ref/heads/bot-mode", "--jq", ".object.sha"],
        ["api", "repos/LaytonGott/botdeck/contents/templates/index.json?ref=bot-mode"],
        [
          "api",
          "repos/sam/botdeck/git/refs",
          "--method",
          "POST",
          "-f",
          `ref=refs/heads/template-${gistId}`,
          "-f",
          "sha=basesha",
        ],
        [
          "api",
          "repos/sam/botdeck/contents/templates/index.json",
          "--method",
          "PUT",
          "--input",
          "-",
        ],
        ["api", "repos/LaytonGott/botdeck/pulls", "--method", "POST", "--input", "-"],
      ]);
      expect(JSON.parse(gh.calls[1]!.stdin!).public).toBe(true);
      const put = JSON.parse(gh.calls[6]!.stdin!);
      expect(put.branch).toBe(`template-${gistId}`);
      expect(put.sha).toBe("indexsha");
      expect(JSON.parse(Buffer.from(put.content, "base64").toString())).toEqual([
        ...existing,
        { gistId, name: "Scout", description: "Finds sources", author: "sam", category: "general" },
      ]);
      const pull = JSON.parse(gh.calls[7]!.stdin!);
      expect(pull).toMatchObject({
        title: "Add bot template: Scout",
        head: `sam:template-${gistId}`,
        base: "bot-mode",
      });
      expect(pull.body).toContain(`https://laytongott.github.io/botdeck/t/#${gistId}`);
      expect(pull.body).toContain("@sam");
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect("starts a new gallery index and deletes the gist when the pull request fails", () => {
    const gh = fakeGh([
      [/^api user/, { stdout: "LaytonGott" }],
      [/^api gists --method POST/, { stdout: JSON.stringify({ id: gistId }) }],
      [/git\/ref\/heads\/bot-mode/, { stdout: "basesha" }],
      [
        /contents\/templates\/index\.json\?ref/,
        { exitCode: 1, stderr: "gh: Not Found (HTTP 404)" },
      ],
      [/pulls --method POST/, { exitCode: 1, stderr: "HTTP 422: Validation Failed" }],
    ]);
    return Effect.gen(function* () {
      const error = yield* share({
        action: "publish",
        audience: "gallery",
        name: "Scout",
        description: "",
        category: "general",
        files,
      }).pipe(Effect.flip);
      expect(error.reason).toBe("failed");
      const args = gh.calls.map((call) => call.args.join(" "));
      expect(args.some((line) => line.includes("forks"))).toBe(false);
      const put = gh.calls.find((call) => call.args.includes("PUT"));
      expect(JSON.parse(put!.stdin!).sha).toBeUndefined();
      expect(JSON.parse(gh.calls.at(-2)!.stdin!).head).toBe(`template-${gistId}`);
      expect(gh.calls.at(-1)!.args).toEqual(["api", `gists/${gistId}`, "--method", "DELETE"]);
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect("updates the same gist and removes files that left the template", () => {
    const gh = fakeGh([
      [/^api user/, { stdout: "sam" }],
      [
        new RegExp(`^api gists/${gistId}$`),
        { stdout: gistDetail("Sam", templateId, { "old~notes.md": { content: "old" } }) },
      ],
    ]);
    return Effect.gen(function* () {
      const result = yield* share({
        action: "update",
        gistId,
        templateId,
        name: "Scout",
        description: "Finds more",
        files,
      });
      expect(result).toEqual({ login: "sam", gistId });
      expect(gh.calls[2]!.args).toEqual([
        "api",
        `gists/${gistId}`,
        "--method",
        "PATCH",
        "--input",
        "-",
      ]);
      expect(JSON.parse(gh.calls[2]!.stdin!).description).toBe(
        "BotDeck template: Scout - Finds more",
      );
      expect(JSON.parse(gh.calls[2]!.stdin!).files).toEqual({
        "template.json": { content: '{"name":"Scout"}' },
        "AGENTS.md": { content: "Help with research." },
        ".agents~skills~research~SKILL.md": { content: "Find sources." },
        "old~notes.md": null,
      });
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect("deletes the gist and closes the open gallery pull request", () => {
    const gh = fakeGh([
      [/^api user/, { stdout: "sam" }],
      ownGist,
      [/pulls\?state=open/, { stdout: "17\n" }],
    ]);
    return Effect.gen(function* () {
      yield* share({ action: "delete", gistId, templateId, audience: "gallery" });
      expect(gh.calls.map((call) => call.args)).toEqual([
        ["api", "user", "--jq", ".login"],
        ["api", `gists/${gistId}`],
        ["api", `gists/${gistId}`, "--method", "DELETE"],
        [
          "api",
          `repos/LaytonGott/botdeck/pulls?state=open&head=sam:template-${gistId}`,
          "--jq",
          ".[].number",
        ],
        ["api", "repos/LaytonGott/botdeck/pulls/17", "--method", "PATCH", "-f", "state=closed"],
      ]);
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect("deletes a link-only gist without touching the gallery, even if already gone", () => {
    const gh = fakeGh([
      [/^api user/, { stdout: "sam" }],
      [/gists/, { exitCode: 1, stderr: "gh: Not Found (HTTP 404)" }],
    ]);
    return Effect.gen(function* () {
      yield* share({ action: "delete", gistId, templateId, audience: "link" });
      expect(gh.calls.map((call) => call.args)).toEqual([
        ["api", "user", "--jq", ".login"],
        ["api", `gists/${gistId}`],
      ]);
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect.each<readonly [string, string]>([
    ["another account's gist", gistDetail("someone-else", templateId)],
    ["a gist of the user's that is not this template", gistDetail("sam", "other-template")],
    [
      "a gist of the user's with no template",
      JSON.stringify({ owner: { login: "sam" }, files: { "notes.md": { content: "mine" } } }),
    ],
  ])("refuses to update or delete %s without writing", ([, detail]) => {
    const gh = fakeGh([
      [/^api user/, { stdout: "sam" }],
      [new RegExp(`^api gists/${gistId}$`), { stdout: detail }],
    ]);
    return Effect.gen(function* () {
      const updateError = yield* share({
        action: "update",
        gistId,
        templateId,
        name: "Scout",
        description: "",
        files,
      }).pipe(Effect.flip);
      const deleteError = yield* share({
        action: "delete",
        gistId,
        templateId,
        audience: "gallery",
      }).pipe(Effect.flip);
      expect(updateError.reason).toBe("failed");
      expect(deleteError.reason).toBe("failed");
      const writes = gh.calls.filter((call) =>
        call.args.some((arg) => arg === "PATCH" || arg === "DELETE" || arg === "POST"),
      );
      expect(writes).toEqual([]);
    }).pipe(Effect.provide(gh.layer));
  });

  it.effect("reports a missing or signed-out gh without reading any token", () =>
    Effect.gen(function* () {
      const missing = fakeGh([[/./, "spawn-error"]]);
      const missingError = yield* share({ action: "status" }).pipe(
        Effect.flip,
        Effect.provide(missing.layer),
      );
      expect(missingError.reason).toBe("gh-missing");

      const signedOut = fakeGh([
        [
          /./,
          { exitCode: 4, stderr: "To get started with GitHub CLI, please run:  gh auth login" },
        ],
      ]);
      const signedOutError = yield* share({ action: "status" }).pipe(
        Effect.flip,
        Effect.provide(signedOut.layer),
      );
      expect(signedOutError.reason).toBe("signed-out");
      for (const call of [...missing.calls, ...signedOut.calls])
        expect(call.args.join(" ")).not.toMatch(/auth token|auth status/);
    }),
  );
});
