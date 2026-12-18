import { part, plural, T, useGT } from "gt-react";

import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel } from "../BotEditRows";
import type { DataCard, DataDocument } from "./botEnvironment";

/** JSON and JSON Lines as cards: one per record or top-level item, each field labeled by its key. */
export function EnvironmentDataView({ data }: { data: DataDocument }): React.ReactElement {
  const gt = useGT();
  const empty = data.sections.every((section) => section.cards.length === 0);
  if (empty) {
    return (
      <div className={cn(BOTS_THEME.card, "px-4 py-4 text-sm text-muted-foreground")}>
        <T>Nothing here yet.</T>
      </div>
    );
  }
  return (
    <div data-testid="bot-env-data" className="flex min-w-0 flex-col gap-4">
      {data.badLines > 0 ? (
        <p className="px-1 text-xs text-muted-foreground">
          {gt`${plural(
            { count: data.badLines },
            {
              one: part`${{ count: data.badLines }} line is not valid data and shows as plain text.`,
              other: part`${{ count: data.badLines }} lines are not valid data and show as plain text.`,
            },
          )}`}
        </p>
      ) : null}
      {data.sections.map((section, index) => (
        <div key={section.title ?? `section-${index}`} className="flex min-w-0 flex-col gap-2">
          {section.title !== null || data.sections.length === 1 ? (
            <BotCardLabel
              end={
                section.cards.length < section.total ? (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {gt`First ${{ shown: section.cards.length }} of ${{ total: section.total }}`}
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-muted-foreground">{section.total}</span>
                )
              }
            >
              {section.title ?? gt`Records`}
            </BotCardLabel>
          ) : null}
          {section.cards.map((card, cardIndex) => (
            // Records have no stable id of their own; their place in the file is the key.
            // oxlint-disable-next-line react/no-array-index-key -- records are read-only and never reorder in place
            <RecordCard key={cardIndex} card={card} />
          ))}
        </div>
      ))}
    </div>
  );
}

function RecordCard({ card }: { card: DataCard }) {
  return (
    <div
      data-testid="bot-env-record"
      className={cn(BOTS_THEME.card, "flex min-w-0 flex-col gap-2.5 px-4 py-3")}
    >
      {card.title !== null ? <p className="text-sm font-medium">{card.title}</p> : null}
      {card.fields.map((field, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- a record's fields keep their order
        <div key={index} className="flex min-w-0 flex-col gap-0.5">
          {field.key !== null ? (
            <span className="text-xs text-muted-foreground">{field.key}</span>
          ) : null}
          {field.code ? (
            <pre className="overflow-x-auto font-mono text-xs leading-5 text-foreground/90">
              {field.value}
            </pre>
          ) : (
            <p className="text-sm leading-6 whitespace-pre-wrap wrap-break-word">
              {field.value === "" ? " " : field.value}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
