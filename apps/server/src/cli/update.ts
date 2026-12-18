import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  CLI_RELEASE_CHANNELS,
  cliReleaseIndexPageUrl,
  cliReleaseChannelOf,
  newestCliReleaseVersion,
  releaseAssetUrl,
  updateFeedFileName,
  type CliReleaseChannel,
} from "@t3tools/shared/cliRelease";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Argument, Command, Flag } from "effect/cli";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";

import {
  findPosixLauncher,
  generatedWindowsShimTarget,
  launcherOwnsVersionsDir,
  pinnedRuntimeVersionsDir,
  recordPinnedRuntimeLauncher,
  windowsShimTarget,
  writePosixLauncher,
} from "../cloud/pinnedRuntime.ts";
import { isExactServiceVersion } from "../cloud/serviceProtocol.ts";
import { projectLocationFlags } from "./config.ts";
import { createUpdateProgress } from "./updateProgress.ts";

export class CliUpdateError extends Schema.TaggedError<CliUpdateError>()("CliUpdateError", {
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

const ReleaseIndex = Schema.Array(
  Schema.Struct({
    tag_name: Schema.String,
    draft: Schema.optional(Schema.Boolean),
  }),
);
const decodeReleaseIndex = Schema.decodeUnknownEffect(Schema.fromJsonString(ReleaseIndex));

const RELEASE_INDEX_TIMEOUT = Duration.seconds(30);
const RELEASE_INDEX_MAX_PAGES = 10;

const resolveGithubToken = (
  explicitToken: string | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined =>
  explicitToken?.trim() ||
  environment.GH_TOKEN?.trim() ||
  environment.GITHUB_TOKEN?.trim() ||
  undefined;

const buildAuthenticatedUpdateCommand = (input: {
  readonly requestedVersion?: string | undefined;
  readonly channel?: CliReleaseChannel | undefined;
  readonly allowDowngrade?: boolean;
  readonly assumeYes?: boolean;
}): string => {
  const parts = ["t3", "update"];
  if (input.requestedVersion !== undefined) {
    parts.push(input.requestedVersion);
  } else if (input.channel !== undefined) {
    parts.push("--channel", input.channel);
  }
  if (input.allowDowngrade) parts.push("--allow-downgrade");
  if (input.assumeYes) parts.push("--yes");
  parts.push("--github-token", "$(gh auth token)");
  return parts.join(" ");
};

export const resolveNewestVersion = Effect.fn("cli.update.resolve_newest")(function* (
  channel: CliReleaseChannel,
  explicitGithubToken?: string | undefined,
  retryCommand?: string | undefined,
) {
  const httpClient = yield* HttpClient.HttpClient;
  const environment = yield* HostProcess.Environment;
  const githubToken = resolveGithubToken(explicitGithubToken, environment);
  for (let page = 1; page <= RELEASE_INDEX_MAX_PAGES; page += 1) {
    const request = HttpClientRequest.get(cliReleaseIndexPageUrl(page)).pipe(
      HttpClientRequest.setHeader("Accept", "application/vnd.github+json"),
    );
    const authenticatedRequest =
      githubToken === undefined
        ? request
        : HttpClientRequest.setHeader(request, "Authorization", `Bearer ${githubToken}`);
    const body = yield* httpClient.execute(authenticatedRequest).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.text),
      Effect.mapError((error) => {
        const status =
          HttpClientError.isHttpClientError(error) && error.reason._tag === "StatusCodeError"
            ? error.reason.response.status
            : undefined;
        if (githubToken !== undefined && (status === 401 || status === 403)) {
          return new CliUpdateError({
            reason:
              "GitHub rejected the provided token while listing t3 releases. Check `--github-token` (or GH_TOKEN / GITHUB_TOKEN).",
            cause: error,
          });
        }
        return new CliUpdateError({ reason: "Could not list t3 releases.", cause: error });
      }),
      Effect.timeoutOrElse({
        duration: RELEASE_INDEX_TIMEOUT,
        orElse: () => Effect.fail(new CliUpdateError({ reason: "Timed out listing t3 releases." })),
      }),
    );
    const releases = yield* decodeReleaseIndex(body).pipe(
      Effect.mapError(
        () => new CliUpdateError({ reason: "The t3 release index had an unexpected shape." }),
      ),
    );
    const version = newestCliReleaseVersion(releases, channel, {
      includeDrafts: channel === "preview" && githubToken !== undefined,
    });
    if (version !== undefined) return version;
    if (releases.length === 0) break;
  }
  if (channel === "preview") {
    const command = retryCommand ?? buildAuthenticatedUpdateCommand({ channel: "preview" });
    return yield* new CliUpdateError({
      reason:
        githubToken === undefined
          ? `No published preview release was found. If it's behind auth, run \`${command}\`.`
          : "No preview release was found. Make sure your GitHub token has access to pingdotgg/t3code.",
    });
  }
  return yield* new CliUpdateError({ reason: `No published ${channel} release was found.` });
});

/** The version an update mirror's feed file for this platform offers on `channel`. */
export const resolveMirrorVersion = Effect.fn("cli.update.resolve_mirror")(function* (
  mirror: { readonly organization: string; readonly feedUrl: string },
  channel: CliReleaseChannel,
) {
  if (channel === "preview") {
    return yield* new CliUpdateError({
      reason: `${mirror.organization}'s update mirror has no preview builds.`,
    });
  }
  const httpClient = yield* HttpClient.HttpClient;
  const fileName = updateFeedFileName(
    channel === "nightly" ? "nightly" : "latest",
    yield* HostProcess.Platform,
    yield* HostProcess.Architecture,
  );
  const url = releaseAssetUrl(mirror.feedUrl, fileName);
  // Not the URL, whose query can hold the mirror's access token.
  const unreadable = new CliUpdateError({
    reason: `Could not read ${fileName} from ${mirror.organization}'s update mirror.`,
  });
  const body = yield* httpClient.get(url).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap((response) => response.text),
    Effect.mapError(() => unreadable),
    Effect.timeoutOrElse({
      duration: RELEASE_INDEX_TIMEOUT,
      orElse: () => Effect.fail(unreadable),
    }),
  );
  const version = /^version:\s*["']?([^"'\s]+)/m.exec(body)?.[1];
  if (
    version === undefined ||
    !isExactServiceVersion(version) ||
    cliReleaseChannelOf(version) !== channel
  ) {
    return yield* unreadable;
  }
  return version;
});

/**
 * Only a launcher that already points into this home's `runtime/versions` tree is touched; a
 * plain copy of the executable, or a launcher for some other install, is left alone. It is
 * recorded before it moves, so prune never meets a repointed launcher it does not know about.
 */
export const repointLauncher = Effect.fn("cli.update.repoint_launcher")(function* (input: {
  readonly launchedAs: string | undefined;
  readonly baseDir: string;
  readonly targetEntryPath: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  if (input.launchedAs === undefined) return Option.none<string>();
  const versionsDir = pinnedRuntimeVersionsDir(path, input.baseDir);
  const ownsTarget = (candidate: string) => launcherOwnsVersionsDir(path, versionsDir, candidate);
  const remember = (launcher: string) =>
    recordPinnedRuntimeLauncher({ baseDir: input.baseDir, launcher }).pipe(
      Effect.mapError(
        () => new CliUpdateError({ reason: `Could not record the t3 launcher at ${launcher}.` }),
      ),
    );

  if (platform === "win32") {
    const shimPath = yield* findWindowsShim(input.launchedAs, versionsDir);
    if (shimPath === undefined) return Option.none<string>();
    const current = yield* fs.readFileString(shimPath).pipe(Effect.option);
    const quoted = Option.isSome(current) ? windowsShimTarget(current.value) : undefined;
    if (quoted === undefined || !ownsTarget(quoted)) return Option.none<string>();
    yield* remember(shimPath);
    yield* fs
      .writeFileString(shimPath, `@echo off\r\n"${input.targetEntryPath}" %*`)
      .pipe(
        Effect.mapError(
          () => new CliUpdateError({ reason: `Could not rewrite the t3 launcher at ${shimPath}.` }),
        ),
      );
    return Option.some(shimPath);
  }

  const launcher = yield* findPosixLauncher({ launchedAs: input.launchedAs, versionsDir });
  if (launcher === undefined) return Option.none<string>();
  yield* remember(launcher);
  yield* writePosixLauncher({
    launcher,
    executable: input.targetEntryPath,
    exclusive: false,
  }).pipe(
    Effect.mapError(
      (cause) =>
        new CliUpdateError({ reason: `Could not repoint the t3 launcher at ${launcher}.`, cause }),
    ),
  );
  return Option.some(launcher);
});

/** Windows executables see their own path, so locate the installer shim by matching its target. */
export const findWindowsShim = Effect.fn("cli.update.find_windows_shim")(function* (
  executablePath: string,
  versionsDir?: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const environment = yield* HostProcess.Environment;
  const candidates = [
    ...(environment["T3CODE_INSTALL_BIN_DIR"] ? [environment["T3CODE_INSTALL_BIN_DIR"]] : []),
    ...(environment["PATH"] ?? environment["Path"] ?? "").split(";"),
  ]
    .filter((entry) => entry.trim().length > 0)
    .map((directory) => ({
      shimPath: path.join(directory, "t3.cmd"),
      parseTarget: windowsShimTarget,
    }));
  if (versionsDir !== undefined) {
    const recorded = yield* fs
      .readFileString(path.join(path.dirname(versionsDir), "launchers"))
      .pipe(Effect.orElseSucceed(() => ""));
    for (const shimPath of recorded.split(/\r?\n/)) {
      if (path.isAbsolute(shimPath) && path.basename(shimPath).toLowerCase() === "t3.cmd") {
        candidates.push({ shimPath, parseTarget: generatedWindowsShimTarget });
      }
    }
  }
  for (const { shimPath, parseTarget } of candidates) {
    const contents = yield* fs.readFileString(shimPath).pipe(Effect.option);
    if (Option.isNone(contents)) continue;
    const target = parseTarget(contents.value);
    if (
      target !== undefined &&
      path.resolve(target).toLowerCase() === path.resolve(executablePath).toLowerCase()
    ) {
      return shimPath;
    }
  }
  return undefined;
});

// Accept invocations saved by earlier launchers while showing the manual update instructions.
const updateFlags = {
  ...projectLocationFlags,
  channel: Flag.Literals("channel", CLI_RELEASE_CHANNELS).pipe(Flag.optional),
  allowDowngrade: Flag.Boolean("allow-downgrade").pipe(Flag.withDefault(false)),
  yes: Flag.Boolean("yes").pipe(Flag.withAlias("y"), Flag.withDefault(false)),
  githubToken: Flag.String("github-token").pipe(Flag.optional),
};

const versionArgument = Argument.String("version").pipe(Argument.optional);

export const updateCommand = Command.make("update", {
  ...updateFlags,
  version: versionArgument,
}).pipe(
  Command.withDescription("Show how to update BotDeck."),
  Command.withHandler(() =>
    Effect.sync(() =>
      createUpdateProgress().heading("To update BotDeck, rebuild it and install the new build."),
    ),
  ),
);
