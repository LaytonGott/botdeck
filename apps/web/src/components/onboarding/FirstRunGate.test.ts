import { describe, expect, it } from "vite-plus/test";

import { firstRunWizardOwnsRoute } from "./FirstRunGate";

describe("firstRunWizardOwnsRoute", () => {
  it("opens setup from home and from Bots, where home lands", () => {
    expect(firstRunWizardOwnsRoute("/")).toBe(true);
    expect(firstRunWizardOwnsRoute("/bots")).toBe(true);
  });

  it("leaves direct links to one bot, Settings and other pages as asked", () => {
    for (const pathname of ["/bots/environment-one/project-one", "/settings/general", "/usage"]) {
      expect(firstRunWizardOwnsRoute(pathname)).toBe(false);
    }
  });
});
