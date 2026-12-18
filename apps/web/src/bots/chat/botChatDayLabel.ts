import { parseTimestampDate } from "~/timestampFormat";

export type BotChatDayLabel =
  | { readonly kind: "today" }
  | { readonly kind: "yesterday" }
  | { readonly kind: "date"; readonly text: string };

function localDayIndex(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

/** The day separator for a chat item at `at`, seen at `nowMs`, in the host's time zone. */
export function botChatDayLabel(at: string, nowMs: number, locale?: string): BotChatDayLabel {
  const date = parseTimestampDate(at);
  if (!date) return { kind: "date", text: "" };
  const now = new Date(nowMs);
  const diff = localDayIndex(now) - localDayIndex(date);
  if (diff === 0) return { kind: "today" };
  if (diff === 1) return { kind: "yesterday" };
  const text = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
  return { kind: "date", text };
}
