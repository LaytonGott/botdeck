import * as NodeOS from "node:os";

import {
  BotTemplateShareError,
  type BotTemplateShareInput,
  type BotTemplateShareResult,
} from "@t3tools/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";

import * as VcsProcess from "../vcs/VcsProcess.ts";

const GALLERY_REPO = "LaytonGott/botdeck";
const GALLERY_BASE = "bot-mode";
const GALLERY_INDEX = "templates/index.json";

const templateLink = (gistId: string) => `https://laytongott.github.io/botdeck/t/#${gistId}`;
const galleryBranch = (gistId: string) => `template-${gistId}`;

interface GalleryEntry {
  readonly gistId: string;
  readonly name: string;
  readonly description: string;
  readonly author: string;
  readonly category: string;
}

const failed = (detail: string) => new BotTemplateShareError({ reason: "failed", detail });
const unexpected = () => failed("GitHub sent an unexpected answer.");

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const encodeIndex = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }));
const decodeAnswer = <S extends Schema.Top>(schema: S) => {
  const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(schema));
  return (text: string) => decode(text).pipe(Effect.mapError(unexpected));
};
const decodeGist = decodeAnswer(Schema.Struct({ id: Schema.String }));
const decodeFork = decodeAnswer(Schema.Struct({ full_name: Schema.String }));
const decodeContents = decodeAnswer(Schema.Struct({ content: Schema.String, sha: Schema.String }));
const decodeIndex = decodeAnswer(Schema.Array(Schema.Unknown));
const decodeGistDetail = decodeAnswer(
  Schema.Struct({
    owner: Schema.Struct({ login: Schema.String }),
    files: Schema.Record(Schema.String, Schema.Struct({ content: Schema.optional(Schema.String) })),
  }),
);
const decodeManifestId = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ id: Schema.String })),
);
const hasGistId = (item: unknown, gistId: string) =>
  typeof item === "object" && item !== null && "gistId" in item && item.gistId === gistId;

function firstLine(text: string) {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean)
      ?.slice(0, 300) ?? "GitHub CLI failed."
  );
}

