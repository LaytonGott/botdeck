import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { botDevices, type DeviceSource } from "./botDevices";

const local = EnvironmentId.make("local");
const studio = EnvironmentId.make("studio");
const vps = EnvironmentId.make("vps");

function source(overrides: Partial<DeviceSource> & Pick<DeviceSource, "environmentId">) {
  return {
    isPrimary: false,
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
          isPrimary: true,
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
      [source({ environmentId: local, isPrimary: true, savedLabel: "Local environment" })],
      local,
    );
    expect(device?.name).toBeNull();
  });

  it("lists the bot's machine first, then this computer, then linked machines by name", () => {
    const devices = botDevices(
      [
        source({ environmentId: vps, savedLabel: "vps", phase: "offline" }),
        source({ environmentId: local, isPrimary: true, runtimeLabel: "LAYTON-PC" }),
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
});
