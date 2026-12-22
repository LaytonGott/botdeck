import {
  AuthOrchestrationOperateScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  type AuthEnvironmentScope,
  DEFAULT_SERVER_SETTINGS,
  type ServerSettings,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../../test/render";
import { makeBot } from "../../testing/fixtures";
import { ConnectorsCard } from "./ConnectorsCard";

const SCREENSHOTS = "../../../../../../.t3/screenshots/bot-xk0y";

const state = vi.hoisted(() => ({
  settings: null as unknown,
  scopes: new Set<string>(),
  saved: [] as unknown[],
  model: null as unknown,
  providers: [] as unknown[],
  environments: [] as unknown[],
}));

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      settingsValueAtom: (() => Atom.make(state.settings)) as never,
      providersValueAtom: (() => Atom.make(state.providers)) as never,
    },
  };
});
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: (() => ({
    serverConfig: { environment: { capabilities: { projectSettingsOverrides: true } } },
  })) as never,
  useEnvironments: (() => ({ environments: state.environments })) as never,
}));
vi.mock(import("../../chat/useBotModel"), () => ({
  useBotModel: (() => state.model) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: ((_environmentId: unknown, scope: AuthEnvironmentScope) =>
    state.scopes.has(scope)) as never,
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => async (request: unknown) => {
    state.saved.push(request);
    return { _tag: "Success" };
  }) as never,
}));

const LINEAR = { type: "http", url: "https://mcp.linear.app/mcp", headers: [] } as const;
const PLAYWRIGHT = {
  enabled: true,
  transport: {
    type: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest"],
    env: [],
  },
} as const;

function setup(options: {
  ownServer: boolean;
  scripts?: boolean;
  scopes: AuthEnvironmentScope[];
  commandServer?: boolean;
}) {
  const bot = makeBot({ handle: "scout", name: "Scout", title: "Tracks down sources" });
  const own = {
    ...(options.ownServer ? { mcpServers: { linear: { enabled: true, transport: LINEAR } } } : {}),
    ...(options.scripts ? { defaultProjectScripts: [] } : {}),
  };
  state.settings = {
    ...DEFAULT_SERVER_SETTINGS,
    mcpServers: {
      github: {
        enabled: true,
        transport: { type: "http", url: "https://api.githubcopilot.com/mcp/", headers: [] },
      },
      ...(options.commandServer ? { playwright: PLAYWRIGHT } : {}),
    },
    projectSettingsOverrides: Object.keys(own).length > 0 ? { [bot.ref.projectId]: own } : {},
  } as ServerSettings;
  state.scopes = new Set(options.scopes);
  state.saved = [];
  return {
    bot,
    [Symbol.dispose]: () => {
      state.settings = null;
      state.scopes = new Set();
      state.saved = [];
      state.model = null;
      state.providers = [];
      state.environments = [];
    },
  };
}

function Stage({ bot }: { bot: Parameters<typeof ConnectorsCard>[0]["bot"] }) {
  return (
    <div className="w-[420px] bg-background p-6 text-foreground">
      <ConnectorsCard bot={bot} />
    </div>
  );
}

/** The card where the app shows it: the details panel at the right of a 1277 x 736 window. */
function PanelStage({ bot }: { bot: Parameters<typeof ConnectorsCard>[0]["bot"] }) {
  return (
    <div className="flex h-dvh w-full justify-end bg-background text-foreground">
      <div className="w-[346px] border-l border-border px-4 pt-2">
        <ConnectorsCard bot={bot} />
      </div>
    </div>
  );
}

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

