import type { WorkspaceSelections } from "../../../persistence/mobile-preferences";
import {
  SETTINGS_PAGE_TARGETS,
  type SettingsPageTarget,
} from "../../settings/components/settings-page-targets";
import { settingsNavigationState } from "../../settings/settings-navigation";
import { workspaceTabOf, type WorkspaceTab } from "./workspace-tabs-state";

type RouteLike = {
  readonly name: string;
  readonly key?: string;
  readonly params?: object | undefined;
};
type ThreadSelection = NonNullable<WorkspaceSelections["threads"]>;
type PullRequestSelection = NonNullable<WorkspaceSelections["pullRequests"]>;
type IssueSelection = NonNullable<WorkspaceSelections["issues"]>;

/** Opened when Settings has columns and none of its pages has been opened yet. */
export const DEFAULT_SETTINGS_PAGE = "SettingsEnvironments" satisfies SettingsPageTarget;

// Android list tabs open on their list alone, except Bots, which reopens its chat beside the roster.
export function workspaceTabColumns(
  platform: string,
  tab: WorkspaceTab | "settings",
  columns: boolean,
) {
  return (
    columns &&
    (platform === "ios" || (platform === "android" && (tab === "settings" || tab === "bots")))
  );
}

function shownChat(routes: readonly RouteLike[]) {
  const chat = routes.findLast((route) => route.name === "Thread");
  return chat
    ? `${chat.key}:${stringParam(chat.params, "environmentId")}:${stringParam(chat.params, "threadId")}`
    : undefined;
}

/**
 * The tab a navigation change selects. A chat coming into view, from a roster row, a link or a
 * notification, belongs to Bots, so the roster sits beside it whichever tab was open.
 */
export function workspaceTabOpenedBy(
  previous: readonly RouteLike[],
  next: readonly RouteLike[],
): WorkspaceTab | undefined {
  const chat = shownChat(next);
  return chat !== undefined && chat !== shownChat(previous) ? workspaceTabOf("Thread") : undefined;
}

/** The chat a session remembers where pages are not saved: Android keeps only the open chat. */
export function sessionChatSelections(selections: WorkspaceSelections): WorkspaceSelections {
  const { threads, threadsDraft } = selections;
  return { ...(threads ? { threads } : {}), ...(threadsDraft ? { threadsDraft } : {}) };
}

// Pages a Settings row opens, minus Project overview: it shows the project chosen in the
// Settings scope, which resets whenever Settings closes.
const REMEMBERED_SETTINGS_PAGES: ReadonlySet<string> = new Set(
  SETTINGS_PAGE_TARGETS.filter((page) => page !== "SettingsProjectOverview"),
);

export function rememberedSettingsPage(selections: WorkspaceSelections): SettingsPageTarget {
  if (selections.settings === "SettingsMicrophone") return "SettingsVoice";
  return selections.settings && REMEMBERED_SETTINGS_PAGES.has(selections.settings)
    ? (selections.settings as SettingsPageTarget)
    : DEFAULT_SETTINGS_PAGE;
}

/** Whether a remembered chat, pull request or issue can still be opened. */
export interface WorkspaceSelectionCheck {
  readonly thread: (selection: ThreadSelection) => boolean;
  readonly pullRequest: (selection: PullRequestSelection) => boolean;
  readonly issue: (selection: IssueSelection) => boolean;
}

function stringParam(params: object | undefined, key: string) {
  const value = (params as Record<string, unknown> | undefined)?.[key];
  return typeof value === "string" ? value : undefined;
}

function pullRequestSelection(
  params: object | undefined,
): Omit<PullRequestSelection, "key"> | undefined {
  const value = params as Record<string, unknown> | undefined;
  if (
    typeof value?.environmentId !== "string" ||
    typeof value.projectId !== "string" ||
    typeof value.repository !== "string" ||
    typeof value.number !== "number"
  ) {
    return undefined;
  }
  return {
    environmentId: value.environmentId,
    projectId: value.projectId,
    repository: value.repository,
    number: value.number,
    ...(typeof value.host === "string" ? { host: value.host } : {}),
  };
}

function samePullRequest(
  left: PullRequestSelection | undefined,
  right: Omit<PullRequestSelection, "key">,
) {
  return (
    left?.environmentId === right.environmentId &&
    left.projectId === right.projectId &&
    left.repository === right.repository &&
    left.number === right.number &&
    left.host === right.host
  );
}

const ISSUE_IDENTITY = ["environmentId", "projectId", "tracker", "scope", "issueKey"] as const;

