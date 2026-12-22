import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Dialog, DialogPopup, DialogTitle, DialogDescription } from "~/components/ui/dialog";
import {
  BrainIcon,
  ChevronRightIcon,
  MessagesSquareIcon,
  NotebookPenIcon,
  SlidersHorizontalIcon,
  Undo2Icon,
} from "lucide-react";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { WritingMemory, useWritingMemory } from "./WritingMemory";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { Fragment, useContext } from "react";
import { postTime, OpenPost, PostScope, postTurn, type Post } from "./postScope";
import { readRunMeta } from "./xDraftFence";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { getClientSettings } from "~/hooks/useSettings";
import { newMessageId } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { hasNotificationSound, playNotificationSound } from "~/threadNotifications";

import type { Bot } from "../../botRoster";
import { roomNotificationTarget } from "../../rooms/roomNotification";
import { useOpenBot } from "../../screen/useSelectedBot";
import { buildBotMessageInput } from "../botComposerSend";
import { useBotModel } from "../useBotModel";
import { parseFile, useBotFile, xDraftFileQuery } from "./XDraftCard";
import { useXWriterConfig, xAccount, type XWriterConfig } from "./xWriterConfig";

type Round = Post;
type Props = { bot: Bot; chatRef: ScopedThreadRef };
const queuePath = "runs/queue.jsonl";

function rounds(raw: string | null, config: XWriterConfig | null) {
  const byPost = new Map<string, Round>();
  for (const line of (raw ?? "").split("\n")) {
    const row = parseFile<Round>(line);
    if (
      row &&
      typeof row.account === "string" &&
      xAccount(config, row.account) &&
      (row.count === undefined || row.count === 1 || row.count === 2 || row.count === 3) &&
      typeof row.batch === "string" &&
      /^[a-zA-Z0-9_-]{1,110}$/.test(row.batch)
    )
      byPost.set(roundKey(row), row);
  }
  return [...byPost.values()];
}

function roundKey(round: Round) {
  return round.account + "/" + round.batch;
}

/** Pings for new rounds, only for a bot whose folder has a valid xwriter.json. */
export function RoundNotifications({ bot }: { bot: Bot }) {
  const config = useXWriterConfig(bot);
  return config ? <QueuePings bot={bot} config={config} /> : null;
}

function QueuePings({ bot, config }: { bot: Bot; config: XWriterConfig }) {
  const gt = useGT();
  const open = useOpenBot();
  const { environmentId, projectId } = bot.ref;
  const cwd = bot.project.workspaceRoot;
  const raw = useBotFile(environmentId, cwd, queuePath);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scheduled jobs publish outside chat, including while another bot is open.
  useEffect(() => {
    const timer = setInterval(
      () => appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, queuePath)),
      2000,
    );
    return () => clearInterval(timer);
  }, [environmentId, cwd]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- deliver each new queue entry once on this device.
  useEffect(() => {
    if (!raw) return;
    const entries = rounds(raw, config);
    const key = `x-writer:ping:${environmentId}:${projectId}`;
    const last = localStorage.getItem(key);
    const seen = entries.findIndex((item) => roundKey(item) === last || item.batch === last);
    if (seen < 0) {
      const newest = entries.at(-1);
      if (newest) localStorage.setItem(key, roundKey(newest));
      return;
    }
    for (const row of entries.slice(seen + 1)) {
      const { notificationMode: mode, inAppNotificationsEnabled } = getClientSettings();
      const title = gt`New X post ready`;
      const handle = xAccount(config, row.account)?.handle ?? row.account;
      const body =
        (row.count ?? 3) === 3
          ? gt`3 drafts for ${{ handle }}`
          : handle + " · " + gt`Open post chat`;
      const target = roomNotificationTarget({
        mode,
        inAppNotificationsEnabled,
        focused: document.hasFocus(),
        visible: document.visibilityState === "visible",
        activeRoomKey: null,
        roomKey: row.batch,
        permission: typeof Notification === "undefined" ? "unsupported" : Notification.permission,
      });
      localStorage.setItem(key, roundKey(row));
      if (target === "none") continue;
      if (target === "desktop") {
        try {
          const ping = new Notification(title, { body, tag: key + roundKey(row), silent: true });
          ping.onclick = () => {
            ping.close();
            window.focus();
            void window.desktopBridge?.revealWindow().catch(() => undefined);
            open(bot.ref);
          };
        } catch {
          toastManager.add({ type: "info", title, description: body });
        }
      } else {
        toastManager.add({
          type: "success",
          title,
          description: body,
          actionProps: { children: gt`Open writer`, onClick: () => open(bot.ref) },
        });
      }
      if (hasNotificationSound(mode))
        void playNotificationSound("input", () =>
          hasNotificationSound(getClientSettings().notificationMode),
        );
    }
  }, [raw, config, environmentId, projectId, bot.ref, open, gt]);
  return null;
}

