import type {
  ProviderInstanceId,
  ServerProvider,
  ServerProviderUsageWindow,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import type { MessageResolver } from "~/i18n/messages";
import {
  nextPoolReset,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
} from "~/components/chat/ThreadDetailsUsage.logic";

export type BotUsageSummary =
  | {
      readonly kind: "limit";
      readonly label: string;
      readonly windowKind: "session" | "weekly" | "monthly" | "other";
      readonly usedPercent: number;
      readonly resetsAt: string | null;
      readonly tone: "error" | "warning" | null;
    }
  | { readonly kind: "needs-access" }
  | { readonly kind: "unavailable"; readonly notice: string | null };

export interface BotUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly sources: UsageLimitSourceSnapshots;
  readonly now: number;
}

export function botUsageSummary(
  input: BotUsageInput,
  resolve?: MessageResolver,
): BotUsageSummary | null {
  const { providerInstanceId, model, providers, sources, now } = input;
  if (providerInstanceId === null) return null;
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  const windows: {
    readonly window: ServerProviderUsageWindow;
    readonly resetsAt: string | null;
  }[] = [];

  if (resolved?.kind === "instance") {
    if (resolved.limits.needsUsageAccess && quotas.length === 0) return { kind: "needs-access" };
    windows.push(
      ...resolved.limits.windows.map((window) => ({ window, resetsAt: window.resetsAt ?? null })),
    );
  } else if (resolved?.kind === "pool") {
    windows.push(
      ...resolved.windows.map((pool) => {
        const next = nextPoolReset(pool, now);
        return {
          window: {
            id: pool.id,
            kind: pool.kind,
            label: pool.label,
            usedPercent: pool.usedPercent,
            ...(next?.member.window.resetsAt ? { resetsAt: next.member.window.resetsAt } : {}),
          },
          resetsAt: next?.member.window.resetsAt ?? null,
        };
      }),
    );
  }
  windows.push(...quotas.map(({ window }) => ({ window, resetsAt: window.resetsAt ?? null })));

  if (windows.length === 0) {
    const notice =
      resolved?.kind === "instance" &&
      (resolved.limits.unavailable !== undefined || resolved.limits.needsUsageAccess)
        ? limitsNotice(resolved.limits, resolve)
        : null;
    return { kind: "unavailable", notice };
  }

  const order = { session: 0, weekly: 1, monthly: 2, other: 3 } as const;
  const ranked = windows.map((entry) => ({ ...entry, remaining: remainingPercent(entry.window) }));
  ranked.sort(
    (a, b) =>
      a.remaining - b.remaining ||
      (a.resetsAt ? Date.parse(a.resetsAt) : Infinity) -
        (b.resetsAt ? Date.parse(b.resetsAt) : Infinity) ||
      order[a.window.kind] - order[b.window.kind],
  );
  const chosen = ranked[0]!;
  const remaining = chosen.remaining;
  return {
    kind: "limit",
    label: chosen.window.label,
    windowKind: chosen.window.kind,
    usedPercent: Math.max(0, Math.min(100, Math.round(chosen.window.usedPercent))),
    resetsAt: chosen.resetsAt,
    tone: remaining <= 10 ? "error" : remaining <= 20 ? "warning" : null,
  };
}
