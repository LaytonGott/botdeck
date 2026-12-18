import { useAtomValue } from "@effect/atom-react";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { StackActions, useNavigation, useNavigationState } from "@react-navigation/native";
import { BOT_MANIFEST_PATH, searchBots, type Bot } from "@t3tools/client-runtime/bots/roster";
import { scopedProjectKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useGT, useMessages } from "gt-react-native";
import { use, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AsyncResult, Atom } from "effect/reactivity";

import { AppActivityIndicator } from "../components/ui/AppActivityIndicator";
import { AppBar } from "../components/ui/AppBar";
import { AppText as Text } from "../components/ui/AppText";
import { EmptyState } from "../components/ui/EmptyState";
import { usePaneRole } from "../components/ui/Pane";
import { RefreshControl } from "../components/ui/RefreshControl";
import { ScreenScrollView } from "../components/ui/ScreenScrollView";
import { useAdaptiveWorkspaceLayout } from "../features/layout/AdaptiveWorkspaceLayout";
import { WorkspaceEmptyDetail } from "../features/layout/WorkspaceEmptyDetail";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../features/layout/workspace/WorkspaceTabsContext";
import { useSelectWorkspaceDetail } from "../features/layout/workspace/useSelectWorkspaceDetail";
import { openSettings } from "../features/settings/settings-navigation";
import { environmentCatalog } from "../connection/catalog";
import { NativePrimaryColumnContext } from "../native/v5-workspace-context";
import { appAtomRegistry } from "../state/atom-registry";
import { environmentProjects, projectEnvironment } from "../state/projects";
import { formatEnvironmentQueryError } from "../state/query";
import { useAtomCommand } from "../state/use-atom-command";
import { useWorkspaceState } from "../state/workspace";
import { isWorkspaceCatalogPending } from "../state/workspaceModel";
import { BotRow } from "./BotRow";
import { BotsEmptyState } from "./BotsEmptyState";
import { botsRefreshTargets } from "./botsRefreshTargets";
import { useBotPreviews } from "./useBotPreviews";
import { useBots } from "./useBots";

// The same target `useBots` reads, so these name the queries it already holds.
const manifestRead = (project: EnvironmentProject) =>
  projectEnvironment.readFile({
    environmentId: project.environmentId,
    input: { cwd: project.workspaceRoot, relativePath: BOT_MANIFEST_PATH, allowMissing: true },
  });

const manifestFailureAtom = Atom.make((get) => {
  for (const project of get(environmentProjects.projectsAtom)) {
    const result = get(manifestRead(project));
    if (AsyncResult.isFailure(result) && !result.waiting) return result.cause;
  }
  return null;
}).pipe(Atom.withLabel("bots:manifest-failure"));

type Route = { readonly name: string; readonly params?: object };

/** The open chat, where no native primary column reports it (Android's sidebar, phones). */
function openThreadKey(state: { readonly index: number; readonly routes: readonly Route[] }) {
  const params = state.routes
    .slice(0, state.index + 1)
    .findLast((route) => route.name === "Thread")?.params;
  return params &&
    "environmentId" in params &&
    "threadId" in params &&
    typeof params.environmentId === "string" &&
    typeof params.threadId === "string"
    ? `${params.environmentId}:${params.threadId}`
    : null;
}

function LoadingRows() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map((index) => (
        <View key={index} className="mt-1 min-h-12 flex-row items-center gap-3 px-3 py-2">
          <View className="h-10 w-10 rounded-full bg-subtle" />
          <View className="flex-1 gap-2">
            <View className="h-3.5 w-1/3 rounded-full bg-subtle" />
            <View className="h-3 w-2/3 rounded-full bg-subtle" />
          </View>
        </View>
      ))}
    </View>
  );
}