function issueSelection(params: object | undefined): Omit<IssueSelection, "key"> | undefined {
  const value = params as Record<string, unknown> | undefined;
  if (ISSUE_IDENTITY.some((key) => typeof value?.[key] !== "string")) return undefined;
  const identity = value as Record<(typeof ISSUE_IDENTITY)[number], string>;
  return {
    environmentId: identity.environmentId,
    projectId: identity.projectId,
    tracker: identity.tracker,
    scope: identity.scope,
    issueKey: identity.issueKey,
    ...(typeof value?.host === "string" ? { host: value.host } : {}),
  };
}

function sameIssue(left: IssueSelection | undefined, right: Omit<IssueSelection, "key">) {
  return (
    left !== undefined &&
    ISSUE_IDENTITY.every((key) => left[key] === right[key]) &&
    left.host === right.host
  );
}

/**
 * The page each tab shows in a root route chain: the newest chat, pull request and issue, and
 * the Settings page directly above the Settings route. Returns `previous` when nothing changed.
 */
export function workspaceSelectionsIn(
  routes: readonly RouteLike[],
  previous: WorkspaceSelections,
): WorkspaceSelections {
  let next = previous;
  const thread = routes.findLast((route) => route.name === "Thread");
  const environmentId = stringParam(thread?.params, "environmentId");
  const threadId = stringParam(thread?.params, "threadId");
  if (
    environmentId &&
    threadId &&
    (next.threads?.environmentId !== environmentId ||
      next.threads.threadId !== threadId ||
      next.threads.key !== thread?.key ||
      next.threadsDraft)
  ) {
    const { threadsDraft: _, ...rest } = next;
    next = { ...rest, threads: { environmentId, threadId, key: thread?.key } };
  } else if (
    thread?.key !== undefined &&
    !threadId &&
    (next.threadsDraft?.key !== thread.key || next.threadsDraft.params !== thread.params)
  ) {
    next = { ...next, threadsDraft: { key: thread.key, params: thread.params } };
  }
  const pullRequestRoute = routes.findLast((route) => route.name === "PullRequest");
  const pullRequest = pullRequestSelection(pullRequestRoute?.params);
  if (
    pullRequest &&
    (!samePullRequest(next.pullRequests, pullRequest) ||
      next.pullRequests?.key !== pullRequestRoute?.key)
  ) {
    next = { ...next, pullRequests: { ...pullRequest, key: pullRequestRoute?.key } };
  }
  const issueRoute = routes.findLast((route) => route.name === "Issue");
  const issue = issueSelection(issueRoute?.params);
  if (issue && (!sameIssue(next.issues, issue) || next.issues?.key !== issueRoute?.key)) {
    next = { ...next, issues: { ...issue, key: issueRoute?.key } };
  }
  const list = routes.findIndex((route) => route.name === "Settings");
  const page = list < 0 ? undefined : routes[list + 1];
  if (
    page &&
    REMEMBERED_SETTINGS_PAGES.has(page.name) &&
    (page.name !== next.settings || page.key !== next.settingsKey)
  ) {
    next = { ...next, settings: page.name, settingsKey: page.key };
  }
  return next;
}

function identityOf<Selection extends { readonly key?: string }>({
  key: _key,
  ...identity
}: Selection) {
  return identity;
}

let routeKeys = 0;

/** New routes get their key here, so the caller knows which route it is about to show. */
function keyed<Route extends RouteLike>(route: Route): Route & { readonly key: string } {
  if (route.key !== undefined) return route as Route & { readonly key: string };
  routeKeys += 1;
  return { ...route, key: `${route.name}-workspace-${routeKeys}` };
}

// A hidden tab renders the page it would open under this key, so opening it reuses that screen.
function keyedPage<Route extends RouteLike>(route: Route): Route & { readonly key: string } {
  return route.key === undefined
    ? { ...route, key: `${route.name}-workspace-page` }
    : (route as Route & { readonly key: string });
}

