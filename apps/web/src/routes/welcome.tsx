import {
  createFileRoute,
  Navigate,
  redirect,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useState } from "react";
import { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";

import { BOTS_PATH } from "../bots/entry/botsCommand";
import { WelcomePage } from "../components/onboarding/WelcomePage";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";

const decodeEnvironmentId = Schema.decodeOption(EnvironmentId);
const decodeProviderInstanceId = Schema.decodeUnknownOption(ProviderInstanceId);

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** An agent to start setting up on arrival, as a chat banner's Set up button asks. */
    setupAgent?: string;
  }
}

export const Route = createFileRoute("/welcome")({
  beforeLoad: ({ context }) => {
    const { authGateState } = context;
    if (authGateState.status !== "authenticated" && authGateState.status !== "hosted-static") {
      throw redirect({ to: "/pair", replace: true });
    }
  },
  component: WelcomeRouteView,
});

function WelcomeRouteView() {
  const navigate = useNavigate();
  const hash = useLocation({ select: (location) => location.hash });
  const setupAgent = useLocation({ select: (location) => location.state.setupAgent });
  const setupInstanceId = Option.getOrUndefined(decodeProviderInstanceId(setupAgent));
  // Sign-in shortcuts, and project import links from before BotDeck, carry the computer they
  // were opened for; both open its agent setup, since BotDeck imports no Code projects.
  const resumeAgents = hash.startsWith("agents:") || hash.startsWith("projects:");
  const resumeEnvironmentId = resumeAgents
    ? Option.getOrUndefined(decodeEnvironmentId(hash.slice(hash.indexOf(":") + 1)))
    : undefined;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environments, isReady } = useEnvironments();
  // Trust the id only once the catalog has it.
  const waitingForCatalog =
    !isReady && (resumeEnvironmentId !== undefined || primaryEnvironmentId === null);
  const resumeKnown =
    resumeEnvironmentId !== undefined &&
    environments.some((environment) => environment.environmentId === resumeEnvironmentId);
  const environmentId = (resumeKnown ? resumeEnvironmentId : undefined) ?? primaryEnvironmentId;
  // A Set up asked for one computer never starts on another.
  const setupForEnvironment = resumeAgents && !resumeKnown ? undefined : setupInstanceId;
  // The root can remount this pending outlet after navigation; do not reopen setup.
  const isWelcomeRoute = useLocation({ select: (location) => location.pathname === "/welcome" });
  const [dismissed, setDismissed] = useState(false);
  if (waitingForCatalog) return null;
  if (!isWelcomeRoute || dismissed) return null;
  // No computer to set up yet; Bots shows how to connect one.
  if (environmentId === null) return <Navigate to={BOTS_PATH} replace />;
  return (
    <WelcomePage
      key={environmentId}
      environmentId={environmentId}
      offerProjectImport={false}
      setupInstanceId={setupForEnvironment}
      onSetupStarted={() => void navigate({ to: "/welcome", hash, state: {}, replace: true })}
      onDone={async () => {
        setDismissed(true);
        await navigate({ to: BOTS_PATH, replace: true });
      }}
    />
  );
}
