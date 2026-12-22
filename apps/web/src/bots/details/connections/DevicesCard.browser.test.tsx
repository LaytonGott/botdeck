import { PrimaryConnectionTarget, RelayConnectionTarget } from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../../test/render";
import { makeBot } from "../../testing/fixtures";
import { BotDevicesPage } from "./DevicesCard";

const SCREENSHOTS = "../../../../../../.t3/screenshots/bot-xk0y";

const state = vi.hoisted(() => ({ environments: [] as unknown[] }));

vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({ environments: state.environments })) as never,
}));

const bot = makeBot({ handle: "scout", name: "Scout", title: "Tracks down sources" });
const vps = EnvironmentId.make("vps");

function primaryAt(httpBaseUrl: string, name: string) {
  return {
    environmentId: bot.ref.environmentId,
    label: "Local",
    entry: {
      target: new PrimaryConnectionTarget({
        environmentId: bot.ref.environmentId,
        label: "Local",
        httpBaseUrl,
        wsBaseUrl: httpBaseUrl.replace(/^http/, "ws"),
      }),
    },
    serverConfig: { environment: { label: name, platform: { machine: "desktop" } } },
    connection: { phase: "connected" },
  };
}

const linkedVps = {
  environmentId: vps,
  label: "vps",
  entry: { target: new RelayConnectionTarget({ environmentId: vps, label: "vps" }) },
  serverConfig: null,
  connection: { phase: "disconnected" },
};

function Stage() {
  return (
    <div className="flex h-dvh w-full justify-end bg-background text-foreground">
      <div className="w-[346px] border-l border-border px-4 pt-4">
        <BotDevicesPage bot={bot} onBack={() => {}} />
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

function rowTexts() {
  return page
    .getByTestId("bot-device-row")
    .elements()
    .map((row) => row.textContent);
}

describe("Devices card", () => {
  it("shows a server opened from another computer by its name and connection, not This computer", async () => {
    state.environments = [primaryAt("http://100.64.0.7:3773", "LAYTON-PC"), linkedVps];
    await page.viewport(1277, 736);
    await using screen = await render(<Stage />);

    await expect.element(screen.getByText("LAYTON-PC")).toBeVisible();
    expect(rowTexts()).toEqual(["LAYTON-PCConnectedRuns here", "vpsNot connected"]);
    await expect.element(screen.getByText("This computer")).not.toBeInTheDocument();
    await screenshotBothThemes("devices-remote-1277");
  });

  it("keeps This computer for a server on a loopback host", async () => {
    state.environments = [primaryAt("http://localhost:3773", "LAYTON-PC"), linkedVps];
    await page.viewport(1277, 736);
    await using screen = await render(<Stage />);

    await expect.element(screen.getByText("LAYTON-PC")).toBeVisible();
    expect(rowTexts()).toEqual(["LAYTON-PCThis computerRuns here", "vpsNot connected"]);
    await screenshotBothThemes("devices-local-1277");
  });
});
