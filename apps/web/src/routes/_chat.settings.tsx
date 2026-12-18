import { Outlet, createFileRoute, redirect, useLocation, useRouter } from "@tanstack/react-router";
import { type ReactNode } from "react";
import { T, useGT, useMessages, Var } from "gt-react";
import { BotSettingsScreen } from "../bots/settings/BotSettingsScreen";
import { BotGeneralSettingsPanel } from "../components/settings/SettingsPanels";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useEnvironments } from "../state/environments";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeSentence";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
  movedSettingsPath,
} from "../components/settings/settingsSearch";

function SettingsScopeBoundary({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { scope, connectedEnvironments } = useSettingsScope();
  const { environments } = useEnvironments();
  const gt = useGT();
  const m = useMessages();
  // A pending navigation's hash targets the page still loading, not the one on screen.
  const hash = useLocation({
    select: (location) => (location.pathname === pathname ? location.hash : ""),
  });
  const searchTarget = getSettingsSearchTargetScope(hash);
  const agentFeedbackAvailability = searchTarget?.agentFeedbackOnly
    ? {
        eligibleEnvironmentIds: environments
          .filter(
            (environment) =>
              environment.connection.phase === "connected" &&
              environment.serverConfig?.environment.capabilities.agentFeedback === true,
          )
          .map((environment) => environment.environmentId),
        isTargetAvailable:
          connectedEnvironments.length > 0 &&
          connectedEnvironments.every(
            (environment) =>
              environment.serverConfig?.environment.capabilities.agentFeedback === true,
          ),
      }
    : null;
  const targetAvailability =
    agentFeedbackAvailability ??
    (searchTarget?.requiresThreadAutoSettlement
      ? getThreadAutoSettlementSearchAvailability(environments, scope)
      : null);
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    targetAvailability &&
    !targetAvailability.isTargetAvailable
  ) {
    return (
      <SettingsScopeNotice
        target="environment"
        targetId={hash}
        eligibleEnvironmentIds={targetAvailability.eligibleEnvironmentIds}
      >
        {targetAvailability.eligibleEnvironmentIds.length > 0
          ? gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Choose one to continue.`
          : gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Connect or update an environment to continue.`}
      </SettingsScopeNotice>
    );
  }
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    !isSettingsSearchScopeAvailable(searchTarget.scope, scope.kind)
  ) {
    const target =
      searchTarget.scope === "environment" ||
      searchTarget.scope === "project" ||
      searchTarget.scope === "checkout"
        ? searchTarget.scope
        : "all";
    return (
      <SettingsScopeNotice target={target} targetId={hash}>
        {gt`${{ title: m(searchTarget.title) }} is not available for the selected target. Choose its owning scope to continue.`}
      </SettingsScopeNotice>
    );
  }
  if (SETTINGS_DEVICE_ONLY_PATHS.has(pathname) || pathname === "/settings/projects") {
    return children;
  }
  if (scope.kind === "unavailable")
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">{scope.message}</p>
      </SettingsPageContainer>
    );
  if (scope.kind === "environment" && connectedEnvironments.length === 0) {
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">
          <T>
            Reconnect <Var>{scope.label}</Var> to change its settings.
          </T>
        </p>
      </SettingsPageContainer>
    );
  }
  return children;
}

function SettingsContentLayout() {
  const pathname = useRenderedSettingsPathname();
  return (
    <BotSettingsScreen pathname={pathname}>
      {pathname === "/settings" ? (
        <BotGeneralSettingsPanel />
      ) : (
        <SettingsScopeBoundary pathname={pathname}>
          <Outlet />
        </SettingsScopeBoundary>
      )}
    </BotSettingsScreen>
  );
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  return (
    <SettingsScopeProvider
      foldScope
      search={
        pathname === "/settings"
          ? rawSearch.machine
            ? { machine: rawSearch.machine }
            : {}
          : rawSearch
      }
      singleEnvironment={
        pathname === "/settings" ||
        pathname === "/settings/providers" ||
        pathname === "/settings/secrets"
      }
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            project: next.project,
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

const hiddenRoutes = new Map<
  string,
  "/settings" | "/settings/storage" | "/settings/chat" | "/settings/providers"
>([
  ["/settings/projects", "/settings"],
  ["/settings/worktrees", "/settings"],
  ["/settings/threads", "/settings"],
  ["/settings/diffs", "/settings/chat"],
  ["/settings/source-control", "/settings/storage"],
  ["/settings/browser", "/settings/storage"],
  ["/settings/devices", "/settings/storage"],
  ["/settings/snap-shot", "/settings/storage"],
  ["/settings/beta", "/settings/storage"],
  ["/settings/integrations", "/settings/providers"],
]);

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: async ({ location }) => {
    const fallback = hiddenRoutes.get(location.pathname);
    if (fallback) {
      throw redirect({
        to: fallback,
        hash: fallback === "/settings" ? "new-bots" : "",
        replace: true,
      });
    }
    if (location.pathname === "/settings/appearance" && location.hash === "language") {
      throw redirect({ to: "/settings", search: true, hash: "language", replace: true });
    }
    if (location.pathname === "/settings/storage") return;
    const moved = movedSettingsPath(location.pathname, location.hash);
    if (moved) throw redirect({ to: moved, search: true, hash: true, replace: true });
    if (location.pathname === "/settings/general" || location.pathname === "/settings/chat") {
      throw redirect({
        to: "/settings",
        search: true,
        hash:
          location.hash || (location.pathname === "/settings/chat" ? "bot-chat" : "notifications"),
        replace: true,
      });
    }
  },
  component: SettingsRouteLayout,
});