export function PostRow({
  bot,
  round,
  handle,
  showHandle,
  onSelect,
}: {
  bot: Bot;
  round: Round;
  handle: string | undefined;
  showHandle: boolean;
  onSelect: () => void;
}) {
  const writer = useContext(OpenPost);
  const gt = useGT();
  const text = useBotFile(
    bot.ref.environmentId,
    bot.project.workspaceRoot,
    `runs/${round.account}/${round.batch}-a1/draft.txt`,
  );
  const title = text?.trim().split("\n")[0] || gt`Open post chat`;
  const time = postTime(round.batch);
  return (
    <SharedTooltipTrigger
      label={handle ? `${handle} \u00b7 ${title}` : title}
      render={
        <button
          type="button"
          className="flex min-w-0 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"

          onClick={() => {
            onSelect();
            writer?.open({ ...round, index: 1 });
          }}
        >
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {showHandle && (
            <span className="w-28 max-w-[35%] shrink-0 truncate text-xs text-muted-foreground">
              {handle}
            </span>
          )}
          {time && (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{time}</span>
          )}
        </button>
      }
    />
  );
}

function postDate(batch: string) {
  const day = batch.slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return "";
  const date = new Date(day + "T00:00:00");
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

export function XDraftQueue({ bot, chatRef }: Props) {
  const gt = useGT();
  const config = useXWriterConfig(bot);
  const raw = useBotFile(chatRef.environmentId, bot.project.workspaceRoot, queuePath);
  const entries = rounds(raw, config).reverse();
  const [limit, setLimit] = useState(10);
  const state = useWritingMemory(bot, config);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"queue" | "rules" | "memory" | null>(null);
  const mixed = entries.some((entry) => entry.account !== entries[0]?.account);
  const [chosen, setAccount] = useState("");
  const pending = state.pending.length;
  const label = gt`X writer`;
  const memoryLabel = gt`Writing memory`;
  const sections = [
    { id: "queue", label: gt`Post chats`, icon: MessagesSquareIcon },
    { id: "rules", label: gt`Writer rules`, icon: SlidersHorizontalIcon },
    ...(state.library ? [{ id: "memory", label: memoryLabel, icon: BrainIcon } as const] : []),
  ] as const;
  const title = sections.find((section) => section.id === tab)?.label ?? label;
  if (!config) return null;
  const accounts = config.accounts;
  const account = xAccount(config, chosen)?.key ?? accounts[0]!.key;
  const handleOf = (key: string) => xAccount(config, key)?.handle ?? key;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <SharedTooltipTrigger
          label={pending ? `${memoryLabel} (${pending})` : label}
          render={
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm-pill"
                  className="pointer-events-auto relative shrink-0"
                />
              }
              aria-label={label}
            >
              <NotebookPenIcon aria-hidden />
              {pending > 0 && (
                <>
                  <span
                    aria-hidden
                    data-writer-pending=""
                    className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-primary ring-2 ring-background"
                  />
                  <span className="sr-only">
                    {memoryLabel} ({pending})
                  </span>
                </>
              )}
            </PopoverTrigger>
          }
        />
        <PopoverPopup
          align="end"
          sideOffset={8}
          padding="none"
          touchBackdrop
          aria-label={label}
          className="w-56 max-w-[calc(100vw-1.5rem)]"
        >
          <div className="flex w-full flex-col gap-0.5 p-1">
            {sections.map(({ id, label: name, icon: Icon }) => (
              <Button
                key={id}
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  setOpen(false);
                  setLimit(10);
                  if (id === "rules") setAccount(entries[0]?.account ?? account);
                  setTab(id);
                }}
              >
                <Icon className="size-4 text-muted-foreground" />
                {name}
                {id === "queue" && (
                  <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                    {entries.length}
                  </span>
                )}
                {id === "memory" && pending > 0 && (
                  <span className="ml-auto rounded-full bg-primary/10 px-1.5 text-xs tabular-nums text-primary">
                    {pending}
                  </span>
                )}
              </Button>
            ))}
          </div>
        </PopoverPopup>
      </Popover>
      <Dialog
        open={tab !== null}
        onOpenChange={(value) => {
          if (!value) setTab(null);
        }}
      >
        <DialogPopup
          bottomStickOnMobile={false}
          closeButtonSize="icon-sm"
          className="max-h-[min(85dvh,46rem)] max-w-[39rem] overflow-hidden"
        >
          <div data-writer-content="" className="flex min-h-0 flex-col bg-popover">
            {tab === "memory" ? (
              <WritingMemory
                key={JSON.stringify([state.pending[0]?.id, state.raw])}
                state={state}
              />
            ) : (
              <>
                <div className="shrink-0 border-b border-border/70 px-5 py-4 pr-12 sm:px-6 sm:pr-14">
                  <DialogTitle>{title}</DialogTitle>
                  {tab === "queue" && entries.length > 0 && !mixed && (
                    <DialogDescription className="mt-1">
                      {handleOf(entries[0]!.account)}
                    </DialogDescription>
                  )}
                </div>
                {tab === "queue" && (
                  <div className="min-h-0 overflow-y-auto overscroll-contain px-2 pb-3 sm:px-3">
                    {entries.length === 0 && (
                      <p className="py-8 text-center text-sm text-muted-foreground">{gt`Your next round will appear here.`}</p>
                    )}
                    {entries.slice(0, limit).map((round, index) => {
                      const previous = entries[index - 1];
                      const date =
                        (!previous || round.batch.slice(0, 10) !== previous.batch.slice(0, 10)) &&
                        postDate(round.batch);
                      return (
                        <Fragment key={roundKey(round)}>
                          {date && (
                            <h3 className="px-3 pt-4 pb-1.5 text-xs font-medium text-muted-foreground">
                              {date}
                            </h3>
                          )}
                          <PostRow
                            round={round}
                            bot={bot}
                            showHandle={mixed}
                            handle={mixed ? xAccount(config, round.account)?.handle : undefined}
                            onSelect={() => setTab(null)}
                          />
                        </Fragment>
                      );
                    })}
                    {entries.length > limit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-2 w-full"
                        onClick={() => setLimit(limit + 10)}
                      >{gt`Older`}</Button>
                    )}
                  </div>
                )}
                {tab === "rules" && (
                  <>
                    {accounts.length > 1 && (
                      <div className="flex shrink-0 px-5 pt-4 sm:px-6">
                        <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
                          {accounts.map((entry) => (
                            <SharedTooltipTrigger
                              key={entry.key}
                              label={entry.name}
                              render={
                                <button
                                  type="button"
                                  aria-pressed={entry.key === account}
                                  onClick={() => setAccount(entry.key)}
                                  className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-popover aria-pressed:text-foreground aria-pressed:shadow-xs focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                >
                                  {entry.handle}
                                </button>
                              }
                            />
                          ))}
                        </div>
                      </div>
                    )}
                    <Rules key={account} bot={bot} chatRef={chatRef} account={account} />
                  </>
                )}
              </>
            )}
          </div>
        </DialogPopup>
      </Dialog>
    </>
  );
}

