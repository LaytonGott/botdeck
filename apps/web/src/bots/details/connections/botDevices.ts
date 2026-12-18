import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";

/** What the Devices card needs from one environment the app knows. */
export interface DeviceSource {
  readonly environmentId: EnvironmentId;
  /** This app's own machine. */
  readonly isPrimary: boolean;
  /** The name the machine reports for itself, once connected. */
  readonly runtimeLabel: string | null;
  /** The name it was saved under when it was linked. */
  readonly savedLabel: string | null;
  readonly machine: EnvironmentMachineKind;
  readonly phase: EnvironmentConnectionPhase;
}

export type DeviceStatus = "this-computer" | "online" | "connecting" | "offline";

export interface BotDevice {
  readonly environmentId: EnvironmentId;
  /** The machine's name, or null when it has none worth showing ("This computer" stands in). */
  readonly name: string | null;
  readonly machine: EnvironmentMachineKind;
  readonly status: DeviceStatus;
  /** The bot's folder lives here, so this is where it runs. */
  readonly runsHere: boolean;
}

const GENERIC_NAMES = new Set(["local", "local environment"]);

function shownName(label: string | null): string | null {
  const trimmed = label?.trim() ?? "";
  return trimmed === "" || GENERIC_NAMES.has(trimmed.toLowerCase()) ? null : trimmed;
}

function statusOf(source: DeviceSource): DeviceStatus {
  if (source.isPrimary) return "this-computer";
  switch (source.phase) {
    case "connected":
      return "online";
    case "connecting":
    case "reconnecting":
      return "connecting";
    default:
      return "offline";
  }
}

/**
 * The machines a bot could run on: the one its folder is on first, then this computer, then the
 * other linked machines by name.
 */
export function botDevices(
  sources: readonly DeviceSource[],
  botEnvironmentId: EnvironmentId,
): BotDevice[] {
  return sources
    .map((source): BotDevice => ({
      environmentId: source.environmentId,
      name:
        shownName(source.runtimeLabel) ??
        shownName(source.savedLabel) ??
        (source.isPrimary ? null : source.environmentId),
      machine: source.machine,
      status: statusOf(source),
      runsHere: source.environmentId === botEnvironmentId,
    }))
    .toSorted((left, right) => {
      if (left.runsHere !== right.runsHere) return left.runsHere ? -1 : 1;
      const leftPrimary = left.status === "this-computer";
      if (leftPrimary !== (right.status === "this-computer")) return leftPrimary ? -1 : 1;
      return (left.name ?? "").localeCompare(right.name ?? "");
    });
}