/** Runs the user's own `gh`; the token stays inside gh and is never read or returned. */
export const make = Effect.gen(function* () {
  const process = yield* VcsProcess.VcsProcess;

  const gh = (args: ReadonlyArray<string>, stdin?: string) =>
    process
      .run({
        operation: "BotTemplateSharing.gh",
        command: "gh",
        args,
        cwd: NodeOS.homedir(),
        ...(stdin === undefined ? {} : { stdin }),
        env: { GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
        allowNonZeroExit: true,
        timeoutMs: 60_000,
      })
      .pipe(
        Effect.mapError((error) =>
          error._tag === "VcsProcessSpawnError"
            ? new BotTemplateShareError({
                reason: "gh-missing",
                detail: "GitHub CLI (gh) is not installed.",
              })
            : failed("GitHub CLI did not answer."),
        ),
        Effect.flatMap((result) => {
          if (result.exitCode === 0) return Effect.succeed(result.stdout.trim());
          if (
            result.exitCode === 4 ||
            /gh auth login|not logged in|authentication/i.test(result.stderr)
          )
            return Effect.fail(
              new BotTemplateShareError({
                reason: "signed-out",
                detail: "GitHub CLI is not signed in.",
              }),
            );
          return Effect.fail(failed(firstLine(result.stderr)));
        }),
      );

  const notFound = (error: BotTemplateShareError) =>
    error.reason === "failed" && /\b404\b|not found/i.test(error.detail);

  const login = gh(["api", "user", "--jq", ".login"]).pipe(
    Effect.filterOrFail((value) => /^[A-Za-z0-9-]+$/.test(value), unexpected),
  );
  /** `gh api --input -` reads the request body from stdin. */
  const ghWithBody = (args: ReadonlyArray<string>, body: unknown) =>
    encodeJson(body).pipe(
      Effect.mapError(() => failed("Could not prepare the GitHub request.")),
      Effect.flatMap((stdin) => gh([...args, "--input", "-"], stdin)),
    );

  const gistFiles = (files: Readonly<Record<string, string>>) =>
    Object.fromEntries(
      Object.entries(files)
        .filter(([, content]) => content.trim() !== "")
        .map(([name, content]) => [name, { content }]),
    );

  const openGalleryPullRequest = Effect.fn("BotTemplateSharing.openGalleryPullRequest")(function* (
    entry: GalleryEntry,
  ) {
    const own = entry.author.toLowerCase() === GALLERY_REPO.split("/")[0]!.toLowerCase();
    const headRepo = own
      ? GALLERY_REPO
      : yield* gh(["api", `repos/${GALLERY_REPO}/forks`, "--method", "POST"]).pipe(
          Effect.flatMap(decodeFork),
          Effect.map((fork) => fork.full_name),
        );
    const baseSha = yield* gh([
      "api",
      `repos/${GALLERY_REPO}/git/ref/heads/${GALLERY_BASE}`,
      "--jq",
      ".object.sha",
    ]);
    const current = yield* gh([
      "api",
      `repos/${GALLERY_REPO}/contents/${GALLERY_INDEX}?ref=${GALLERY_BASE}`,
    ]).pipe(
      Effect.flatMap(decodeContents),
      Effect.flatMap(({ content, sha }) =>
        decodeIndex(Buffer.from(content, "base64").toString()).pipe(
          Effect.mapError(() => failed("The gallery index is not a list.")),
          Effect.map((list) => ({ sha: sha as string | undefined, list })),
        ),
      ),
      Effect.catchIf(notFound, () =>
        Effect.succeed({ sha: undefined, list: [] as ReadonlyArray<unknown> }),
      ),
    );
    const index = [...current.list.filter((item) => !hasGistId(item, entry.gistId)), entry];
    const indexText = yield* encodeIndex(index).pipe(Effect.mapError(unexpected));
    const branch = galleryBranch(entry.gistId);
    // A new fork is copied in the background, so its first branch can take a few tries.
    yield* gh([
      "api",
      `repos/${headRepo}/git/refs`,
      "--method",
      "POST",
      "-f",
      `ref=refs/heads/${branch}`,
      "-f",
      `sha=${baseSha}`,
    ]).pipe(
      Effect.retry({
        times: own ? 0 : 5,
        while: (error) => error.reason === "failed",
        schedule: Schedule.spaced(Duration.seconds(2)),
      }),
    );
    yield* ghWithBody(["api", `repos/${headRepo}/contents/${GALLERY_INDEX}`, "--method", "PUT"], {
      message: `Add bot template ${entry.name}`,
      content: Buffer.from(indexText + "\n").toString("base64"),
      branch,
      ...(current.sha ? { sha: current.sha } : {}),
    });
    yield* ghWithBody(["api", `repos/${GALLERY_REPO}/pulls`, "--method", "POST"], {
      title: `Add bot template: ${entry.name}`,
      head: own ? branch : `${entry.author}:${branch}`,
      base: GALLERY_BASE,
      body: galleryPullRequestBody(entry),
    });
  });

  const closeGalleryPullRequests = Effect.fn("BotTemplateSharing.closeGalleryPullRequests")(
    function* (author: string, gistId: string) {
      const numbers = yield* gh([
        "api",
        `repos/${GALLERY_REPO}/pulls?state=open&head=${author}:${galleryBranch(gistId)}`,
        "--jq",
        ".[].number",
      ]);
      for (const number of numbers.split(/\s+/).filter((value) => /^\d+$/.test(value))) {
        yield* gh([
          "api",
          `repos/${GALLERY_REPO}/pulls/${number}`,
          "--method",
          "PATCH",
          "-f",
          "state=closed",
        ]);
      }
    },
  );

  /**
   * The gist ID comes from an editable workspace file, so before changing or deleting a gist make
   * sure it is the active account's copy of this very template. Null when the gist is gone.
   */
  const ownedTemplateGist = Effect.fn("BotTemplateSharing.ownedTemplateGist")(function* (
    author: string,
    gistId: string,
    templateId: string,
  ) {
    const gist = yield* gh(["api", `gists/${gistId}`]).pipe(
      Effect.flatMap(decodeGistDetail),
      Effect.catchIf(notFound, () => Effect.succeed(null)),
    );
    if (gist === null) return null;
    const manifestId = yield* decodeManifestId(gist.files["template.json"]?.content ?? "").pipe(
      Effect.map((manifest) => manifest.id),
      Effect.orElseSucceed(() => null),
    );
    if (gist.owner.login.toLowerCase() !== author.toLowerCase() || manifestId !== templateId)
      return yield* failed("This gist is not this bot's template on your GitHub account.");
    return Object.keys(gist.files);
  });

  const share = Effect.fn("BotTemplateSharing.share")(function* (
    input: BotTemplateShareInput,
  ): Effect.fn.Return<BotTemplateShareResult, BotTemplateShareError> {
    const author = yield* login;
    switch (input.action) {
      case "status":
        return { login: author };
      case "publish": {
        const gistId = yield* ghWithBody(["api", "gists", "--method", "POST"], {
          description: gistDescription(input.name, input.description),
          public: input.audience === "gallery",
          files: gistFiles(input.files),
        }).pipe(
          Effect.flatMap(decodeGist),
          Effect.map((gist) => gist.id),
        );
        if (input.audience === "gallery") {
          yield* openGalleryPullRequest({
            gistId,
            name: input.name,
            description: input.description,
            author,
            category: input.category,
          }).pipe(
            // Nothing stays live when the gallery step fails.
            Effect.tapError(() =>
              gh(["api", `gists/${gistId}`, "--method", "DELETE"]).pipe(Effect.ignore),
            ),
          );
        }
        return { login: author, gistId };
      }
      case "update": {
        const existing = yield* ownedTemplateGist(author, input.gistId, input.templateId);
        if (existing === null) return yield* failed("The shared template no longer exists.");
        const files: Record<string, { content: string } | null> = gistFiles(input.files);
        // A file left out of the template is removed from the gist, not kept from before.
        for (const name of existing) if (!(name in files)) files[name] = null;
        yield* ghWithBody(["api", `gists/${input.gistId}`, "--method", "PATCH"], {
          description: gistDescription(input.name, input.description),
          files,
        });
        return { login: author, gistId: input.gistId };
      }
      case "delete": {
        const existing = yield* ownedTemplateGist(author, input.gistId, input.templateId);
        if (existing !== null)
          yield* gh(["api", `gists/${input.gistId}`, "--method", "DELETE"]).pipe(
            Effect.catchIf(notFound, () => Effect.void),
          );
        if (input.audience === "gallery") yield* closeGalleryPullRequests(author, input.gistId);
        return { login: author };
      }
    }
  });

  return { share };
});

function gistDescription(name: string, description: string) {
  return `BotDeck template: ${name}${description ? ` - ${description}` : ""}`;
}

function galleryPullRequestBody(entry: GalleryEntry) {
  return [
    `Adds the bot template **${entry.name}** to the public gallery.`,
    "",
    `- Template page: ${templateLink(entry.gistId)}`,
    `- Files: https://gist.github.com/${entry.author}/${entry.gistId}`,
    `- Author: @${entry.author}`,
    `- Category: ${entry.category}`,
    "",
    "Opened from BotDeck with the author's GitHub CLI. Closing this pull request withdraws the template from the gallery.",
  ].join("\n");
}
