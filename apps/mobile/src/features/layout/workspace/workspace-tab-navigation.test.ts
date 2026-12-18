import * as NodeModule from "node:module";
import { describe, expect, it } from "vite-plus/test";

import { restoreSettingsLinkState, settingsLinkAction } from "../../settings/settings-navigation";
import { workspaceDetailLinkAction, workspaceDetailRouter } from "./workspace-detail-selection";
import {
  androidListTabNavigationState,
  sessionChatSelections,
  workspaceSelectionsIn,
  workspaceTabColumns,
  workspaceTabNavigationState,
  workspaceTabOpenedBy,
  workspaceTabPage,
} from "./workspace-tab-navigation";
import { settingsOpenIn } from "../../settings/settings-navigation";
import {
  initialWorkspaceTabsState,
  workspaceBackTab,
  workspaceTabComposes,
  workspaceTabsReducer,
} from "./workspace-tabs-state";

const home = { key: "home", name: "Home" };
const thread = {
  key: "thread",
  name: "Thread",
  params: { environmentId: "env", threadId: "thread-a" },
};
const pullRequest = {
  key: "pr",
  name: "PullRequest",
  params: { environmentId: "env", projectId: "project", repository: "o/r", number: 7 },
};
const settings = { key: "settings", name: "Settings" };
const requireFromNative = NodeModule.createRequire(
  NodeModule.createRequire(import.meta.url).resolve("@react-navigation/native/package.json"),
);
const { getStateFromPath } = requireFromNative("@react-navigation/core") as {
  readonly getStateFromPath: typeof import("@react-navigation/native").getStateFromPath;
};
const { StackRouter } = NodeModule.createRequire(
  requireFromNative.resolve("@react-navigation/core/package.json"),
)("@react-navigation/routers") as {
  readonly StackRouter: typeof import("@react-navigation/native").StackRouter;
};
const available = { thread: () => true, pullRequest: () => true, issue: () => true };
const names = (state: { routes: readonly { name: string }[] }) =>
  state.routes.map((route) => route.name);

describe("workspace tab selections", () => {
  it("remembers the chat, pull request and Settings page each tab showed", () => {
    const afterThread = workspaceSelectionsIn([home, thread], {});
    const afterPullRequest = workspaceSelectionsIn([home, pullRequest], afterThread);
    expect(afterPullRequest).toMatchObject({
      threads: thread.params,
      pullRequests: pullRequest.params,
    });
    const afterSettings = workspaceSelectionsIn(
      [home, settings, { key: "appearance", name: "SettingsAppearance" }],
      afterPullRequest,
    );
    expect(afterSettings.settings).toBe("SettingsAppearance");
    expect(workspaceSelectionsIn([home, thread], afterSettings)).toBe(afterSettings);
  });

  it("doesn't remember pages a Settings row doesn't open", () => {
    for (const name of ["SettingsEnvironmentNew", "SettingsProjectOverview", "SettingsAuth"]) {
      expect(workspaceSelectionsIn([home, settings, { key: name, name }], {}).settings).toBe(
        undefined,
      );
    }
  });
});

