import { useGT } from "gt-react";

import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";
import { useTheme } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../screen/botsTheme";

const CARD = cn(BOTS_THEME.card, "flex w-80 max-w-full min-w-0 items-center gap-3 px-3.5 py-3");
const ACTIVE_CARD = cn(
  CARD,
  "text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
);

/** A file attachment as a card row; it opens the file through `onOpen`, or else `href`. */
export function BotFileCard({
  name,
  sizeLabel,
  href,
  onOpen,
}: {
  name: string;
  sizeLabel: string;
  href?: string | undefined;
  onOpen?: (() => void) | undefined;
}): React.ReactElement {
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const body = (
    <>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
        <PierreEntryIcon pathValue={name} kind="file" theme={resolvedTheme} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-(length:--bots-text-body,0.9375rem) font-medium">
          {name}
        </span>
        <span className="block truncate text-sm text-muted-foreground tabular-nums">
          {sizeLabel}
        </span>
      </span>
    </>
  );
  if (onOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={gt`Open ${{ name }}`}
        data-bot-file-card=""
        className={ACTIVE_CARD}
      >
        {body}
      </button>
    );
  }
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={gt`Open ${{ name }}`}
      data-bot-file-card=""
      className={ACTIVE_CARD}
    >
      {body}
    </a>
  ) : (
    <div data-bot-file-card="" className={CARD}>
      {body}
    </div>
  );
}
