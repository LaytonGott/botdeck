import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { botsRefreshTargets } from "./botsRefreshTargets";

const home = EnvironmentId.make("home");
const work = EnvironmentId.make("work");
const laptop = EnvironmentId.make("laptop");

describe("botsRefreshTargets", () => {
  it("reconnects every enabled computer that isn't connected", () => {
    expect(
      botsRefreshTargets([
        { environmentId: home, isEnabled: true, connectionState: "offline" },
        { environmentId: work, isEnabled: true, connectionState: "error" },
        { environmentId: laptop, isEnabled: true, connectionState: "connected" },
      ]),
    ).toEqual([home, work]);
  });

  it("never lists a disabled computer beside enabled ones", () => {
    expect(
      botsRefreshTargets([
        { environmentId: home, isEnabled: false, connectionState: "available" },
        { environmentId: work, isEnabled: true, connectionState: "reconnecting" },
      ]),
    ).toEqual([work]);
  });

  it("never falls back to disabled computers when no enabled one needs a reconnect", () => {
    expect(
      botsRefreshTargets([
        { environmentId: home, isEnabled: false, connectionState: "offline" },
        { environmentId: work, isEnabled: true, connectionState: "connected" },
      ]),
    ).toEqual([]);
  });

  it("is empty when every computer is disabled", () => {
    expect(
      botsRefreshTargets([
        { environmentId: home, isEnabled: false, connectionState: "available" },
        { environmentId: work, isEnabled: false, connectionState: "error" },
      ]),
    ).toEqual([]);
  });
});