describe("opening a workspace tab", () => {
  const columns = { columns: true, check: available };

  it("opens Android Settings beside its default page only in a wide window", () => {
    const open = (wide: boolean) =>
      workspaceTabNavigationState(
        { routes: [home, thread] },
        "settings",
        {},
        {
          columns: workspaceTabColumns("android", "settings", wide),
          check: available,
        },
      );
    expect(names(open(false))).toEqual(["Home", "Settings"]);
    expect(names(open(true))).toEqual(["Home", "Settings", "SettingsEnvironments"]);
  });

  it("keeps Android list tabs and iOS remembered-detail navigation unchanged", () => {
    const open = (platform: string) =>
      workspaceTabNavigationState(
        { routes: [home, thread] },
        "threads",
        { threads: thread.params },
        {
          columns: workspaceTabColumns(platform, "threads", true),
          check: available,
        },
      );
    expect(names(open("android"))).toEqual(["Home"]);
    expect(names(open("ios"))).toEqual(["Home", "Thread"]);
  });

  it("opens the remembered page beside the list with columns, and the list without", () => {
    const state = { routes: [home, thread] };
    const selections = { threads: thread.params, pullRequests: pullRequest.params };
    expect(names(workspaceTabNavigationState(state, "pullRequests", selections, columns))).toEqual([
      "Home",
      "PullRequest",
    ]);
    expect(
      names(
        workspaceTabNavigationState(state, "pullRequests", selections, {
          columns: false,
          check: available,
        }),
      ),
    ).toEqual(["Home"]);
    expect(names(workspaceTabNavigationState(state, "settings", {}, columns))).toEqual([
      "Home",
      "Settings",
      "SettingsEnvironments",
    ]);
    expect(
      names(
        workspaceTabNavigationState(state, "settings", { settings: "SettingsMicrophone" }, columns),
      ),
    ).toEqual(["Home", "Settings", "SettingsVoice"]);
    // A hidden tab renders its page under the key that opening the tab later uses.
    for (const tab of ["pullRequests", "settings"] as const) {
      expect(workspaceTabNavigationState(state, tab, selections, columns).routes.at(-1)?.key).toBe(
        workspaceTabPage(state, tab, selections, columns)?.key,
      );
    }
  });

  it("reopens the last chat beside the Bots roster, as Threads would", () => {
    const state = { routes: [home] };
    const selections = { threads: thread.params, pullRequests: pullRequest.params };
    const bots = workspaceTabNavigationState(state, "bots", selections, columns);
    expect(names(bots)).toEqual(["Home", "Thread"]);
    expect(bots.routes.at(-1)).toMatchObject({ params: thread.params });
    expect(bots.routes.at(-1)?.key).toBe(
      workspaceTabNavigationState(state, "threads", selections, columns).routes.at(-1)?.key,
    );
    expect(
      names(
        workspaceTabNavigationState(state, "bots", selections, {
          columns: false,
          check: available,
        }),
      ),
    ).toEqual(["Home"]);
    expect(
      names(
        workspaceTabNavigationState(state, "bots", selections, {
          columns: true,
          check: { ...available, thread: () => false },
        }),
      ),
    ).toEqual(["Home"]);
  });

  it("keeps the route that is already open, so re-selecting a tab doesn't rebuild it", () => {
    const next = workspaceTabNavigationState(
      { routes: [home, thread] },
      "threads",
      { threads: thread.params },
      columns,
    );
    expect(next.routes.map((route) => route.key)).toEqual(["home", "thread"]);
  });

  it("reopens a tab's page under the key it had, so its kept screen is reused", () => {
    const columnsAvailable = { columns: true, check: available };
    let selections = workspaceSelectionsIn([home, thread], {});
    const away = workspaceTabNavigationState(
      { routes: [home, thread] },
      "pullRequests",
      selections,
      {
        columns: false,
        check: available,
      },
    );
    selections = workspaceSelectionsIn(away.routes, selections);
    const back = workspaceTabNavigationState(away, "threads", selections, columnsAvailable);
    expect(back.routes.at(-1)).toMatchObject({ key: "thread", params: thread.params });
  });

  it("reopens a draft the tab showed after its last chat, until another chat opens", () => {
    const columns = { columns: true, check: available };
    const draft = { key: "draft", name: "Thread", params: { draft: { requestId: "r" } } };
    const withDraft = workspaceSelectionsIn(
      [home, draft],
      workspaceSelectionsIn([home, thread], {}),
    );
    const back = workspaceTabNavigationState(
      { routes: [home, settings] },
      "threads",
      withDraft,
      columns,
    );
    expect(back.routes.at(-1)).toEqual(draft);
    const afterChat = workspaceSelectionsIn([home, thread], withDraft);
    const again = workspaceTabNavigationState(
      { routes: [home, settings] },
      "threads",
      afterChat,
      columns,
    );
    expect(again.routes.at(-1)).toMatchObject({ key: "thread", params: thread.params });
  });

  it("falls back to the list for a chat that no longer exists, or an unknown Settings page", () => {
    const missing = { thread: () => false, pullRequest: () => true, issue: () => true };
    expect(
      names(
        workspaceTabNavigationState(
          { routes: [home] },
          "threads",
          { threads: thread.params },
          {
            columns: true,
            check: missing,
          },
        ),
      ),
    ).toEqual(["Home"]);
    expect(
      names(
        workspaceTabNavigationState(
          { routes: [home] },
          "settings",
          { settings: "SettingsGone" },
          columns,
        ),
      ),
    ).toEqual(["Home", "Settings", "SettingsEnvironments"]);
  });

  it("keeps an open sheet on top", () => {
    const sheet = { key: "sheet", name: "ConnectOnboarding" };
    const next = workspaceTabNavigationState(
      { routes: [home] },
      "threads",
      { threads: thread.params },
      {
        ...columns,
        overlays: [sheet],
      },
    );
    expect(names(next)).toEqual(["Home", "Thread", "ConnectOnboarding"]);
    expect(next.index).toBe(2);
  });
});

