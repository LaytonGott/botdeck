import { commandProgramName } from "@t3tools/client-runtime/work-log/command-label";
import { summarizeToolGroup } from "@t3tools/client-runtime/work-log/presentation";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  AppWindowIcon,
  BellIcon,
  BrainIcon,
  CheckIcon,
  ChevronRightIcon,
  FileIcon,
  FileTextIcon,
  InfoIcon,
  ListChecksIcon,
  SendIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { cn } from "~/lib/utils";

import { botNeedsYou } from "../attention/needsYou";
import type { Bot } from "../botRoster";
import { botAccent } from "../screen/botsTheme";
import type { BotChatDetailsItem, BotDetailStep } from "./botChatItems";

const VISIBLE_STEPS = 30;

type StepLook = "thinking" | "tool" | "plan" | "page" | "app" | "sent" | "event" | "system";

const STEP_ICONS: Record<StepLook, LucideIcon> = {
  thinking: BrainIcon,
  tool: WrenchIcon,
  plan: ListChecksIcon,
  page: FileTextIcon,
  app: AppWindowIcon,
  sent: SendIcon,
  event: BellIcon,
  system: InfoIcon,
};

function stepLook(step: BotDetailStep): StepLook {
  switch (step.kind) {
    case "work":
      return step.tone === "thinking" ? "thinking" : "tool";
    case "html":
      return "page";
    default:
      return step.kind;
  }
}

