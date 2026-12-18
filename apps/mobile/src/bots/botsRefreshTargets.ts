import type { EnvironmentConnectionSummary } from "@t3tools/client-runtime/state/presentation";
import type { EnvironmentId } from "@t3tools/contracts";

/**
 * The computers a pull on the Bots tab reconnects: enabled ones that aren't connected.
 * A computer switched off in Settings is never in the list, even when every one is off.
 */
export function botsRefreshTargets(
  connections: ReadonlyArray<
    Pick<EnvironmentConnectionSummary, "environmentId" | "isEnabled" | "connectionState">
  >,
): EnvironmentId[] {
  return connections
    .filter((connection) => connection.isEnabled && connection.connectionState !== "connected")
    .map((connection) => connection.environmentId);
}