describe("Settings links", () => {
  it("puts the Settings list under a linked page, and a page beside a bare link with columns", () => {
    const linked = restoreSettingsLinkState(
      { routes: [{ name: "Home" }, { name: "SettingsKeyboard" }] },
      undefined,
    );
    expect(names(linked!)).toEqual(["Home", "Settings", "SettingsKeyboard"]);
    const bare = { routes: [{ name: "Home" }, { name: "Settings" }] };
    expect(names(restoreSettingsLinkState(bare, "SettingsAppearance")!)).toEqual([
      "Home",
      "Settings",
      "SettingsAppearance",
    ]);
    expect(restoreSettingsLinkState(bare, undefined)).toBe(bare);
  });

  it("opens a link sent to the running app on the Settings tab, as its button does", () => {
    const screens = {
      Home: "",
      Settings: "settings",
      SettingsAbout: "settings/about",
      SettingsAppearance: "settings/appearance",
    };
    const router = StackRouter({});
    const options = { routeNames: Object.keys(screens), routeParamList: {}, routeGetIdList: {} };
    const open = router.getRehydratedState(
      { index: 2, routes: [{ name: "Home" }, { name: "Settings" }, { name: "SettingsAbout" }] },
      options,
    );
    const follow = (path: string) => {
      const link = getStateFromPath(path, { initialRouteName: "Home", screens })!;
      const action = settingsLinkAction(link, open)!;
      return router.getStateForAction(open, action, options)!;
    };

    expect(names(follow("settings"))).toEqual(["Home", "Settings"]);
    const appearance = follow("settings/appearance");
    expect(names(appearance)).toEqual(["Home", "Settings", "SettingsAppearance"]);
    expect(appearance.routes[1]!.key).toBe(open.routes[1]!.key);
  });

  it("opens the sign-in link as a modal over the workspace", () => {
    const state = { routes: [{ name: "Home" }, { name: "SettingsAuth" }] };
    expect(restoreSettingsLinkState(state, "SettingsAppearance")).toBe(state);
  });
});

describe("a chat coming into view", () => {
  const screens = { Home: "", Thread: "threads/:environmentId/:threadId", Usage: "usage" };
  const base = StackRouter({});
  const router = { ...base, ...workspaceDetailRouter(base) };
  const options = { routeNames: Object.keys(screens), routeParamList: {}, routeGetIdList: {} };
  type RouterAction = Parameters<typeof base.getStateForAction>[1];
  type State = ReturnType<typeof base.getInitialState>;
  const follow = (state: State, path: string) => {
    const link = getStateFromPath(path, { initialRouteName: "Home", screens })!;
    const action = workspaceDetailLinkAction(link)!;
    return router.getStateForAction(state, action as unknown as RouterAction, options) as State;
  };

  it("selects Bots when a warm link opens a chat while Usage is open", () => {
    // Opening Usage left the workspace on Home alone.
    const onUsage = router.getRehydratedState({ index: 0, routes: [{ name: "Home" }] }, options);
    const tabs = workspaceTabsReducer(initialWorkspaceTabsState(), {
      type: "select",
      tab: "usage",
    });
    const linked = follow(onUsage, "threads/env/thread-b");
    expect(names(linked)).toEqual(["Home", "Thread"]);

    const opened = workspaceTabOpenedBy(onUsage.routes, linked.routes);
    expect(opened).toBe("bots");
    expect(workspaceTabsReducer(tabs, { type: "select", tab: opened! }).selectedTab).toBe("bots");

    // A link to another chat reuses the open chat's route, and still counts as a new chat.
    const other = follow(linked, "threads/env/thread-c");
    expect(other.routes[1]!.key).toBe(linked.routes[1]!.key);
    expect(workspaceTabOpenedBy(linked.routes, other.routes)).toBe("bots");
  });

  it("selects nothing when no new chat comes into view", () => {
    expect(workspaceTabOpenedBy([home, thread], [home])).toBeUndefined();
    expect(workspaceTabOpenedBy([home, thread], [home, thread])).toBeUndefined();
    expect(workspaceTabOpenedBy([home], [home, pullRequest])).toBeUndefined();
  });
});

