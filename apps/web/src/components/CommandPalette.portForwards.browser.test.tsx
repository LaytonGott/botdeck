import { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { openCommandPalette } from "../commandPaletteBus";
import { useCommandPaletteStore } from "../commandPaletteStore";
import { CommandPalette } from "./CommandPalette";

const REMOTE = vi.hoisted(() => ({
  environmentId: "remote-box" as EnvironmentId,
  label: "Remote box",
  connection: { phase: "connected" as const },
  entry: { target: { _tag: "RemoteConnectionTarget" } },
  serverConfig: { environment: { platform: { os: "linux" }, capabilities: {} } },
}));

vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({ environments: [REMOTE] })) as never,
}));
vi.mock(import("../state/portForwards"), async (original) => {
  const remote = Atom.make(["remote" as const]);
  return {
    ...(await original()),
    canForwardPorts: ((environment: { environmentId: EnvironmentId }) =>
      environment.environmentId === REMOTE.environmentId) as never,
    forwardLocalitiesAtom: (() => remote) as never,
  };
});
vi.mock(import("../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentsWithScope: (() => new Set([REMOTE.environmentId])) as never,
}));

describe("CommandPalette port forwards", () => {
  it("opens Forwarded ports for an environment whose ports can be forwarded", async () => {
    useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);

    openCommandPalette({});
    await userEvent.click(page.getByRole("option", { name: /^Forwarded ports/ }));

    await expect.element(page.getByPlaceholder("Search...")).toHaveFocus();
    await expect.element(page.getByText("Type a port number to forward it")).toBeVisible();
  });
});
