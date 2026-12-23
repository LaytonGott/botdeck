import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const fakes = vi.hoisted(() => ({ navigate: vi.fn(), providers: null as unknown }));

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => fakes.navigate) as never,
}));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => fakes.providers) as never,
    },
  };
});

import { ConnectProviderHint } from "./ConnectProviderHint";

const environmentId = EnvironmentId.make("this-pc");
const claude: ServerProvider = {
  instanceId: ProviderInstanceId.make("claudeAgent"),
  driver: ProviderDriverKind.make("claudeAgent"),
  enabled: true,
  installed: false,
  version: null,
  status: "error",
  auth: { status: "unknown" },
  checkedAt: "2026-01-01T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
};
const provide = (providers: ReadonlyArray<ServerProvider> | null) => {
  fakes.navigate.mockReset();
  fakes.providers = Atom.make(providers).pipe(Atom.keepAlive);
};

it("opens agent setup for the bot's computer when no provider is connected", async () => {
  // Antigravity looks like it is still being checked for as long as it is not installed.
  const antigravity = ProviderDriverKind.make("antigravity");
  provide([claude, { ...claude, driver: antigravity, status: "warning" }]);
  await using _screen = await render(<ConnectProviderHint environmentId={environmentId} />);
  await userEvent.click(page.getByRole("button", { name: "Connect" }));
  expect(fakes.navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/welcome",
    hash: "agents:this-pc",
  });
});

it("stays hidden until the first provider check is done", async () => {
  provide([{ ...claude, status: "warning" }]);
  await using _checking = await render(<ConnectProviderHint environmentId={environmentId} />);
  await expect.element(page.getByRole("button", { name: "Connect" })).not.toBeInTheDocument();
});
