import {
  DEFAULT_SERVER_SETTINGS,
  type McpServerConfig,
  ProjectId,
  type ProjectSettingsOverrides,
  type ServerSettings,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { botConnectors, withBotConnectorSwitched } from "./botConnectors";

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
