import type { TimelineEntry, WorkLogEntry, WorkLogToolLifecycleStatus } from "~/session-logic";
import type { ChatAttachment, ChatMessage } from "~/types";

export type BotChatMessageSource = "you" | "routine" | "other" | "bot";

export interface BotChatMessageItem {
  readonly kind: "message";
  readonly id: string;
  readonly role: "user" | "bot";
  readonly source: BotChatMessageSource;
  readonly text: string;
  readonly at: string;
  readonly streaming: boolean;
  readonly attachments: ReadonlyArray<ChatAttachment>;
}

export type BotDetailStepKind = "work" | "plan" | "html" | "app" | "sent" | "event" | "system";

export interface BotDetailStep {
  readonly id: string;
  readonly kind: BotDetailStepKind;
  readonly work?: WorkLogEntry;
  readonly progress?: string;
  readonly label: string | null;
  readonly detail: string | null;
  readonly tone: "thinking" | "tool" | "info" | "error";
  readonly status: "running" | "done" | "failed" | null;
  readonly changedFiles: ReadonlyArray<string>;
}

export interface BotChatDetailsItem {
  readonly kind: "details";
  readonly id: string;
  readonly at: string;
  readonly steps: ReadonlyArray<BotDetailStep>;
  readonly filesChanged: ReadonlyArray<string>;
  readonly running: boolean;
  readonly failed: boolean;
}

export interface BotChatDayItem {
  readonly kind: "day";
  readonly id: string;
  readonly at: string;
}

export type BotChatItem = BotChatDayItem | BotChatMessageItem | BotChatDetailsItem;

function messageSource(message: ChatMessage): BotChatMessageSource {
  if (message.role === "assistant") return "bot";
  if (message.scheduledTaskId) return "routine";
  if (message.senderThreadId || message.linkedSender) return "other";
  return "you";
}

function workStatus(status: WorkLogToolLifecycleStatus | undefined): BotDetailStep["status"] {
  switch (status) {
    case "inProgress":
      return "running";
    case "completed":
      return "done";
    case "failed":
    case "declined":
    case "stopped":
      return "failed";
    default:
      return null;
  }
}

function chatRow(entry: TimelineEntry): BotChatMessageItem | BotDetailStep | null {
  const { id } = entry;
  const step = {
    id,
    label: null,
    detail: null,
    tone: "info",
    status: null,
    changedFiles: [],
  } as const;
  switch (entry.kind) {
    case "message": {
      const { message } = entry;
      if (message.role === "system") return { ...step, kind: "system", detail: message.text };
      const bot = message.role === "assistant";
      if (bot && message.text === "" && !message.streaming) return null;
      return {
        kind: "message",
        id,
        role: bot ? "bot" : "user",
        source: messageSource(message),
        text: message.text,
        at: entry.createdAt,
        streaming: message.streaming,
        attachments: message.attachments ?? [],
      };
    }
    case "work": {
      const work = entry.entry;
      return {
        kind: "work",
        id,
        work,
        label: work.label,
        detail: work.detail ?? work.command ?? null,
        tone: work.tone,
        status: workStatus(work.toolLifecycleStatus),
        changedFiles: work.changedFiles ?? [],
      };
    }
    case "proposed-plan":
      return {
        ...step,
        kind: "plan",
        detail: entry.proposedPlan.planMarkdown.trimStart().split("\n", 1)[0]?.trim() || null,
      };
    case "html-render":
      return { ...step, kind: "html" };
    case "mcp-app":
      return { ...step, kind: "app" };
    case "sent-message":
      return { ...step, kind: "sent", detail: entry.text };
    case "event":
      return { ...step, kind: "event" };
  }
}

export function toBotChatItems(
  entries: ReadonlyArray<TimelineEntry>,
  options?: { readonly timeZone?: string },
): BotChatItem[] {
  const items: BotChatItem[] = [];
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: options?.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  let previousDay: string | undefined;
  function append(item: BotChatMessageItem | BotChatDetailsItem) {
    const day = date.format(new Date(item.at));
    if (day !== previousDay) {
      items.push({ kind: "day", id: `day:${day}`, at: item.at });
      previousDay = day;
    }
    items.push(item);
  }

  let group: { at: string; steps: BotDetailStep[] } | undefined;
  function flushDetails() {
    if (!group) return;
    const { steps, at } = group;
    append({
      kind: "details",
      id: `details:${steps[0]!.id}`,
      at,
      steps,
      filesChanged: [...new Set(steps.flatMap((step) => step.changedFiles))],
      running: steps.some((step) => step.status === "running"),
      failed: steps.some((step) => step.status === "failed" || step.tone === "error"),
    });
    group = undefined;
  }
  let progress: string | undefined;
  for (const [index, entry] of entries.entries()) {
    // Only fold explicit provider progress into the adjacent tool call in the same run.
    // Plain replies, attachments, and standalone commentary remain in the conversation.
    const projected = entry.kind === "message" ? entry.projectedItem?.item : undefined;
    const next = entries[index + 1];
    if (
      projected?.type === "assistant_message" &&
      projected.phase === "commentary" &&
      entry.kind === "message" &&
      !entry.message.attachments?.length &&
      projected.runId &&
      next?.kind === "work" &&
      next.entry.runId === projected.runId
    ) {
      progress = entry.message.text;
      continue;
    }
    const row = chatRow(entry);
    if (!row) continue;
    if (row.kind === "message") {
      flushDetails();
      append(row);
    } else {
      group ??= { at: entry.createdAt, steps: [] };
      group.steps.push(progress ? { ...row, progress } : row);
      progress = undefined;
    }
  }
  flushDetails();
  return items;
}