export function BotsTabScreen(): React.ReactElement {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const nativePrimaryColumn = use(NativePrimaryColumnContext);
  const paneRole = usePaneRole();
  const { layout } = useAdaptiveWorkspaceLayout();
  const { environments, state: catalogState } = useWorkspaceState();
  // Not useRetryEnvironment: it switches a disabled computer back on.
  const retryNow = useAtomCommand(environmentCatalog.retryNow, "environment retry");
  const workspace = useWorkspaceTabControls();
  const tabQuery = useWorkspaceTabsSelector((state) => state.tabs.bots.query);
  const [localQuery, setLocalQuery] = useState("");
  const query = tabQuery ?? localQuery;
  const setQuery = (next: string) => {
    if (workspace) workspace.dispatch({ type: "query", query: next, tab: "bots" });
    else setLocalQuery(next);
  };
  const selectDetail = useSelectWorkspaceDetail();
  const navigationThreadKey = useNavigationState(openThreadKey);
  const selectedThreadKey = nativePrimaryColumn
    ? nativePrimaryColumn.selectedThreadKey
    : navigationThreadKey;
  const { bots, isPending, hasFailedReads } = useBots();
  const previews = useBotPreviews(bots);
  const failure = useAtomValue(manifestFailureAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const [refreshing, setRefreshing] = useState(false);
  const title = gt({ context: "screen title, list of bots" })`Bots`;

  // Rendered as the detail column's root beside the roster, like the thread list's route.
  if (layout.usesSplitView && !nativePrimaryColumn && paneRole !== "sidebar") {
    return <WorkspaceEmptyDetail tab="bots" />;
  }
  if (catalogState.isLoadingConnections) {
    return (
      <>
        <AppBar embedded title={title} />
        <View className="flex-1 items-center justify-center bg-screen">
          <AppActivityIndicator colorClassName="accent-icon" />
        </View>
      </>
    );
  }
  if (!catalogState.hasConnections) {
    return (
      <>
        <AppBar embedded title={title} />
        <View className="flex-1 items-center justify-center bg-screen">
          <EmptyState
            variant="plain"
            title={gt`No computer connected`}
            detail={gt`Connect this phone to BotDeck on your computer to see your bots.`}
            actionLabel={gt({ context: "button, connect this phone to a computer" })`Connect`}
            onAction={() => openSettings(navigation, "SettingsEnvironmentNew")}
          />
        </View>
      </>
    );
  }

  // Reconnects unreachable enabled computers (before the first snapshot there is nothing else to
  // read) and waits on every manifest read the pull started, so the indicator stays up while they run.
  // A computer switched off in Settings is left alone.
  const refresh = async () => {
    const enabledIds = new Set(
      environments.filter((environment) => environment.isEnabled).map((e) => e.environmentId),
    );
    setRefreshing(true);
    await Promise.all([
      ...botsRefreshTargets(environments).map((environmentId) => retryNow(environmentId)),
      ...projects
        .filter((project) => enabledIds.has(project.environmentId))
        .map((project) =>
          executeAtomQuery(appAtomRegistry, manifestRead(project), {
            refresh: true,
            reportFailure: false,
          }),
        ),
    ]);
    setRefreshing(false);
  };
  const openChat = (bot: Bot) => {
    if (!bot.chatRef) return;
    selectDetail({
      name: "Thread",
      params: {
        environmentId: String(bot.chatRef.environmentId),
        threadId: String(bot.chatRef.threadId),
      },
    });
  };
  const openRoutines = (bot: Bot) =>
    navigation.dispatch(
      StackActions.push("BotRoutines", {
        environmentId: String(bot.ref.environmentId),
        projectId: String(bot.ref.projectId),
      }),
    );
  const shown = searchBots(bots, query);
  // Before the computer's first snapshot there are no projects to read, so no bots proves nothing.
  const unavailable =
    (catalogState.connectionState === "available" ||
      catalogState.connectionState === "offline" ||
      catalogState.connectionState === "error" ||
      catalogState.connectionState === "unsupported") &&
    !catalogState.hasLoadedShellSnapshot;
  // One read can fail while another may still find a bot, so the error waits for every read.
  const failed = failure !== null && !isPending;
  const loading =
    isPending || isWorkspaceCatalogPending(catalogState) || !catalogState.hasLoadedShellSnapshot;

  return (
    <>
      <AppBar
        embedded
        title={title}
        search={
          bots.length > 0
            ? {
                value: query,
                onChangeText: setQuery,
                placeholder: gt({ context: "search field placeholder" })`Search`,
                accessibilityLabel: gt`Search bots`,
              }
            : undefined
        }
      />
      <ScreenScrollView
        className={paneRole === "sidebar" ? "flex-1 bg-drawer" : "flex-1 bg-screen"}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 8,
          paddingBottom: Math.max(insets.bottom, workspace?.bottomClearance ?? 0) + 16,
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {bots.length === 0 ? (
          unavailable ? (
            <EmptyState
              variant="plain"
              title={gt`Computer unavailable`}
              detail={
                catalogState.connectionError ??
                gt`BotDeck on your computer can't be reached. Check that it's running, then try again.`
              }
              actionLabel={gt`Try again`}
              onAction={() => void refresh()}
            />
          ) : failed ? (
            <EmptyState
              variant="plain"
              title={gt`Couldn't load bots`}
              detail={formatEnvironmentQueryError(failure, m)}
              actionLabel={gt`Try again`}
              onAction={() => void refresh()}
            />
          ) : loading ? (
            <LoadingRows />
          ) : (
            <BotsEmptyState />
          )
        ) : shown.length === 0 ? (
          <Text className="px-6 py-8 text-center text-base text-foreground-muted">
            {gt`No bots match`}
          </Text>
        ) : (
          shown.map((bot) => (
            <BotRow
              key={scopedProjectKey(bot.ref)}
              bot={bot}
              preview={previews.get(scopedProjectKey(bot.ref))}
              selected={bot.chatRef !== null && scopedThreadKey(bot.chatRef) === selectedThreadKey}
              onPress={() => openChat(bot)}
              onOpenRoutines={() => openRoutines(bot)}
            />
          ))
        )}
        {hasFailedReads && bots.length > 0 ? (
          <Text className="px-4 pt-4 text-center text-xs text-foreground-muted">
            {gt`Some bots couldn't be read. Pull down to try again.`}
          </Text>
        ) : null}
      </ScreenScrollView>
    </>
  );
}
