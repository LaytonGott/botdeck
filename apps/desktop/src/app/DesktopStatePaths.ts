import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;

function normalizeConfiguredBaseDir(t3Home: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(t3Home)) {
    return Option.none();
  }
  const trimmed = t3Home.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

export function configuredDesktopHome(
  isPackaged: boolean,
  botdeckHome: Option.Option<string>,
  t3Home: Option.Option<string>,
) {
  return Option.orElse(normalizeConfiguredBaseDir(botdeckHome), () =>
    isPackaged ? Option.none() : normalizeConfiguredBaseDir(t3Home),
  );
}

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly t3Home: Option.Option<string>;
}): string {
  return Option.getOrElse(input.t3Home, () => input.joinPath(input.homeDirectory, ".botdeck"));
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly t3Home: Option.Option<string>;
}): string {
  const useDevSubdir = input.isDevelopment && Option.isNone(input.t3Home);
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}