type History = { system_prompt: string; timestamp: string; action: string };
type State = { system_prompt: string; prompt_history: History[]; dismissed?: string };
type Proposal = { id: string; error?: string; old?: string; proposed?: string; version?: number };

function Rules({ bot, chatRef, account }: Props & { account: string }) {
  const gt = useGT();
  const { environmentId } = chatRef;
  const cwd = bot.project.workspaceRoot;
  const path = `accounts/${account}/prompt.json`;
  const proposalPath = `accounts/${account}/proposal.json`;
  const raw = useBotFile(environmentId, cwd, path);
  const state = parseFile<State>(raw);
  const proposalRaw = useBotFile(environmentId, cwd, proposalPath);
  const proposal = parseFile<Proposal>(proposalRaw);
  const guardrails = useBotFile(environmentId, cwd, `accounts/${account}/never_write.md`);
  const [edit, setEdit] = useState<{ text: string; original: string | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [waiting, setWaiting] = useState<string | null>(null);
  const model = useBotModel(bot);
  const start = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const pending = waiting !== null && waiting === (proposal?.id ?? "");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pick up proposals from the writer, even when the review pane was closed during the turn.
  useEffect(() => {
    function refresh() {
      appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, proposalPath));
      appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, path));
    }
    refresh();
    const timer = setInterval(refresh, pending ? 2000 : 10000);
    const timeout = setTimeout(() => setWaiting(null), 300000);
    return () => {
      clearInterval(timer);
      clearTimeout(timeout);
    };
  }, [environmentId, cwd, path, proposalPath, pending]);
  if (!state || typeof state.system_prompt !== "string" || !Array.isArray(state.prompt_history))
    return (
      <p className="px-6 py-5 text-sm text-muted-foreground">{gt`Waiting for the writer prompt…`}</p>
    );
  const current = state.system_prompt;
  const previous = state.prompt_history.at(-1)?.system_prompt;
  const active =
    proposal &&
    proposal.id !== state.dismissed &&
    proposal.old === current &&
    proposal.version === state.prompt_history.length
      ? proposal.proposed
      : undefined;
  const candidate = edit?.text ?? active ?? current;
  const count = candidate.split(/\r\n|[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/).length;
  const valid = count <= 5 && !!candidate.trim();
  const busy = saving || pending;
  async function optimize() {
    if (!model || busy) return;
    const input = buildBotMessageInput(
      chatRef,
      // oxlint-disable-next-line t3code/no-untranslated-copy -- literal command matched by the writer.
      { text: `Optimize Rules for ${account}`, images: [] },
      { messageId: newMessageId(), createdAt: new Date().toISOString() },
      model,
    );
    if (!input) return;
    setWaiting(proposal?.id ?? "");
    if ((await start(input))._tag === "Failure") {
      setWaiting(null);
      toastManager.add({ type: "error", title: gt`Could not start optimization` });
    }
  }
  async function decide(action: "approve" | "reject" | "rollback") {
    if (!state || busy) return;
    const next = action === "rollback" ? previous : action === "reject" ? current : candidate;
    if (!next || (action === "approve" && !valid)) return;
    const record = {
      ...state,
      system_prompt: next,
      dismissed: proposal?.id,
      prompt_history:
        next === current
          ? state.prompt_history
          : [
              ...state.prompt_history,
              { system_prompt: current, action, timestamp: new Date().toISOString() },
            ],
    };
    setSaving(true);
    const writeRules = async () => {
      if (edit && edit.original !== raw) throw new Error();
      for (const [file, expected] of [
        [path, raw],
        [proposalPath, proposalRaw],
      ] as const) {
        const live = await executeAtomQuery(
          appAtomRegistry,
          xDraftFileQuery(environmentId, cwd, file),
          { refresh: true, reportFailure: false, reportDefect: false },
        );
        if (
          live._tag !== "Success" ||
          live.value.truncated ||
          (live.value.exists === false ? null : live.value.contents) !== expected
        )
          throw new Error();
      }
      const result = await write({
        environmentId,
        input: { cwd, relativePath: path, contents: JSON.stringify(record, null, 2) + "\n" },
      });
      if (result._tag !== "Success") throw new Error();
      setEdit(null);
      toastManager.add({
        type: "success",
        title: action === "reject" ? gt`Proposal rejected` : gt`Prompt saved`,
      });
    };
    await writeRules().catch(() => {
      toastManager.add({ type: "error", title: gt`Could not save prompt` });
    });
    for (const file of [path, proposalPath])
      appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, file));
    setSaving(false);
  }
  const comparing = !!active || edit !== null;
  return (
    <>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 text-sm sm:px-6">
        {comparing && (
          <div className="space-y-1.5">
            <div className="font-medium">{gt`Old`}</div>
            <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground leading-relaxed">
              {keyedLines(current.split("\n")).map(({ line, id }, i) => (
                <span key={id} className="block min-h-lh">
                  {candidate.split("\n")[i] === line ? (
                    line
                  ) : (
                    <del className="decoration-muted-foreground/60">{line}</del>
                  )}
                </span>
              ))}
            </p>
          </div>
        )}
        <label className="flex flex-col gap-2">
          <span className="flex items-center justify-between gap-2">
            <span className="font-medium">{comparing ? gt`Proposed` : gt`System prompt`}</span>
            <span
              className={
                valid
                  ? "text-xs tabular-nums text-muted-foreground"
                  : "text-xs tabular-nums text-destructive"
              }
            >
              {count} / 5
            </span>
          </span>
          <Textarea
            aria-label={gt`System prompt`}
            aria-invalid={!valid}
            rows={3}

            value={candidate}
            disabled={busy}
            onChange={(e) => setEdit({ text: e.target.value, original: edit?.original ?? raw })}
          />
        </label>
        {!valid && (
          <p role="alert" className="text-xs text-destructive">{gt`Use one to five lines.`}</p>
        )}
        <details className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ChevronRightIcon className="size-3.5 group-open:rotate-90" />
            {gt`Guardrails`}
          </summary>
          <p className="mt-2 border-l-2 border-border pl-3 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted-foreground">
            {guardrails}
          </p>
        </details>
        {proposal?.error && !pending && (
          <p role="alert" className="text-sm text-destructive">
            {proposal.error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border/70 px-5 py-3 sm:px-6">
        {previous && (
          <SharedTooltipTrigger
            label={previous}
            render={
              <Button
                size="sm"
                variant="ghost"
                className="mr-auto"
                disabled={busy}

                onClick={() => void decide("rollback")}
              >
                <Undo2Icon />
                {gt`Rollback`}
              </Button>
            }
          />
        )}
        {comparing ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void decide("reject")}
            >{gt`Reject`}</Button>
            <Button
              size="sm"
              disabled={busy || !valid || candidate === current}
              onClick={() => void decide("approve")}
            >{gt`Approve`}</Button>
          </>
        ) : (
          <Button size="sm" disabled={!model || busy} onClick={() => void optimize()}>
            {pending ? gt`Optimizing…` : gt`Optimize Rules`}
          </Button>
        )}
      </div>
    </>
  );
}

