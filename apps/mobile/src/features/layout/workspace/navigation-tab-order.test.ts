import { describe, expect, it } from "vite-plus/test";
import {
  NAVIGATION_TAB_LABELS,
  NAVIGATION_TAB_ORDER,
  navigationCustomizationAvailable,
  moveNavigationTab,
  overflowNavigationTabs,
  enabledNavigationTabs,
  sharedSlotAbsentee,
  toggleNavigationTabVisibility,
  resolveSelectedNavigationTab,
  resolveNavigationTabOrder,
  selectedNavigationTab,
  visibleNavigationTabs,
} from "./navigation-tab-order";
import { resolveWorkspaceTabOrder, workspaceUsesColumns } from "./workspace-tabs-state";

describe("navigation tab order", () => {
  it("lists Bots first and Usage second, with T3's lists left out of the bar", () => {
    expect(NAVIGATION_TAB_ORDER).toEqual(["bots", "usage"]);
    expect(NAVIGATION_TAB_LABELS.bots).toBeDefined();
    expect(workspaceUsesColumns("bots", false)).toBe(true);
  });

  it("resolves an order saved before Bots to Bots and Usage, without customization", () => {
    const saved = ["threads", "pullRequests", "issues", "usage"];
    expect(navigationCustomizationAvailable()).toBe(false);
    expect(resolveWorkspaceTabOrder(saved)).toEqual(["bots", "usage"]);
    expect(enabledNavigationTabs(resolveWorkspaceTabOrder(saved), ["issues"])).toEqual([
      "bots",
      "usage",
    ]);
  });

  it("enables customization only above four registered sections, excluding Settings", () => {
    expect(navigationCustomizationAvailable()).toBe(false);
    expect(navigationCustomizationAvailable(3)).toBe(false);
    expect(navigationCustomizationAvailable(4)).toBe(false);
    expect(navigationCustomizationAvailable(5)).toBe(true);
    expect(navigationCustomizationAvailable(6)).toBe(true);
  });

  it("fills missing sections and drops removed placeholders, duplicates, and Settings", () => {
    expect(
      resolveNavigationTabOrder(["usage", "home", "inbox", "settings", "usage", null]),
    ).toEqual(["usage", "bots"]);
    expect(resolveNavigationTabOrder()).toEqual(NAVIGATION_TAB_ORDER);
  });

  it("gives the shared slot to the open list, or else the one opened last", () => {
    expect(sharedSlotAbsentee("issues", "pullRequests")).toBe("pullRequests");
    expect(sharedSlotAbsentee("pullRequests", "issues")).toBe("issues");
    expect(sharedSlotAbsentee("threads", "issues")).toBe("pullRequests");
    expect(sharedSlotAbsentee("usage", undefined)).toBe("issues");
  });

  it("moves a section without changing the relative order of the others", () => {
    for (const tab of NAVIGATION_TAB_ORDER) {
      for (let position = 0; position < NAVIGATION_TAB_ORDER.length; position++) {
        const order = moveNavigationTab(NAVIGATION_TAB_ORDER, tab, position);
        expect(order[position]).toBe(tab);
        expect(order.filter((other) => other !== tab)).toEqual(
          NAVIGATION_TAB_ORDER.filter((other) => other !== tab),
        );
      }
    }
  });

  it("shows every real section without overflow and keeps Settings selected during editing", () => {
    // Pull requests and issues share a place, so the bar is always given one of them as hidden.
    const absent = ["issues"];
    expect(visibleNavigationTabs(undefined, absent)).toEqual(NAVIGATION_TAB_ORDER);
    expect(overflowNavigationTabs(undefined, absent)).toEqual([]);
    expect(selectedNavigationTab(undefined, "bots", true)).toBe("settings");
    expect(selectedNavigationTab(undefined, "usage", false, absent)).toBe("usage");
    expect(selectedNavigationTab(undefined, "usage", false, absent, 1)).toBe("settings");
  });

  it("removes hidden sections from navigation and restores their saved positions", () => {
    const order = moveNavigationTab(undefined, "usage", 0);
    const hidden = toggleNavigationTabVisibility([], "usage");
    expect(enabledNavigationTabs(order, hidden)).toEqual(["bots"]);
    expect(toggleNavigationTabVisibility(hidden, "usage")).toEqual([]);
    expect(visibleNavigationTabs(order, [], 5)).toEqual(order);
    expect(enabledNavigationTabs(undefined, ["home", "inbox", "settings"])).toEqual(
      NAVIGATION_TAB_ORDER,
    );
  });

  it("falls back when the selected section is hidden, including when all are hidden", () => {
    expect(resolveSelectedNavigationTab(undefined, ["bots"], "bots")).toBe("usage");
    expect(resolveSelectedNavigationTab(undefined, ["bots"], "usage")).toBe("usage");
    expect(resolveSelectedNavigationTab(undefined, NAVIGATION_TAB_ORDER, "bots")).toBeUndefined();
  });

  it("moves a selection off T3's unlisted lists onto Bots", () => {
    for (const tab of ["threads", "pullRequests", "issues", "workflows"] as const) {
      expect(resolveSelectedNavigationTab(undefined, [], tab)).toBe("bots");
    }
  });
});
