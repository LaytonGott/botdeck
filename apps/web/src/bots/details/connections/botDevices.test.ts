import {
  BearerConnectionTarget,
  PrimaryConnectionTarget,
  RelayConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { botDevices, type DeviceSource, isLocalTarget, targetAddress } from "./botDevices";

const local = EnvironmentId.make("local");
const studio = EnvironmentId.make("studio");
const vps = EnvironmentId.make("vps");

function source(overrides: Partial<DeviceSource> & Pick<DeviceSource, "environmentId">) {
  return {
    isLocal: false,
    address: null,
    runtimeLabel: null,
    savedLabel: null,
    machine: "server",
    phase: "connected",
    ...overrides,
  } satisfies DeviceSource;
}

describe("botDevices", () => {
  it("shows this computer by its machine name, where the bot runs", () => {
    const devices = botDevices(
      [
        source({
          environmentId: local,
          isLocal: true,
          runtimeLabel: "LAYTON-PC",
          savedLabel: "Local",
          machine: "desktop",
        }),
      ],
      local,
    );
    expect(devices).toEqual([
      {
        environmentId: local,
        name: "LAYTON-PC",
        machine: "desktop",
        status: "this-computer",
        runsHere: true,
      },
    ]);
  });

  it("leaves a generic local name out so the card says This computer", () => {
    const [device] = botDevices(
      [source({ environmentId: local, isLocal: true, savedLabel: "Local environment" })],
      local,
    );
    expect(device?.name).toBeNull();
  });

  it("lists the bot's machine first, then this computer, then linked machines by name", () => {
    const devices = botDevices(
      [
        source({ environmentId: vps, savedLabel: "vps", phase: "offline" }),
        source({ environmentId: local, isLocal: true, runtimeLabel: "LAYTON-PC" }),
        source({ environmentId: studio, runtimeLabel: "Studio", phase: "reconnecting" }),
      ],
      studio,
    );
    expect(devices.map(({ name, status, runsHere }) => ({ name, status, runsHere }))).toEqual([
      { name: "Studio", status: "connecting", runsHere: true },
      { name: "LAYTON-PC", status: "this-computer", runsHere: false },
      { name: "vps", status: "offline", runsHere: false },
    ]);
  });

  it("names a linked machine with no label by its id and reads any unreachable phase as offline", () => {
    const devices = botDevices(
      [
        source({ environmentId: vps, phase: "error" }),
        source({ environmentId: studio, savedLabel: "  ", phase: "available" }),
      ],
      local,
    );
    expect(devices.map(({ name, status }) => ({ name, status }))).toEqual([
      { name: "studio", status: "offline" },
      { name: "vps", status: "offline" },
    ]);
  });

  it("shows a primary server opened from another computer by its address and connection", () => {
    const devices = botDevices(
      [
        source({
          environmentId: local,
          isLocal: false,
          address: "100.64.0.7",
          savedLabel: "Local",
          phase: "connected",
        }),
      ],
      local,
    );
    expect(devices).toEqual([
      {
        environmentId: local,
        name: "100.64.0.7",
        machine: "server",
        status: "online",
        runsHere: true,
      },
    ]);
  });
});

function primary(httpBaseUrl: string) {
  return new PrimaryConnectionTarget({
    environmentId: local,
    label: "Local",
    httpBaseUrl,
    wsBaseUrl: httpBaseUrl.replace(/^http/, "ws"),
  });
}

describe("isLocalTarget", () => {
  it("treats a primary server on a loopback host as this computer", () => {
    for (const url of ["http://localhost:3773", "http://127.0.0.1:3773", "http://[::1]:3773"]) {
      expect(isLocalTarget(primary(url), false)).toBe(true);
    }
  });

  it("treats a primary server reached by another computer's address as remote in the browser", () => {
    const target = primary("http://100.64.0.7:3773");
    expect(isLocalTarget(target, false)).toBe(false);
    expect(targetAddress(target)).toBe("100.64.0.7");
  });

  it("treats the desktop app's own servers as this computer and other links as remote", () => {
    expect(isLocalTarget(primary("http://100.64.0.7:3773"), true)).toBe(true);
    const desktopLocal = new BearerConnectionTarget({
      environmentId: studio,
      label: "WSL",
      connectionId: "local:wsl-ubuntu",
    });
    expect(isLocalTarget(desktopLocal, true)).toBe(true);
    const paired = new BearerConnectionTarget({
      environmentId: vps,
      label: "vps",
      connectionId: "paired-1",
    });
    expect(isLocalTarget(paired, true)).toBe(false);
    expect(
      isLocalTarget(new RelayConnectionTarget({ environmentId: vps, label: "vps" }), true),
    ).toBe(false);
    expect(targetAddress(paired)).toBeNull();
  });
});