describe("Connectors card", () => {
  it("locks every switch with a reason when the bot's own server needs providers:manage", async () => {
    using ctx = setup({ ownServer: true, scopes: [AuthSettingsWriteScope] });
    await page.viewport(800, 400);
    await using _screen = await render(<Stage bot={ctx.bot} />);

    for (const name of ["GitHub", "Linear"]) {
      await expect.element(page.getByRole("switch", { name: `Use ${name}` })).toBeDisabled();
    }
    const reasons = page.getByTestId("bot-connector-locked").elements();
    expect(reasons.map((reason) => reason.textContent)).toEqual([
      "This connection can't manage providers",
      "This connection can't manage providers",
    ]);
    await screenshotBothThemes("connectors-locked");
    expect(state.saved).toEqual([]);
  });

  it("locks the switches with a reason when the bot's scripts need orchestration:operate", async () => {
    using ctx = setup({ ownServer: false, scripts: true, scopes: [AuthSettingsWriteScope] });
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await expect.element(page.getByRole("switch", { name: "Use GitHub" })).toBeDisabled();
    await expect
      .element(page.getByTestId("bot-connector-locked"))
      .toHaveTextContent("This connection can't run project scripts");
  });

  it("saves the switch, carrying the bot's own server, when every scope is held", async () => {
    using ctx = setup({
      ownServer: true,
      scopes: [AuthSettingsWriteScope, AuthProvidersManageScope, AuthOrchestrationOperateScope],
    });
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await expect.element(page.getByTestId("bot-connector-locked")).not.toBeInTheDocument();
    await page.getByRole("switch", { name: "Use GitHub" }).click();
    await expect.poll(() => state.saved.length).toBe(1);
    expect(state.saved[0]).toEqual({
      environmentId: ctx.bot.ref.environmentId,
      input: {
        patch: {
          projectSettingsOverrides: {
            [ctx.bot.ref.projectId]: {
              mcpServers: {
                github: { enabled: false },
                linear: { enabled: true, transport: LINEAR },
              },
            },
          },
        },
      },
    });
  });

  it("saves with settings:write alone when the bot has no server or scripts of its own", async () => {
    using ctx = setup({ ownServer: false, scopes: [AuthSettingsWriteScope] });
    await using _screen = await render(<Stage bot={ctx.bot} />);

    await page.getByRole("switch", { name: "Use GitHub" }).click();
    await expect.poll(() => state.saved.length).toBe(1);
    await expect.element(page.getByTestId("bot-connector-locked")).not.toBeInTheDocument();
  });

  it("names each connector by where it runs and keeps the full command in a tooltip", async () => {
    using ctx = setup({
      ownServer: false,
      commandServer: true,
      scopes: [AuthSettingsWriteScope, AuthProvidersManageScope, AuthOrchestrationOperateScope],
    });
    await page.viewport(1277, 736);
    await using screen = await render(<PanelStage bot={ctx.bot} />);

    const kinds = page.getByTestId("bot-connector-kind").elements();
    expect(kinds.map((kind) => kind.textContent)).toEqual(["Online app", "Runs on this computer"]);
    await expect.element(screen.getByText("npx -y @playwright/mcp@latest")).not.toBeInTheDocument();
    await expect
      .element(screen.getByText("https://api.githubcopilot.com/mcp/"))
      .not.toBeInTheDocument();
    await screenshotBothThemes("connectors-1277");

    await page.getByTestId("bot-connector-kind").nth(1).hover();
    await expect.element(page.getByText("npx -y @playwright/mcp@latest")).toBeVisible();
    await screenshotBothThemes("connectors-tooltip-1277");
  });

  it("names the bot's machine for a command connector when the bot runs on another computer", async () => {
    using ctx = setup({ ownServer: false, commandServer: true, scopes: [AuthSettingsWriteScope] });
    state.environments = [
      {
        environmentId: ctx.bot.ref.environmentId,
        entry: { target: { _tag: "RelayConnectionTarget" } },
        serverConfig: { environment: { label: "Studio", platform: { machine: "desktop" } } },
        label: "Studio",
        connection: { phase: "connected" },
      },
    ];
    await using _screen = await render(<Stage bot={ctx.bot} />);

    const kinds = page.getByTestId("bot-connector-kind").elements();
    expect(kinds.map((kind) => kind.textContent)).toEqual(["Online app", "Runs on Studio"]);
  });

  it("keeps the saved switches but says they don't apply when the bot runs on Pi", async () => {
    using ctx = setup({ ownServer: false, scopes: [AuthSettingsWriteScope] });
    state.model = { instanceId: "pi", model: "pi-default" };
    state.providers = [{ instanceId: "pi", driver: "pi" }];
    await page.viewport(1277, 736);
    await using screen = await render(<PanelStage bot={ctx.bot} />);

    await expect
      .element(screen.getByTestId("bot-connectors-provider-note"))
      .toHaveTextContent(
        "Pi doesn't use connectors yet, so these don't reach this bot. The switches stay saved for when it does.",
      );
    await expect.element(screen.getByRole("switch", { name: "Use GitHub" })).toBeChecked();
    await expect
      .element(screen.getByText("Your own connectors are also used by this bot."))
      .not.toBeInTheDocument();
    await screenshotBothThemes("connectors-pi-1277");
  });

  it("names Muse Code by its display name and leaves the note out for providers that get connectors", async () => {
    using ctx = setup({ ownServer: false, scopes: [AuthSettingsWriteScope] });
    state.model = { instanceId: "muse-work", model: "muse-1" };
    state.providers = [
      { instanceId: "muse-work", driver: "muse", displayName: "Muse Code (work)" },
      { instanceId: "codex", driver: "codex" },
    ];
    {
      await using screen = await render(<Stage bot={ctx.bot} />);
      await expect
        .element(screen.getByTestId("bot-connectors-provider-note"))
        .toHaveTextContent(
          "Muse Code (work) doesn't use connectors yet, so these don't reach this bot. The switches stay saved for when it does.",
        );
    }
    state.model = { instanceId: "codex", model: "gpt-test" };
    await using screen = await render(<Stage bot={ctx.bot} />);
    await expect
      .element(screen.getByTestId("bot-connectors-provider-note"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText("Your own connectors are also used by this bot."))
      .toBeVisible();
  });

  it("opens Link apps on steps that say how to add one", async () => {
    using ctx = setup({ ownServer: false, scopes: [AuthSettingsWriteScope] });
    await page.viewport(1277, 736);
    await using screen = await render(<PanelStage bot={ctx.bot} />);

    await screen.getByRole("button", { name: "Link apps" }).click();
    const popover = page.getByRole("dialog", { name: "Link apps" });
    await expect.element(popover).toBeVisible();
    const steps = popover.getByRole("listitem").elements();
    expect(steps.map((step) => step.textContent)).toEqual([
      "Open a chat with any bot.",
      'Ask it to link the app, for example: "Link my GitHub."',
      "If the app needs a key, paste it into the private card the bot opens.",
    ]);
    await vi.waitFor(() => expect(getComputedStyle(popover.element()).opacity).toBe("1"));
    await screenshotBothThemes("connect-apps-1277");
  });
});