describe("pressing an Android tab", () => {
  const otherThread = {
    key: "thread-b",
    name: "Thread",
    params: { environmentId: "env", threadId: "thread-b" },
  };

  it("reopens the session's chat beside the Bots roster, including on the way back from Home", () => {
    // Android remembers only the chat, and keeps it after the chat leaves the screen.
    const afterChat = sessionChatSelections(
      workspaceSelectionsIn([home, settings, { key: "a", name: "SettingsAppearance" }, thread], {}),
    );
    expect(afterChat).toEqual({ threads: { ...thread.params, key: thread.key } });
    const afterHome = sessionChatSelections(workspaceSelectionsIn([home], afterChat));
    expect(afterHome).toEqual(afterChat);

    const wide = { columns: true, check: available };
    const reopened = androidListTabNavigationState({ routes: [home] }, "bots", afterHome, wide);
    expect(names(reopened!)).toEqual(["Home", "Thread"]);
    expect(reopened!.routes[1]).toMatchObject({ key: thread.key, params: thread.params });
    expect(workspaceTabColumns("android", "bots", true)).toBe(true);
  });

  it("leaves a shown roster or list alone and clears the chat for other tabs", () => {
    const selections = { threads: thread.params };
    const wide = { columns: true, check: available };
    expect(
      androidListTabNavigationState({ routes: [home, thread] }, "bots", selections, wide),
    ).toBeUndefined();
    expect(
      androidListTabNavigationState({ routes: [home] }, "bots", selections, {
        columns: false,
        check: available,
      }),
    ).toBeUndefined();
    expect(
      androidListTabNavigationState({ routes: [home] }, "bots", selections, {
        columns: true,
        check: { ...available, thread: () => false },
      }),
    ).toBeUndefined();
    expect(
      names(
        androidListTabNavigationState({ routes: [home, otherThread] }, "usage", selections, wide)!,
      ),
    ).toEqual(["Home"]);
  });
});

describe("Bots destination decisions", () => {
  const draft = { key: "draft", name: "Thread", params: { draft: { requestId: "r" } } };

  it("reopens the last chat on Bots, not a draft started after it", () => {
    const afterChat = workspaceSelectionsIn([home, thread], {});
    const afterDraft = workspaceSelectionsIn([home, draft], afterChat);
    expect(afterDraft.threadsDraft?.key).toBe("draft");
    const columns = { columns: true, check: available };

    const bots = workspaceTabNavigationState({ routes: [home] }, "bots", afterDraft, columns);
    expect(names(bots)).toEqual(["Home", "Thread"]);
    expect(bots.routes[1]).toMatchObject({ key: thread.key, params: thread.params });
    const threads = workspaceTabNavigationState({ routes: [home] }, "threads", afterDraft, columns);
    expect(threads.routes[1]?.key).toBe("draft");

    const onlyDraft = workspaceSelectionsIn([home, draft], {});
    expect(
      names(workspaceTabNavigationState({ routes: [home] }, "bots", onlyDraft, columns)),
    ).toEqual(["Home"]);
  });

  it("offers compose in Settings whether it opened over Bots or Usage, and never on Bots", () => {
    const columns = { columns: true, check: available };
    for (const [tab, columnsOn] of [
      ["bots", true],
      ["bots", false],
      ["usage", true],
      ["usage", false],
    ] as const) {
      const onTab = workspaceTabNavigationState({ routes: [home] }, tab, {}, columns);
      const settings = workspaceTabNavigationState(
        onTab,
        "settings",
        {},
        {
          columns: columnsOn,
          check: available,
        },
      );
      expect(workspaceTabComposes(tab, settingsOpenIn(settings.routes))).toBe(true);
      expect(workspaceTabComposes(tab, settingsOpenIn(onTab.routes))).toBe(tab !== "bots");
    }
    expect(workspaceTabComposes(initialWorkspaceTabsState().selectedTab, false)).toBe(false);
  });

  it("Back returns to the first listed tab, and leaves the app from it", () => {
    const enabled = ["bots", "usage"] as const;
    expect(workspaceBackTab(enabled, "usage", true)).toBe("bots");
    expect(workspaceBackTab(enabled, "bots", true)).toBeUndefined();
    expect(workspaceBackTab(enabled, "usage", false)).toBeUndefined();
    expect(workspaceBackTab([], "usage", true)).toBeUndefined();
  });
});
