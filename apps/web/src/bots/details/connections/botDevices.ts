import type {
  ConnectionTarget,
  EnvironmentConnectionPhase,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";

import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import { isLoopbackHostname } from "~/environments/primary/target";

/** What the Devices card needs from one environment the app knows. */
export interface DeviceSource {
  readonly environmentId: EnvironmentId;
  /** The machine this app is open on (see {@link isLocalTarget}). */
  readonly isLocal: boolean;
  /** The host the app reaches it at, named when the machine reports no name. */
  readonly address: string | null;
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

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

/**
 * Whether a target's server runs on the machine this app is open on: the desktop app's own
 * servers, or a primary server reached at a loopback host. A web app opened from another computer
 * reaches its primary server by that computer's address, so it is a remote host.
 */
export function isLocalTarget(target: ConnectionTarget, inDesktopApp: boolean): boolean {
  if (isDesktopLocalConnectionTarget(target)) return true;
  if (target._tag !== "PrimaryConnectionTarget") return false;
  if (inDesktopApp) return true;
  const host = hostOf(target.httpBaseUrl);
  return host !== null && isLoopbackHostname(host);
}

/** The host a primary target is reached at, else null. */
export function targetAddress(target: ConnectionTarget): string | null {
  return target._tag === "PrimaryConnectionTarget" ? hostOf(target.httpBaseUrl) : null;
}

function statusOf(source: DeviceSource): DeviceStatus {
  if (source.isLocal) return "this-computer";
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
        (source.isLocal ? null : (source.address ?? source.environmentId)),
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
