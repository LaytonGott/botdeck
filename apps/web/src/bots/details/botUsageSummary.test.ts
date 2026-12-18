import {
  ProviderDriverKind,
  ProviderInstanceId,
  type UsageLimitSourceSnapshot,
  UsageLimitSourceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { botUsageSummary } from "./botUsageSummary";

const id = ProviderInstanceId.make("codex");
const checkedAt = "2026-12-01T00:00:00.000Z";
const now = Date.parse(checkedAt);
const codex = ProviderDriverKind.make("codex");
function limits(
  windows: ServerProviderUsageLimits["windows"],
  extra: Partial<ServerProviderUsageLimits> = {},
): ServerProviderUsageLimits {
  return { checkedAt, windows, ...extra };
}
function provider(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId: id,
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", type: "oauth", label: "Codex" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}
const input = (usageLimits: ServerProviderUsageLimits) => ({
  providerInstanceId: id,
  model: null,
  providers: [provider(usageLimits)],
  sources: [],
  now,
});
const win = (
  kind: "session" | "weekly" | "monthly" | "other",
  usedPercent: number,
  resetsAt?: string,
) => ({
  id: kind,
  kind,
  label: kind,
  usedPercent,
  ...(resetsAt ? { resetsAt } : {}),
});

describe("botUsageSummary", () => {
  it("omits a missing provider and reports access and unavailable states", () => {
    expect(botUsageSummary({ ...input(limits([])), providerInstanceId: null })).toBeNull();
    expect(botUsageSummary(input(limits([], { needsUsageAccess: true })))).toEqual({
      kind: "needs-access",
    });
    expect(botUsageSummary(input(limits([])))).toEqual({ kind: "unavailable", notice: null });
    expect(
      botUsageSummary(input(limits([], { unavailable: { reason: "unsupported" } }))),
    ).toMatchObject({ kind: "unavailable", notice: expect.any(String) });
  });

  it("picks the most constrained window and applies deterministic ties", () => {
    const selected = botUsageSummary(
      input(limits([win("session", 50), win("weekly", 80), win("monthly", 80), win("other", 80)])),
    );
    expect(selected).toMatchObject({ kind: "limit", windowKind: "weekly", usedPercent: 80 });
    const tied = botUsageSummary(
      input(
        limits([
          { ...win("session", 80, "2026-12-04T00:00:00.000Z"), id: "later" },
          { ...win("other", 80, "2026-12-02T00:00:00.000Z"), id: "earlier" },
          { ...win("weekly", 80, "2026-12-02T00:00:00.000Z"), id: "kind" },
        ]),
      ),
    );
    expect(tied).toMatchObject({
      kind: "limit",
      windowKind: "weekly",
      resetsAt: "2026-12-02T00:00:00.000Z",
    });
  });

  it("compares instance limits with pool and HTTP quota windows", () => {
    const poolSource = {
      id: UsageLimitSourceId.make("usage-pool"),
      kind: "cliproxy" as const,
      label: "Pool",
      checkedAt,
      accounts: [
        {
          id: "pool-account",
          driver: codex,
          models: ["gpt-test"],
          usageLimits: limits([win("weekly", 95, "2026-12-05T00:00:00.000Z")]),
        },
      ],
    } satisfies UsageLimitSourceSnapshot;
    const poolSummary = botUsageSummary({
      ...input(limits([], { needsUsageAccess: true })),
      providers: [
        {
          ...provider(limits([], { needsUsageAccess: true })),
          auth: {
            status: "authenticated",
            type: "customEndpoint",
            label: "Pool",
            endpoint: "https://pool.test",
          },
        },
      ],
      model: "gpt-test",
      sources: [{ ...poolSource, origin: "https://pool.test" }],
    });
    expect(poolSummary).toMatchObject({ kind: "limit", label: "weekly", usedPercent: 95 });

    const httpSource = {
      id: UsageLimitSourceId.make("usage-http"),
      kind: "http" as const,
      label: "HTTP",
      checkedAt,
      accounts: [],
      quotaAccounts: [
        {
          id: "quota-account",
          label: "Quota",
          providerInstanceId: id,
          windows: [win("monthly", 97, "2026-12-06T00:00:00.000Z")],
        },
      ],
    } satisfies UsageLimitSourceSnapshot;
    const httpSummary = botUsageSummary({
      ...input(limits([win("session", 50)])),
      sources: [httpSource],
    });
    expect(httpSummary).toMatchObject({ kind: "limit", label: "monthly", usedPercent: 97 });
  });

  it("clamps displayed usage and sets tone at remaining thresholds", () => {
    expect(botUsageSummary(input(limits([win("session", 100)])))).toMatchObject({
      usedPercent: 100,
      tone: "error",
    });
    expect(botUsageSummary(input(limits([win("session", 80)])))).toMatchObject({
      usedPercent: 80,
      tone: "warning",
    });
    expect(botUsageSummary(input(limits([win("session", 79)])))).toMatchObject({ tone: null });
    expect(botUsageSummary(input(limits([win("session", 89)])))).toMatchObject({ tone: "warning" });
    expect(botUsageSummary(input(limits([win("session", 90)])))).toMatchObject({ tone: "error" });
    expect(botUsageSummary(input(limits([win("session", 100.4)])))).toMatchObject({
      usedPercent: 100,
    });
    expect(botUsageSummary(input(limits([win("session", -1)])))).toMatchObject({ usedPercent: 0 });
  });
});
