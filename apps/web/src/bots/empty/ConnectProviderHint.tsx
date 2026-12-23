import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T } from "gt-react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { getOnboardingProviderState } from "~/onboarding/providerReadiness.logic";
import { serverEnvironment } from "~/state/server";

const CONNECTABLE_DRIVERS: ReadonlySet<string> = new Set(["claudeAgent", "codex"]);

/**
 * Shown where a bot needs a model and none is ready: opens the setup page, which installs and
 * signs in to Claude Code or Codex. Hidden until the first check of those two is done; other agents
 * can report "checking" for as long as they are not installed.
 */
export function ConnectProviderHint({
  environmentId,
  className,
  onConnect,
}: {
  readonly environmentId: EnvironmentId;
  readonly className?: string;
  /** Runs before leaving for the setup page, to keep what would be lost. */
  readonly onConnect?: () => void;
}): React.ReactElement | null {
  const navigate = useNavigate();
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  if (
    providers === null ||
    providers.some(
      (provider) =>
        CONNECTABLE_DRIVERS.has(provider.driver) &&
        getOnboardingProviderState(provider) === "checking",
    )
  ) {
    return null;
  }
  return (
    <div className={cn("flex items-center justify-between gap-3 text-sm", className)}>
      <span className="text-left text-muted-foreground">
        <T>Connect Claude or ChatGPT to use bots.</T>
      </span>
      <Button
        size="sm"
        className="shrink-0"
        onClick={() => {
          onConnect?.();
          void navigate({ to: "/welcome", hash: `agents:${environmentId}` });
        }}
      >
        <T>Connect</T>
      </Button>
    </div>
  );
}