function splitPath(path: string): { name: string; folder: string } {
  const trimmed = path.replace(/[/\\]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return { name: trimmed.slice(cut + 1), folder: cut > 0 ? trimmed.slice(0, cut) : "" };
}

function PulseDot({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full motion-safe:animate-status-pulse", className)}
    />
  );
}

function technicalLabel(value: string) {
  return /[\\/\r\n`{}]|(?:^|\s)(?:powershell|pwsh|cmd|bash|sh)(?:\.exe)?\s|__|^(?:mcp|functions)[.:]/i.test(
    value,
  );
}

function useActivityLabel(step: BotDetailStep | undefined) {
  const gt = useGT();
  const resolve = useMessages();
  if (!step) return gt`Activity`;
  const work = step.work;
  const running = step.status === "running";
  const failed = step.status === "failed" || step.tone === "error";
  const command = work?.command ?? work?.rawCommand;
  if (command || work?.itemType === "command_execution") {
    if (failed) return gt`Failed command`;
    // Use only the file that was actually read, never the currently selected revision.
    if (command && /\b(?:Get-Content|cat|type)\b/i.test(command)) {
      const revision = /\bdraft_v([1-9]\d*)\.txt\b/i.exec(command)?.[1];
      if (revision && /\bruns[\\/]+[a-z0-9_-]{1,40}[\\/]/i.test(command)) {
        return running
          ? gt`Checking revision ${{ revision }}…`
          : gt`Checked revision ${{ revision }}`;
      }
    }
    if (command && /\bxw[\\/]xw\.py\s+(draft|revise)\b/.test(command)) {
      return running ? gt`Writing draft…` : gt`Wrote a draft`;
    }
    const program = command && commandProgramName(command)?.toLowerCase();
    switch (program) {
      case "get-content":
      case "cat":
      case "head":
      case "tail":
        return running ? gt`Reading…` : gt`Read files`;
      case "select-string":
      case "rg":
      case "grep":
      case "find":
      case "get-childitem":
      case "ls":
        return running ? gt`Searching project files…` : gt`Searched files`;
    }
    return running ? gt`Running command` : gt`Ran command`;
  }
  if (work?.itemType === "file_search")
    return running ? gt`Searching project files…` : gt`Searched files`;
  if (running) return gt`Working…`;
  if (work?.itemType === "web_search") return gt`Searched the web`;
  if (work?.itemType === "file_change") return gt`Edited files`;
  if (work?.itemType === "dynamic_tool") {
    const title = work.structuredPayload?.title?.trim();
    if (title && !technicalLabel(title)) return title;
    return summarizeToolGroup([work], resolve).summary || gt`Used a tool`;
  }
  const fallback: Record<StepLook, string> = {
    thinking: gt`Thinking`,
    tool: gt`Used a tool`,
    plan: gt`Made a plan`,
    page: gt`Made a page`,
    app: gt`Opened an app`,
    sent: gt`Sent a message`,
    event: gt({ context: "an activity in the bot's work log" })`Update`,
    system: gt({ context: "a system message in the bot's work log" })`Note`,
  };
  return step.label && !technicalLabel(step.label) ? step.label : fallback[stepLook(step)];
}

function StepRow({
  step,
  accentDot,
  summary,
}: {
  step: BotDetailStep;
  accentDot: string;
  summary: string | null;
}) {
  const gt = useGT();
  const label = useActivityLabel(step);
  const Icon = STEP_ICONS[stepLook(step)];
  const failed = step.status === "failed" || step.tone === "error";
  const text =
    step.status === "done" && label === summary
      ? step.work?.command && /\bdraft_v[1-9]\d*\.txt\b/i.test(step.work.command)
        ? gt`Read files`
        : gt`Completed`
      : label;
  return (
    <li className="min-w-0 py-0.5" data-step-status={step.status ?? "none"}>
      <div className="flex min-w-0 items-center gap-2">
        {failed ? (
          <XIcon
            aria-label={gt`Failed`}
            className="size-3.5 shrink-0 text-destructive-foreground"
          />
        ) : step.status === "running" ? (
          <PulseDot className={accentDot} />
        ) : step.status === "done" ? (
          <CheckIcon aria-label={gt`Done`} className="size-3.5 shrink-0" />
        ) : (
          <Icon aria-hidden className="size-3.5 shrink-0" />
        )}
        <span className="min-w-0 truncate text-foreground/80" data-step-label>
          {text}
        </span>
      </div>
    </li>
  );
}

function TechnicalDetails({ steps }: { steps: readonly BotDetailStep[] }) {
  const raw = steps
    .map((step) => {
      const command = step.work?.rawCommand ?? step.work?.command;
      const detail = step.detail === step.work?.command ? null : step.detail;
      const label =
        step.label &&
        (technicalLabel(step.label) ||
          step.work?.itemType === "dynamic_tool" ||
          (steps.length > 1 && (detail || command)))
          ? step.label
          : null;
      return [...new Set([step.progress, label, command, detail].filter(Boolean))].join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
  return raw ? (
    <details className="group/technical min-w-0">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm py-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <T>Technical details</T>
        <ChevronRightIcon
          aria-hidden
          className="size-3 transition-transform group-open/technical:rotate-90"
        />
      </summary>
      <pre
        data-step-detail
        className="my-1 max-h-56 max-w-full overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all select-text"
      >
        {raw}
      </pre>
    </details>
  ) : null;
}

export function BotWorkDetails({
  item,
  bot,
}: {
  item: BotChatDetailsItem;
  bot: Bot;
  chatRef: ScopedThreadRef;
}): React.ReactElement | null {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const accent = botAccent(bot.manifest);
  const { steps, filesChanged } = item;
  // A pending question or approval pauses the turn; the card below already asks for the user.
  const waiting = item.running && botNeedsYou({ chat: bot.chat, latest: null }) !== null;
  const hidden = showAll ? 0 : Math.max(0, steps.length - VISIBLE_STEPS);
  const visibleSteps = hidden > 0 ? steps.slice(hidden) : steps;
  const label = useActivityLabel(
    item.running
      ? steps.findLast((step) => step.status === "running")
      : (steps.findLast(
          (step) => step.tone !== "thinking" && step.work?.itemType !== "checkpoint",
        ) ?? steps.at(-1)),
  );
  const summary =
    filesChanged.length > 0 && !item.running
      ? gt`${plural(
          { count: filesChanged.length },
          {
            one: part`${{ count: filesChanged.length }} file changed`,
            other: part`${{ count: filesChanged.length }} files changed`,
          },
        )}`
      : label;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex min-w-0 max-w-full flex-col items-start"
      data-testid="bot-work-details"
    >
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="inline-flex max-w-full items-center gap-1 rounded-sm py-1 text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          />
        }
      >
        {waiting ? (
          <span className="truncate font-medium text-foreground">{gt`Your turn`}</span>
        ) : item.failed ? (
          <span className="truncate text-destructive-foreground">{gt`Something went wrong`}</span>
        ) : (
          <>
            {item.running && <PulseDot className={accent.dot} />}
            <span className="truncate">{summary}</span>
          </>
        )}
        <ChevronRightIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="w-full min-w-0">
        <div className="ms-1 mt-1 flex min-w-0 flex-col gap-2 border-s border-border ps-3 pb-1 text-xs text-muted-foreground">
          {hidden > 0 ? (
            <Button
              variant="ghost-muted"
              size="xs"
              className="self-start"
              onClick={() => setShowAll(true)}
            >
              {gt`Show all ${{ count: steps.length }} steps`}
            </Button>
          ) : null}
          <ol className="flex min-w-0 flex-col gap-1" aria-label={gt`Steps`}>
            {visibleSteps.map((step) => (
              <StepRow
                key={step.id}
                step={step}
                accentDot={accent.dot}
                summary={steps.length === 1 && !item.failed ? summary : null}
              />
            ))}
          </ol>
          {filesChanged.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-1">
              <p className="font-medium text-foreground/80">{gt`Files changed`}</p>
              <ul className="flex min-w-0 flex-col" aria-label={gt`Files changed`}>
                {filesChanged.map((path) => {
                  const { name, folder } = splitPath(path);
                  return (
                    <li key={path} className="flex min-w-0 items-center gap-2 py-0.5">
                      <FileIcon aria-hidden className="size-3.5 shrink-0" />
                      <span className="shrink truncate text-foreground/80">{name}</span>
                      {folder ? <span className="min-w-0 flex-1 truncate">{folder}</span> : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          <TechnicalDetails steps={visibleSteps} />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