type Lesson = Proposal & {
  run: string;
  rev: number;
  final: string | null;
  updated: string;
  reason?: string;
  dismissed?: boolean;
  preview?: { count?: number; before: string[]; after: string[] };
  tested?: string;
};

export function PostLesson({
  bot,
  chatRef,
  account,
  run,
  rev,
  final,
  edited,
}: Props & { account: string; run: string; rev: number; final: string | null; edited: boolean }) {
  const gt = useGT();
  const scope = useContext(PostScope);
  const model = useBotModel(bot);
  const { environmentId } = chatRef;
  const cwd = bot.project.workspaceRoot;
  const path = `runs/${run}/lesson.json`;
  const promptPath = `accounts/${account}/prompt.json`;
  const handle = xAccount(useXWriterConfig(bot), account)?.handle ?? account;
  const lesson = parseFile<Lesson>(useBotFile(environmentId, cwd, path));
  const state = parseFile<State>(useBotFile(environmentId, cwd, promptPath));
  const [edit, setEdit] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [waiting, setWaiting] = useState<string | null>(null);
  const start = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const pending = waiting !== null && waiting === (lesson?.updated ?? "");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a background Astra comparison publishes its result on disk.
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(
      () => appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, path)),
      2000,
    );
    const limit = setTimeout(() => setWaiting(null), 420000);
    return () => {
      clearInterval(timer);
      clearTimeout(limit);
    };
  }, [pending, cwd, environmentId, path]);
  if (!edited || !scope || !state || !Array.isArray(state.prompt_history)) return null;
  const local = lesson?.run === run && lesson.rev === rev && lesson.final === final ? lesson : null;
  const current =
    local && local.old === state.system_prompt && local.version === state.prompt_history.length;
  const active =
    current && !local.dismissed && !!local.proposed && local.proposed.trim() !== local.old?.trim();
  const candidate = edit ?? local?.proposed ?? "";
  const valid =
    candidate.trim() !== "" &&
    candidate.split(/\r\n|[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/).length <= 5 &&
    candidate.trim() !== state.system_prompt.trim();
  const result = active && local.tested === candidate ? local.preview : null;
  const pairs = result?.count ?? 3;
  const preview =
    (pairs === 1 || pairs === 3) && result?.before.length === pairs && result.after.length === pairs
      ? result
      : null;
  const pair = index < pairs ? index : 0;
  const busy = saving || pending;
  async function readFile(relativePath: string) {
    const result = await executeAtomQuery(
      appAtomRegistry,
      xDraftFileQuery(environmentId, cwd, relativePath),
      { refresh: true, reportFailure: false, reportDefect: false },
    );
    if (result._tag !== "Success" || result.value.truncated) throw new Error();
    return result.value.exists === false ? null : result.value.contents;
  }
  async function persist(relativePath: string, value: unknown) {
    const result = await write({
      environmentId,
      input: { cwd, relativePath, contents: JSON.stringify(value, null, 2) + "\n" },
    });
    if (result._tag !== "Success") throw new Error();
    appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, relativePath));
  }
  async function act(action: "review" | "test" | "approve" | "dismiss") {
    if (busy || !scope || !state) return;
    setSaving(true);
    const applyLesson = async () => {
      if (action !== "review") {
        if (!local || !active) throw new Error();
        const [latest, live, meta, saved] = await Promise.all([
          readFile(path),
          readFile(promptPath),
          readFile(`runs/${run}/run.json`),
          readFile(`runs/${run}/final.txt`),
        ]);
        if (
          JSON.stringify(parseFile<Lesson>(latest)) !== JSON.stringify(local) ||
          JSON.stringify(parseFile<State>(live)) !== JSON.stringify(state) ||
          readRunMeta(meta).rev !== rev ||
          (saved?.trim() ?? null) !== final
        )
          throw new Error();
        if (action === "dismiss") {
          await persist(path, { ...local, dismissed: true });
          setEdit(null);
          return;
        }
        if (!valid) throw new Error();
        if (action === "approve") {
          if (!preview || local.tested !== candidate) throw new Error();
          await persist(promptPath, {
            ...state,
            system_prompt: candidate,
            prompt_history: [
              ...state.prompt_history,
              {
                system_prompt: state.system_prompt,
                action: "approve",
                timestamp: new Date().toISOString(),
                source: run,
              },
            ],
          });
          toastManager.add({ type: "success", title: gt`Prompt saved` });
          setEdit(null);
          return;
        }
        if (candidate !== local.proposed) {
          await persist(path, {
            ...local,
            proposed: candidate,
            preview: null,
            tested: null,
            error: null,
          });
        }
      }
      if (!model) throw new Error();
      const text = action === "review" ? "Review this edit" : `Test this edit ${local!.id}`;
      const input = buildBotMessageInput(
        chatRef,
        { text, images: [] },
        { messageId: newMessageId(), createdAt: new Date().toISOString() },
        model,
      );
      if (!input || (await start(postTurn(input, scope)))._tag === "Failure") throw new Error();
      setIndex(0);
      setEdit(null);
      setWaiting(lesson?.updated ?? "");
    };
    await applyLesson().catch(() => {
      for (const file of [path, promptPath])
        appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, file));
      toastManager.add({
        type: "error",
        title: gt`Couldn't complete the review. Check the latest edit and try again.`,
      });
    });
    setSaving(false);
  }
  return (
    <section
      className="@container flex min-w-0 flex-col gap-3 rounded-2xl border border-border p-4 text-sm"
      aria-label={gt`Post preferences`}
    >
      <div className="font-medium">{gt`Remember anything from this edit?`}</div>
      {local?.error && !pending && <p role="alert">{local.error}</p>}
      {pending ? (
        <p role="status">{gt`Working in this post only…`}</p>
      ) : active ? (
        <>
          <p>{local.reason}</p>
          <details open>
            <summary className="cursor-pointer text-xs text-muted-foreground">{gt`Current prompt`}</summary>
            <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{state.system_prompt}</p>
          </details>
          <label className="flex flex-col gap-1">
            {gt`Proposed prompt`}
            <Textarea
              rows={5}
              value={candidate}
              disabled={busy}
              onChange={(e) => setEdit(e.target.value)}
            />
          </label>
          {!valid && <p role="alert">{gt`Use a different prompt of one to five lines.`}</p>}
          {preview ? (
            <>
              <p className="text-xs text-muted-foreground">{gt`Same brief and examples, two fresh rounds. Results can vary between runs.`}</p>
              {pairs > 1 && (
                <div className="flex gap-1">
                  {keyedLines(preview.before).map(({ id }, i) => (
                    <Button
                      size="xs"
                      key={id}
                      variant={pair === i ? "secondary" : "ghost"}
                      aria-pressed={pair === i}
                      onClick={() => setIndex(i)}
                    >{gt`Pair ${{ number: i + 1 }}`}</Button>
                  ))}
                </div>
              )}
              <div className="grid gap-3 @min-[34rem]:grid-cols-2">
                <div>
                  <strong>{gt`Current`}</strong>
                  <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{preview.before[pair]}</p>
                </div>
                <div>
                  <strong>{gt`Proposed`}</strong>
                  <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{preview.after[pair]}</p>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{gt`Test both prompts on the original brief. No changes to this draft or other posts.`}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || !model || !valid}
              variant={preview ? "outline" : "default"}
              onClick={() => void act("test")}
            >
              {preview ? gt`Test again` : gt`Test here`}
            </Button>
            {preview && (
              <Button
                size="sm"
                disabled={busy || !valid}
                onClick={() => void act("approve")}
              >{gt`Approve for ${{ handle }}`}</Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void act("dismiss")}
            >{gt`Just this post`}</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            {local?.dismissed
              ? gt`Kept in this post.`
              : current
                ? local.reason
                : gt`Review the wording you changed before deciding whether to use it again.`}
          </p>
          <Button
            size="sm"
            className="self-start"
            variant="outline"
            disabled={!model || busy}
            onClick={() => void act("review")}
          >{gt`Review this edit`}</Button>
        </>
      )}
    </section>
  );
}

function keyedLines(lines: readonly string[]) {
  const occurrences = new Map<string, number>();
  return lines.map((line) => {
    const count = occurrences.get(line) ?? 0;
    occurrences.set(line, count + 1);
    return { line, id: JSON.stringify([line, count]) };
  });
}
