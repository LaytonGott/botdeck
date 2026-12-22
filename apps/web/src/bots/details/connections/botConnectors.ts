import {
  type McpServerProjectOverrides,
  type ProjectId,
  type ProjectSettingsOverrides,
  type ServerSettings,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

export interface BotConnector {
  readonly name: string;
  /** The server's URL, for one reached over HTTP. */
  readonly url: string | null;
  /** The command line, for one this machine runs, with credentials masked (see {@link maskedArgs}). */
  readonly command: string | null;
  /** `bot`: added for this bot alone. `shared`: one of the user's own, which every bot gets. */
  readonly source: "bot" | "shared";
  /** Whether this bot's sessions get it. */
  readonly enabled: boolean;
}

export interface BotConnectors {
  readonly connectors: readonly BotConnector[];
  /** The bot has no connector or switch of its own: it gets exactly the user's connectors. */
  readonly inheritsOnly: boolean;
}

/**
 * The MCP servers a bot's new sessions get: the environment's servers with the bot's project
 * overrides merged over them by name, as the server does when it starts a session.
 */
export function botConnectors(settings: ServerSettings, projectId: ProjectId): BotConnectors {
  const own = settings.projectSettingsOverrides[projectId]?.mcpServers ?? {};
  const effective = resolveProjectSettings(settings, projectId).settings.mcpServers;
  const connectors = Object.entries(effective)
    .map(([name, server]): BotConnector => ({
      name,
      url: server.transport.type === "stdio" ? null : server.transport.url,
      command:
        server.transport.type === "stdio"
          ? maskedArgs([server.transport.command, ...server.transport.args]).join(" ")
          : null,
      source: own[name]?.transport !== undefined ? "bot" : "shared",
      enabled: server.enabled,
    }))
    .toSorted((left, right) => left.name.localeCompare(right.name));
  return { connectors, inheritsOnly: Object.keys(own).length === 0 };
}

/**
 * The bot's project overrides with one connector switched on or off. A switch on one of the
 * user's connectors that matches their own setting is dropped, so the bot follows it again;
 * a connector added for this bot keeps its transport. The other override keys stay as they are.
 */
export function withBotConnectorSwitched(
  settings: ServerSettings,
  projectId: ProjectId,
  name: string,
  enabled: boolean,
): ProjectSettingsOverrides | null {
  const current = settings.projectSettingsOverrides[projectId];
  const servers: Record<string, McpServerProjectOverrides[string]> = { ...current?.mcpServers };
  const entry = servers[name];
  if (entry?.transport !== undefined) {
    servers[name] = { ...entry, enabled };
  } else if (settings.mcpServers[name]?.enabled === enabled) {
    delete servers[name];
  } else {
    servers[name] = { enabled };
  }
  const { mcpServers: _previous, ...rest } = current ?? {};
  if (Object.keys(servers).length > 0) return { ...rest, mcpServers: servers };
  return Object.keys(rest).length > 0 ? rest : null;
}

/** Where a connector runs: a command on the bot's machine, or an app reached over the web. */
export function connectorKind(connector: BotConnector): "command" | "online" {
  return connector.command === null ? "online" : "command";
}

const MASK = "••••";
const SECRET_NAME =
  /token|secret|password|passwd|api[-_]?key|access[-_]?key|auth|(?:^|[-_.])key(?:$|[-_.])/i;
const SECRET_VALUE = /^(?:gh[pousr]_|github_pat_|sk-|xox[abprs]-|glpat-|AKIA)[\w-]{8,}/;

function maskedUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return SECRET_VALUE.test(raw) ? MASK : raw;
  }
  if (url.username !== "" || url.password !== "") {
    url.username = MASK;
    url.password = "";
  }
  for (const name of new Set(url.searchParams.keys())) url.searchParams.set(name, MASK);
  url.hash = "";
  return url.toString().replaceAll(encodeURIComponent(MASK), MASK);
}

const SECRET_HEADER = /^\s*([\w-]+)\s*:/;

/** `Name: ••••` for a header argument that carries a credential, else null. */
function maskedHeader(value: string): string | null {
  const name = SECRET_HEADER.exec(value)?.[1];
  if (name === undefined || !(SECRET_NAME.test(name) || /^cookie$/i.test(name))) return null;
  return `${name}: ${MASK}`;
}

// Anything in a multi-word value (a shell script such as `sh -c "…"` or `cmd /c "…"`, or a whole
// command line in one string) that may carry a credential. Such a value is masked in full.
const SECRET_IN_TEXT = new RegExp(
  [
    /token|secret|password|passwd|credential|api[-_]?key|access[-_]?key|auth|cookie|bearer/.source,
    /(?:^|[^a-z])key(?:$|[^a-z])/.source,
    /(?<![\w-])(?:gh[pousr]_|github_pat_|sk-|xox[abprs]-|glpat-|AKIA)[\w-]{8,}/.source,
    /:\/\/[^\s/@]*@|:\/\/[^\s?]*\?/.source,
  ].join("|"),
  "i",
);

function maskedValue(value: string): string {
  if (/^\s*Bearer\s+\S+\s*$/i.test(value)) return value.replace(/\S+\s*$/, MASK);
  if (/\s/.test(value)) return SECRET_IN_TEXT.test(value) ? MASK : value;
  if (/^\w+:\/\//.test(value)) return maskedUrl(value);
  return SECRET_VALUE.test(value) ? MASK : value;
}

/**
 * A command's arguments with credentials masked: secret flag values, `name=value` pairs and
 * headers, URL passwords and query values, token-shaped values, and any multi-word argument (a
 * shell script) that mentions a credential. Runs before joining, so whole values are masked.
 */
function maskedArgs(argv: readonly string[]): string[] {
  return argv.map((arg, index) => {
    const previous = index > 0 ? argv[index - 1] : undefined;
    const flag =
      previous?.startsWith("-") && !previous.includes("=") ? previous.replace(/^-+/, "") : null;
    if (flag !== null && SECRET_NAME.test(flag) && !arg.startsWith("--")) return MASK;
    const header = maskedHeader(arg);
    if (header !== null) return header;
    const assignment = /^(-{0,2}[A-Za-z_][\w.-]*)=([\s\S]*)$/.exec(arg);
    if (assignment) {
      const [, name = "", value = ""] = assignment;
      if (SECRET_NAME.test(name.replace(/^-+/, ""))) return `${name}=${MASK}`;
      return `${name}=${maskedHeader(value) ?? maskedValue(value)}`;
    }
    return maskedValue(arg);
  });
}

/**
 * The command line or URL, for the row's tooltip, with anything that looks like a credential
 * masked: URL passwords and query values, and the values of key, token and password arguments.
 */
export function connectorDetail(connector: BotConnector): string {
  if (connector.command !== null) return connector.command;
  return connector.url === null ? "" : maskedUrl(connector.url);
}

// Providers whose sessions don't receive the user's MCP servers yet (docs/user/tools.md).
const PROVIDERS_WITHOUT_CONNECTORS = new Map([
  ["pi", "Pi"],
  ["muse", "Muse Code"],
]);

/**
 * The provider's name when the bot's provider gets no connectors, else null. The saved switches
 * still stand; they apply again once the bot moves to a provider that uses them.
 */
export function providerWithoutConnectors(
  provider: { readonly driver: string; readonly displayName?: string | undefined } | undefined,
): string | null {
  if (provider === undefined) return null;
  const fallback = PROVIDERS_WITHOUT_CONNECTORS.get(provider.driver);
  return fallback === undefined ? null : (provider.displayName ?? fallback);
}
