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
  /** The command line, for one this machine runs. */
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
          ? [server.transport.command, ...server.transport.args].join(" ")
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
