import { type ReactNode, useId } from "react";

import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../screen/botsTheme";
import { BotCardLabel } from "./BotEditRows";

/**
 * One block of the bot page: a small grey label with an optional action at its end, over one
 * calm rounded card. The card is a region named by the label, or by `name` when it has none.
 */
export function BotSection({
  label,
  name,
  action,
  testId,
  className,
  children,
}: {
  label?: ReactNode;
  name?: string;
  action?: ReactNode;
  testId?: string;
  className?: string;
  children: ReactNode;
}): React.ReactElement {
  const headingId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {label === undefined ? null : (
        <BotCardLabel id={headingId} end={action}>
          {label}
        </BotCardLabel>
      )}
      <section
        aria-label={label === undefined ? name : undefined}
        aria-labelledby={label === undefined ? undefined : headingId}
        data-testid={testId}
        className={cn(BOTS_THEME.card, "flex min-w-0 flex-col", className)}
      >
        {children}
      </section>
    </div>
  );
}

/** The quiet text button at the end of a section's label, such as "Edit" or "Open". */
export function BotSectionAction({
  children,
  onClick,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  /** Accessible name when the visible word alone is ambiguous ("Edit" what). */
  label?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-label={label}
      className="-my-1 shrink-0 rounded-md px-1 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** An empty card's one centered grey line. */
export function BotSectionEmpty({ children }: { children: ReactNode }): React.ReactElement {
  return (
    <p className="px-4 py-5 text-center text-sm text-muted-foreground wrap-break-word">
      {children}
    </p>
  );
}
