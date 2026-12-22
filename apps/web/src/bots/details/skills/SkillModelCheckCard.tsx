import { T, useGT } from "gt-react";
import { ShieldAlertIcon, ShieldCheckIcon, ShieldIcon, ShieldXIcon } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../../screen/botsTheme";
import { checkFailureText, issueLocation, verdictText } from "./skillCopy";
import { canRetrySkillCheck, type SkillCheckState, type SkillVerdict } from "./skillModelCheck";

const VERDICT_LOOK = {
  safe: { icon: ShieldCheckIcon, badge: "success", iconClass: "text-success-foreground" },
  caution: {
    icon: ShieldAlertIcon,
    badge: "warning",
    iconClass: "text-amber-600 dark:text-amber-400",
  },
  danger: { icon: ShieldXIcon, badge: "error", iconClass: "text-destructive-foreground" },
} as const satisfies Record<SkillVerdict, unknown>;

/** What the model check said about a skill, while it reads, or why it didn't run. */
export function SkillModelCheckCard({
  state,
  onRetry,
}: {
  state: Exclude<SkillCheckState, { kind: "skipped" }>;
  onRetry: () => void;
}) {
  const gt = useGT();
  const look = state.kind === "done" ? VERDICT_LOOK[state.check.verdict] : null;
  const Icon = look?.icon ?? ShieldIcon;
  return (
    <section
      aria-label={gt`Model check`}
      data-testid="github-skill-model-check"
      className={cn(
        BOTS_THEME.card,
        "flex min-w-0 flex-col gap-2 px-4 py-3",
        state.kind === "done" &&
          state.check.verdict === "danger" &&
          "border-destructive/40 dark:border-destructive/40",
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-sm font-medium">
          <Icon
            aria-hidden
            className={cn("size-4 shrink-0 text-muted-foreground", look?.iconClass)}
          />
          <T>Model check</T>
        </h4>
        {state.kind === "done" ? (
          <Badge variant={VERDICT_LOOK[state.check.verdict].badge}>
            {verdictText(gt, state.check.verdict)}
          </Badge>
        ) : null}
      </div>
      {state.kind === "checking" ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          <T>A quick model is reading the skill…</T>
        </p>
      ) : state.kind === "failed" ? (
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <p className="text-sm">
              <T>Model check didn't run</T>
            </p>
            <p className="text-xs text-muted-foreground">{checkFailureText(gt, state.reason)}</p>
          </div>
          {canRetrySkillCheck(state.reason) ? (
            <Button size="xs" variant="outline" onClick={onRetry}>
              <T>Retry</T>
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {state.check.reasons.length > 0 ? (
            <ul className="flex min-w-0 flex-col gap-1.5">
              {state.check.reasons.map((reason, index) => {
                const location = issueLocation(reason.file || null, reason.line);
                return (
                  // oxlint-disable-next-line react/no-array-index-key -- Reasons have no identity beyond their order.
                  <li key={index} className="flex min-w-0 flex-col text-sm">
                    <span className="wrap-break-word">{reason.why}</span>
                    {location ? (
                      <span className="truncate font-mono text-xs text-muted-foreground">
                        {location}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : state.check.verdict === "safe" ? (
            <p className="text-sm">
              <T>Nothing worrying found.</T>
            </p>
          ) : (
            <p className="text-sm">
              <T>The model gave no reasons for this verdict.</T>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            <T>Advice only. A model can miss things.</T>
          </p>
        </>
      )}
    </section>
  );
}
