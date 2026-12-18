import type { ProviderRequestKind } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  FilePenIcon,
  FileSearchIcon,
  SquareTerminalIcon,
  WrenchIcon,
} from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import type { Bot } from "../botRoster";
import { accentButtonClassName } from "../newBot/accentButton";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { detailHasLineBreak, visibleDetail } from "./approvalDetail";
import type { BotPendingApproval } from "./useBotPendingRequests";

const KIND_ICON = {
  command: SquareTerminalIcon,
  "file-change": FilePenIcon,
  "file-read": FileSearchIcon,
  "mcp-elicitation": WrenchIcon,
  permission: WrenchIcon,
} satisfies Record<ProviderRequestKind, unknown>;

type Decision = "accept" | "decline";

/** A compact Allow / Don't allow card for one pending approval. */
export function BotApprovalCard({
  bot,
  approval,
  responding,
  onDecide,
}: {
  bot: Bot;
  approval: BotPendingApproval;
  responding: boolean;
  onDecide: (decision: Decision) => void;
}): React.ReactElement {
  const gt = useGT();
  const unavailableId = useId();
  const detailId = useId();
  const [chosen, setChosen] = useState<Decision | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const accent = botAccent(bot.manifest);
  const name = bot.manifest.name;
  const Icon = KIND_ICON[approval.kind] ?? WrenchIcon;
  const generic = Icon === WrenchIcon;
  const title =
    approval.kind === "command"
      ? gt`${{ name }} wants to run a command`
      : approval.kind === "file-change"
        ? gt`${{ name }} wants to change files`
        : approval.kind === "file-read"
          ? gt`${{ name }} wants to read files`
          : gt`${{ name }} wants to use a tool`;
  const detail = approval.detail;
  // Staying expandable while open keeps the collapse action after the chat widens.
  const expandable = detail !== null && (expanded || overflowing || detailHasLineBreak(detail));
  const measureDetail = (element: HTMLElement | null) => {
    if (!element) return;
    return observeResize(element, () => {
      // Hidden while expanded, it measures zero; it is measured again once shown.
      if (element.hidden) return;
      setOverflowing(element.scrollWidth > element.clientWidth);
    });
  };
  const unavailable = !approval.answerable;
  const disabled = responding || unavailable;

  function decide(decision: Decision) {
    if (disabled) return;
    setChosen(decision);
    onDecide(decision);
  }

  return (
    <section
      aria-label={title}
      aria-busy={responding}
      className={cn(
        BOTS_THEME.chatCard,
        "flex min-w-0 flex-col gap-3 p-3",
        !unavailable && "sm:flex-row sm:items-center sm:gap-4",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          aria-hidden
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full",
            accent.soft,
            accent.text,
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-sm wrap-break-word text-foreground">{title}</p>
          {detail ? (
            <div className="flex min-w-0 items-center gap-1">
              {/* Hidden while the full detail shows below, so the command never reads twice. */}
              <span
                ref={measureDetail}
                data-approval-detail
                hidden={expanded}
                className="block min-w-0 flex-1 overflow-hidden font-mono text-xs text-ellipsis whitespace-pre text-muted-foreground"
              >
                {visibleDetail(detail, false)}
              </span>
              {expandable ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  className="-my-1 inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => setExpanded(!expanded)}
                >
                  {approval.kind === "command" ? gt`Full command` : gt`Full details`}
                  <ChevronDownIcon
                    aria-hidden
                    className={cn("size-3.5", expanded && "rotate-180")}
                  />
                </button>
              ) : null}
            </div>
          ) : null}
          {detail && expanded ? (
            <pre
              id={detailId}
              tabIndex={0}
              data-approval-full-detail
              className="mt-1 max-h-60 min-w-0 overflow-auto rounded-lg bg-foreground/5 px-2.5 py-2 font-mono text-xs whitespace-pre-wrap break-all text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {visibleDetail(detail, true)}
            </pre>
          ) : null}
        </div>
      </div>
      <div
        className={cn(
          "flex min-w-0 items-center gap-x-3 gap-y-2",
          unavailable ? "flex-wrap justify-between sm:pl-11" : "shrink-0 justify-end",
        )}
      >
        {unavailable ? (
          <p id={unavailableId} className="min-w-0 text-xs wrap-break-word text-muted-foreground">
            {gt`This approval can't be answered here.`}
          </p>
        ) : responding && chosen === null ? (
          <Spinner size="sm" tone="muted" aria-hidden />
        ) : null}
        <div
          className={cn("flex shrink-0 items-center justify-end gap-2", unavailable && "ml-auto")}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-describedby={unavailable ? unavailableId : undefined}
            onClick={() => decide("decline")}
          >
            {responding && chosen === "decline" ? <Spinner aria-hidden /> : null}
            {generic ? gt`Decline` : gt`Don't allow`}
          </Button>
          <button
            type="button"
            disabled={disabled}
            aria-describedby={unavailable ? unavailableId : undefined}
            className={accentButtonClassName(accent)}
            onClick={() => decide("accept")}
          >
            {responding && chosen === "accept" ? <Spinner aria-hidden /> : null}
            {generic ? gt`Approve` : gt`Allow`}
          </button>
        </div>
      </div>
    </section>
  );
}