function detailRoute(
  state: { readonly routes: readonly RouteLike[] },
  tab: "threads" | "pullRequests" | "issues",
  selections: WorkspaceSelections,
  check: WorkspaceSelectionCheck,
  seedPullRequest?: (identity: Omit<PullRequestSelection, "key">) => object,
): RouteLike | undefined {
  if (tab === "threads") {
    const draft = selections.threadsDraft;
    if (draft) {
      return (
        state.routes.find((route) => route.key === draft.key) ?? {
          key: draft.key,
          name: "Thread",
          params: draft.params as object | undefined,
        }
      );
    }
    const thread = selections.threads;
    if (!thread || !check.thread(thread)) return undefined;
    return (
      state.routes.find(
        (route) =>
          route.name === "Thread" &&
          stringParam(route.params, "environmentId") === thread.environmentId &&
          stringParam(route.params, "threadId") === thread.threadId,
      ) ?? {
        key: thread.key,
        name: "Thread",
        params: { environmentId: thread.environmentId, threadId: thread.threadId },
      }
    );
  }
  if (tab === "issues") {
    const issue = selections.issues;
    if (!issue || !check.issue(issue)) return undefined;
    return (
      state.routes.find((route) => {
        const shown = route.name === "Issue" ? issueSelection(route.params) : undefined;
        return shown !== undefined && sameIssue(issue, shown);
      }) ?? { key: issue.key, name: "Issue", params: identityOf(issue) }
    );
  }
  const pullRequest = selections.pullRequests;
  if (!pullRequest || !check.pullRequest(pullRequest)) return undefined;
  return (
    state.routes.find(
      (route) =>
        route.name === "PullRequest" &&
        samePullRequest(pullRequestSelection(route.params), pullRequest),
    ) ?? {
      key: pullRequest.key,
      name: "PullRequest",
      params: seedPullRequest?.(identityOf(pullRequest)) ?? identityOf(pullRequest),
    }
  );
}

/**
 * The root stack for opening a workspace tab. With columns the detail column must show
 * something, so the tab reopens the page it last showed (Settings falls back to its default);
 * without columns the tab opens on its list. Routes already on screen keep their keys, and
 * `overlays` (open sheets) stay on top.
 */
export function workspaceTabNavigationState<
  State extends { readonly routes: readonly RouteLike[] },
>(
  state: State,
  tab: WorkspaceTab | "settings",
  selections: WorkspaceSelections,
  options: {
    readonly columns: boolean;
    readonly check: WorkspaceSelectionCheck;
    readonly overlays?: readonly RouteLike[];
    readonly seedPullRequest?: (identity: Omit<PullRequestSelection, "key">) => object;
  },
) {
  const overlays = options.overlays ?? [];
  if (tab === "settings") {
    const page = options.columns ? rememberedSettingsPage(selections) : undefined;
    const settings = settingsNavigationState(
      state,
      page,
      undefined,
      page === selections.settings ? selections.settingsKey : undefined,
    );
    const [home, list, current] = settings.routes;
    const routes = [
      ...[home!, list!].map(keyed),
      ...(current ? [keyedPage(current)] : []),
      ...overlays,
    ];
    return { ...settings, index: routes.length - 1, routes };
  }
  const home = state.routes.find((route) => route.name === "Home") ?? { name: "Home" };
  // A bot's chat is its thread, so Bots reopens the last chat, never a draft.
  const { threadsDraft: _draft, ...chatSelections } = selections;
  const detail = !options.columns
    ? undefined
    : tab === "bots"
      ? detailRoute(state, "threads", chatSelections, options.check)
      : tab === "threads" || tab === "pullRequests"
        ? detailRoute(state, tab, selections, options.check, options.seedPullRequest)
        : undefined;
  const routes = [keyed(home), ...(detail ? [keyedPage(detail)] : []), ...overlays];
  return { ...state, index: routes.length - 1, routes };
}

/**
 * The root stack an Android list tab press opens: the list alone, or with columns Bots beside its
 * last chat. Undefined when that is already on screen, since a reset that changes nothing still
 * re-renders every screen that reads focus.
 */
export function androidListTabNavigationState<
  State extends { readonly routes: readonly RouteLike[] },
>(
  state: State,
  tab: WorkspaceTab,
  selections: WorkspaceSelections,
  options: { readonly columns: boolean; readonly check: WorkspaceSelectionCheck },
) {
  const next = workspaceTabNavigationState(state, tab, selections, {
    columns: workspaceTabColumns("android", tab, options.columns),
    check: options.check,
  });
  const unchanged =
    next.routes.length === state.routes.length &&
    next.routes.every((route, index) => route.key === state.routes[index]?.key);
  return unchanged ? undefined : next;
}

/** The page opening `tab` would show beside its list, which the hidden tab renders ahead. */
export function workspaceTabPage(
  state: { readonly routes: readonly RouteLike[] },
  tab: WorkspaceTab | "settings",
  selections: WorkspaceSelections,
  options: {
    readonly columns: boolean;
    readonly check: WorkspaceSelectionCheck;
    readonly seedPullRequest?: (identity: Omit<PullRequestSelection, "key">) => object;
  },
) {
  const page = workspaceTabNavigationState(state, tab, selections, options).routes.find(
    (route) => route.name !== "Home" && route.name !== "Settings",
  );
  return page?.key === undefined ? undefined : { ...page, key: page.key };
}
