import {
  DEFAULT_SERVER_SETTINGS,
  type McpServerConfig,
  ProjectId,
  type ProjectSettingsOverrides,
  type ServerSettings,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  type BotConnector,
  botConnectors,
  connectorDetail,
  connectorKind,
  providerWithoutConnectors,
  withBotConnectorSwitched,
} from "./botConnectors";

const bot = ProjectId.make("bot-project");
const other = ProjectId.make("other-project");

const stdio = (command: string, enabled = true): McpServerConfig => ({
  enabled,
  transport: { type: "stdio", command, args: ["--serve"], env: [] },
});

function settingsWith(
  mcpServers: Record<string, McpServerConfig>,
  overrides: Record<string, ProjectSettingsOverrides> = {},
): ServerSettings {
  return {
    ...DEFAULT_SERVER_SETTINGS,
    mcpServers,
    projectSettingsOverrides: overrides,
  };
}

describe("botConnectors", () => {
  it("lists the user's connectors by name when the bot only inherits", () => {
    const shown = botConnectors(
      settingsWith({ notion: stdio("notion-mcp"), github: stdio("gh-mcp", false) }),
      bot,
    );
    expect(shown.inheritsOnly).toBe(true);
    expect(shown.connectors).toEqual([
      { name: "github", url: null, command: "gh-mcp --serve", source: "shared", enabled: false },
      { name: "notion", url: null, command: "notion-mcp --serve", source: "shared", enabled: true },
    ]);
  });

  it("is empty with nothing set up", () => {
    expect(botConnectors(settingsWith({}), bot)).toEqual({ connectors: [], inheritsOnly: true });
  });

  it("applies the bot's own switches and connectors, and no other bot's", () => {
    const shown = botConnectors(
      settingsWith(
        { notion: stdio("notion-mcp"), github: stdio("gh-mcp", false) },
        {
          [bot]: {
            mcpServers: {
              notion: { enabled: false },
              github: { enabled: true },
              drive: {
                enabled: true,
                transport: { type: "http", url: "https://mcp.example.com/drive", headers: [] },
              },
            },
          },
          [other]: { mcpServers: { notion: { enabled: true } } },
        },
      ),
      bot,
    );
    expect(shown.inheritsOnly).toBe(false);
    expect(shown.connectors).toEqual([
      {
        name: "drive",
        url: "https://mcp.example.com/drive",
        command: null,
        source: "bot",
        enabled: true,
      },
      { name: "github", url: null, command: "gh-mcp --serve", source: "shared", enabled: true },
      {
        name: "notion",
        url: null,
        command: "notion-mcp --serve",
        source: "shared",
        enabled: false,
      },
    ]);
  });
});

describe("withBotConnectorSwitched", () => {
  it("stores a switch away from the user's setting for this bot only", () => {
    const settings = settingsWith({ notion: stdio("notion-mcp") });
    expect(withBotConnectorSwitched(settings, bot, "notion", false)).toEqual({
      mcpServers: { notion: { enabled: false } },
    });
  });

  it("drops the switch when it matches the user's setting again, keeping other overrides", () => {
    const settings = settingsWith(
      { notion: stdio("notion-mcp") },
      {
        [bot]: {
          enableAgentBrowserAccess: true,
          mcpServers: { notion: { enabled: false } },
        },
      },
    );
    expect(withBotConnectorSwitched(settings, bot, "notion", true)).toEqual({
      enableAgentBrowserAccess: true,
    });
  });

  it("clears the bot's overrides when the switch was the only one", () => {
    const settings = settingsWith(
      { notion: stdio("notion-mcp") },
      { [bot]: { mcpServers: { notion: { enabled: false } } } },
    );
    expect(withBotConnectorSwitched(settings, bot, "notion", true)).toBeNull();
  });

  it("keeps the transport of a connector added for this bot", () => {
    const drive = {
      enabled: true,
      transport: {
        type: "http" as const,
        url: "https://mcp.example.com/drive",
        headers: [],
      },
    };
    const settings = settingsWith({}, { [bot]: { mcpServers: { drive } } });
    expect(withBotConnectorSwitched(settings, bot, "drive", false)).toEqual({
      mcpServers: { drive: { ...drive, enabled: false } },
    });
  });
});

function connector(fields: Pick<BotConnector, "url" | "command">): BotConnector {
  return { name: "test", source: "shared", enabled: true, ...fields };
}

