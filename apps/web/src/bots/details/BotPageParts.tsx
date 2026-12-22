import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, useId } from "react";

import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../screen/botsTheme";

/**
 * One block of the bot page: a grey label with an optional action at its end, one white card,
 * and an optional grey note under it. The card is a region named by the label, else by `name`.
 */
export function PageSection({
  label,
  name,
  action,
  note,
  testId,
  className,
  children,
}: {
  label?: ReactNode;
  name?: string;
  action?: ReactNode;
  note?: ReactNode;
  testId?: string;
  className?: string;
  children: ReactNode;
}): React.ReactElement {
  const headingId = useId();
  return (
    <div className={cn("flex min-w-0 flex-col", label === undefined ? "mt-6.5" : null, className)}>
      {label === undefined ? null : (
        <div className="mx-1 mt-6.5 mb-2 flex min-w-0 items-baseline justify-between gap-3 text-sm text-muted-foreground">
          <h3 id={headingId} className="min-w-0 truncate font-normal">
            {label}
          </h3>
          {action}
        </div>
      )}
      <section
        aria-label={label === undefined ? name : undefined}
        aria-labelledby={label === undefined ? undefined : headingId}
        data-testid={testId}
        className={cn(BOTS_THEME.pageCard, "flex min-w-0 flex-col")}
      >
        {children}
      </section>
      {note ? <p className={BOTS_THEME.pageNote}>{note}</p> : null}
    </div>
  );
}

/** The quiet text button at the end of a section's label: "Add", "Link apps". */
export const PAGE_LABEL_ACTION =
  "-my-1 shrink-0 rounded-md px-1 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-64";

export function PageLabelAction({
  children,
  onClick,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  /** Accessible name when the visible word alone is ambiguous ("Add" what). */
  label?: string;
}): React.ReactElement {
  return (
    <button type="button" aria-label={label} className={PAGE_LABEL_ACTION} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * One row of a bot page card: an optional icon, the label, a grey value, then a chevron when the
 * row opens something, or `end` (a switch).
 */
export function PageRow({
  icon,
  label,
  value,
  end,
  onOpen,
  wrap = false,
  testId,
  className,
}: {
  icon?: ReactNode;
  label: ReactNode;
  value?: ReactNode;
  end?: ReactNode;
  onOpen?: () => void;
  /** Let a long label wrap instead of cutting it short. */
  wrap?: boolean;
  testId?: string;
  className?: string;
}): React.ReactElement {
  const content = (
    <>
      {icon}
      <span className={cn("min-w-0 flex-1", wrap ? "wrap-break-word" : "truncate")}>{label}</span>
      {value === undefined || value === null ? null : (
        <span className="max-w-[60%] min-w-0 shrink-0 truncate text-muted-foreground">{value}</span>
      )}
      {onOpen ? <ChevronRightIcon aria-hidden className={BOTS_THEME.pageChevron} /> : null}
      {end}
    </>
  );
  if (!onOpen) {
    return (
      <div data-testid={testId} className={cn(BOTS_THEME.pageRow, className)}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      className={cn(BOTS_THEME.pageRow, BOTS_THEME.pageRowAction, className)}
      onClick={onOpen}
    >
      {content}
    </button>
  );
}

/** An empty card's one centered grey line, and an optional smaller hint under it. */
export function PageEmpty({
  children,
  hint,
}: {
  children: ReactNode;
  hint?: ReactNode;
}): React.ReactElement {
  if (hint === undefined) {
    return (
      <p className={cn("px-4.5 py-4.5 text-center wrap-break-word", BOTS_THEME.pageText)}>
        {children}
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1 px-4.5 py-4.5 text-center wrap-break-word">
      <p className={BOTS_THEME.pageText}>{children}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
