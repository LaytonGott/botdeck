import { describe, expect, it, vi } from "vite-plus/test";

import { isBotsPathname, openBotsCommandItem } from "./botsCommand";

describe("isBotsPathname", () => {
  it("matches the Bots screen and its bot routes only", () => {
    expect(
      ["/bots", "/bots/env/project", "/botsy", "/", "/settings/bots"].map(isBotsPathname),
    ).toEqual([true, true, false, false, false]);
  });
});

describe("openBotsCommandItem", () => {
  it("is a searchable palette action that opens Bots when run", async () => {
    const openBots = vi.fn(async () => undefined);
    const item = openBotsCommandItem({ title: "Open Bots", icon: null, openBots });

    expect(item).toMatchObject({ kind: "action", value: "action:bots", title: "Open Bots" });
    expect(item.searchTerms).toEqual(expect.arrayContaining(["bots", "agents", "roster"]));
    await item.run();
    expect(openBots).toHaveBeenCalledOnce();
  });
});
