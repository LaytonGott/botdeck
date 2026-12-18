import type { ModelSelection } from "@t3tools/contracts";
import { modelSelectionsEqual } from "@t3tools/shared/model";

/**
 * How a model pick reaches the chat. T3 switches provider instances on a turn, not on an idle
 * thread, so another instance waits for the next message.
 */
export function botModelChange(
  current: ModelSelection,
  next: ModelSelection,
): "none" | "now" | "next-message" {
  if (modelSelectionsEqual(current, next)) return "none";
  return current.instanceId === next.instanceId ? "now" : "next-message";
}