describe("connectorKind and connectorDetail", () => {
  it("calls a command connector local and an HTTP one online, keeping the plain detail", () => {
    const local = connector({ url: null, command: "npx -y @modelcontextprotocol/server-github" });
    const online = connector({ url: "https://api.githubcopilot.com/mcp/", command: null });
    expect(connectorKind(local)).toBe("command");
    expect(connectorKind(online)).toBe("online");
    expect(connectorDetail(local)).toBe("npx -y @modelcontextprotocol/server-github");
    expect(connectorDetail(online)).toBe("https://api.githubcopilot.com/mcp/");
  });

  it("masks credentials in URLs and command arguments", () => {
    expect(
      connectorDetail(
        connector({
          url: "https://user:hunter2@mcp.example.com/mcp?key=abc123&team=core#t",
          command: null,
        }),
      ),
    ).toBe("https://••••@mcp.example.com/mcp?key=••••&team=••••");
  });

  function detailOf(command: string, args: string[]): string {
    const settings = settingsWith({
      tool: { enabled: true, transport: { type: "stdio", command, args, env: [] } },
    });
    const [only] = botConnectors(settings, bot).connectors;
    return only === undefined ? "" : connectorDetail(only);
  }

  it("masks key, token and password arguments, URLs and token-shaped values", () => {
    expect(
      detailOf("tracker-mcp", [
        "--api-key",
        "sk-live-1234567890",
        "--token=abc",
        "--port",
        "3000",
        "API_TOKEN=xyz",
        "ghp_abcdefghijklmnop",
        "https://u:p@host/x?q=1",
      ]),
    ).toBe(
      "tracker-mcp --api-key •••• --token=•••• --port 3000 API_TOKEN=•••• •••• https://••••@host/x?q=••••",
    );
  });

  it("masks a flag's whole value even when it holds = padding", () => {
    expect(detailOf("tracker-mcp", ["--token", "abc123=="])).toBe("tracker-mcp --token ••••");
    expect(detailOf("tracker-mcp", ["--password", "a=b c"])).toBe("tracker-mcp --password ••••");
  });

  it("masks authorization header arguments", () => {
    expect(
      detailOf("mcp-remote", [
        "https://mcp.example.com/mcp",
        "--header",
        "Authorization: Bearer example-opaque-value",
      ]),
    ).toBe("mcp-remote https://mcp.example.com/mcp --header Authorization: ••••");
    expect(detailOf("mcp-remote", ["-H", "X-Api-Key: example-opaque-value"])).toBe(
      "mcp-remote -H X-Api-Key: ••••",
    );
    expect(detailOf("mcp-remote", ["--header=Authorization: Bearer example-opaque-value"])).toBe(
      "mcp-remote --header=Authorization: ••••",
    );
    expect(detailOf("mcp-remote", ["--header", "Accept: application/json"])).toBe(
      "mcp-remote --header Accept: application/json",
    );
    expect(detailOf("mcp-remote", ["--bearer=Bearer example-opaque-value"])).toBe(
      "mcp-remote --bearer=Bearer ••••",
    );
    const [raw] = botConnectors(
      settingsWith({
        tool: {
          enabled: true,
          transport: {
            type: "stdio",
            command: "mcp-remote",
            args: ["--header", "Authorization: Bearer example-opaque-value"],
            env: [],
          },
        },
      }),
      bot,
    ).connectors;
    expect(raw?.command).not.toContain("example-opaque-value");
  });

  it("masks a shell script that carries a credential, keeping the shell and its flag", () => {
    expect(detailOf("sh", ["-c", "exec tracker-mcp --token example-opaque-value"])).toBe(
      "sh -c ••••",
    );
    expect(detailOf("cmd", ["/c", "tracker-mcp --token example-opaque-value"])).toBe("cmd /c ••••");
    expect(detailOf("bash", ["-lc", "TRACKER=ghp_abcdefghijklmnop tracker-mcp"])).toBe(
      "bash -lc TRACKER=••••",
    );
    expect(detailOf("pwsh", ["-Command", "tracker-mcp -Key example-opaque-value"])).toBe(
      "pwsh -Command ••••",
    );
    expect(detailOf("sh", ["-c", "tracker-mcp https://u:example-opaque-value@host/x"])).toBe(
      "sh -c ••••",
    );
    expect(detailOf("tracker-mcp --token example-opaque-value", [])).toBe("••••");
    expect(detailOf("sh", ["-c", "exec tracker-mcp --serve"])).toBe(
      "sh -c exec tracker-mcp --serve",
    );
    const [raw] = botConnectors(
      settingsWith({
        tool: {
          enabled: true,
          transport: {
            type: "stdio",
            command: "sh",
            args: ["-c", "exec tracker-mcp --token example-opaque-value"],
            env: [],
          },
        },
      }),
      bot,
    ).connectors;
    expect(raw?.command).not.toContain("example-opaque-value");
  });

  it("masks key-named assignments such as PRIVATE_KEY", () => {
    expect(detailOf("tracker-mcp", ["PRIVATE_KEY=example-opaque-value", "--port", "3000"])).toBe(
      "tracker-mcp PRIVATE_KEY=•••• --port 3000",
    );
  });
});

describe("providerWithoutConnectors", () => {
  it("names Pi and Muse Code, preferring the instance's display name, and nothing else", () => {
    expect(providerWithoutConnectors({ driver: "pi" })).toBe("Pi");
    expect(providerWithoutConnectors({ driver: "muse" })).toBe("Muse Code");
    expect(providerWithoutConnectors({ driver: "muse", displayName: "Muse (work)" })).toBe(
      "Muse (work)",
    );
    expect(providerWithoutConnectors({ driver: "codex" })).toBeNull();
    expect(providerWithoutConnectors(undefined)).toBeNull();
  });
});
