import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

import { BOTS_PATH } from "../bots/entry/botsCommand";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { useEnvironments } from "../state/environments";

/** BotDeck is Bots only: home is the roster, never a Code thread or draft. */
function HostedIndexRouteView() {
  const { environments, isReady } = useEnvironments();
  if (!isReady) return null;
  if (environments.length === 0) return <HostedEmptyState />;
  return <Navigate to={BOTS_PATH} replace />;
}

export const Route = createFileRoute("/_chat/")({
  beforeLoad: ({ context }) => {
    // The hosted app may have no environment yet; it keeps its empty state until one connects.
    if (context.authGateState.status === "hosted-static") return;
    throw redirect({ to: BOTS_PATH, replace: true });
  },
  component: HostedIndexRouteView,
});
