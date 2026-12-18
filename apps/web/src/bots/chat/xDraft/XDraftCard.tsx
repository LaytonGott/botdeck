import { useContext } from "react";
import { PostScope, postTurn } from "./postScope";
import type { EnvironmentId, ModelSelection, ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  PencilIcon,
  SendIcon,
  StarIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn, newMessageId } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../../botRoster";
import { BOTS_THEME, botAccent } from "../../screen/botsTheme";
import { buildBotMessageInput } from "../botComposerSend";
import { useBotModel } from "../useBotModel";
import {
  isSavedExemplar,
  normalizeDraftText,
  readRunMeta,
  type XDraft,
  xDraftBaseInboxPath,
  xDraftExemplarsPath,
  xDraftFinalInboxPath,
  xDraftNoteInboxPath,
  xDraftReviseMessage,
  xDraftRevisionPath,
  xDraftRunMetaPath,
  xDraftSaveExemplarMessage,
  xDraftSaveFinalMessage,
  xDraftSavedFinalPath,
} from "./xDraftFence";

/** How often, and for how long, the card looks for the bot's answer to a button. */
const POLL_MS = 2000;
const POLL_LIMIT_MS = 300_000;

/** When a request was sent; only called from click handlers, never while rendering. */
function requestTime(): number {
  return Date.now();
}

/** The edit box takes focus as it opens, so a click on Edit lands the caret in the text. */
function focusOnMount(node: HTMLTextAreaElement | null) {
  node?.focus();
}

/** A request to the bot, and what its answer must show up as: a saved text, or a newer revision. */
type Waiting =
  | { kind: "final"; text: string; rev: number; since: number }
  | { kind: "exemplar"; text: string; since: number }
  | { kind: "revise"; from: number; errors: number; since: number }
  | null;

/** The card's one filled action, in the bot's color like the composer's send button. */
const SAVE_BUTTON =
  "ms-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4";
const SEND_BUTTON =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-full disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4";

export function xDraftFileQuery(environmentId: EnvironmentId, cwd: string, relativePath: string) {
  return projectEnvironment.readFile({
    environmentId,
    input: { cwd, relativePath, allowMissing: true },
  });
}

/** A file in the bot's folder, as text, or null while missing or unread. */
export function useBotFile(environmentId: EnvironmentId, cwd: string, relativePath: string | null) {
  const query = useEnvironmentQuery(
    relativePath === null ? null : xDraftFileQuery(environmentId, cwd, relativePath),
  );
  const data = query.isSuccess ? query.data : null;
  return data && data.exists !== false && !data.truncated ? data.contents : null;
}

/**
 * The X writer's draft as a canvas: one card per run that follows the newest revision in place.
 * Ask for a change and the bot rewrites the same run; the arrows step through older revisions;
 * Edit keeps exact newlines; Save Final writes the shown text and asks the bot to file it; Save as
 * Exemplar files the saved final only. A card for an older copy of the run collapses.
 */
export function XDraftCard({
  draft,
  bot,
  chatRef,
}: {
  draft: XDraft;
  bot: Bot;
  chatRef: ScopedThreadRef;
}): React.ReactElement {
  const { environmentId } = chatRef;
  const cwd = bot.project.workspaceRoot;
  const meta = readRunMeta(useBotFile(environmentId, cwd, xDraftRunMetaPath(draft)));
  // Runs from before in-place revisions printed every revision as its own card.
  const fenced = meta.fenced ?? meta.rev;
  if (fenced !== null && draft.rev < fenced) return <OlderCopy draft={draft} />;
  return <DraftCanvas draft={draft} bot={bot} chatRef={chatRef} />;
}

function OlderCopy({ draft }: { draft: XDraft }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <div
      data-x-draft={draft.run}
      data-x-draft-older=""
      className={cn(BOTS_THEME.chatCard, "flex w-full min-w-0 flex-col gap-2 px-3 py-2")}
    >
      <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">
          {gt`Revision ${{ rev: draft.rev }} · the draft below has the newest version`}
        </span>
        <Button size="xs" variant="ghost" onClick={() => setOpen((on) => !on)}>
          {open ? gt`Hide` : gt`Show`}
        </Button>
      </div>
      {open ? (
        <div data-x-draft-text="" className={BOTS_THEME.xDraftText}>
          {draft.text}
        </div>
      ) : null}
    </div>
  );
}

function DraftCanvas({
  draft,
  bot,
  chatRef,
}: {
  draft: XDraft;
  bot: Bot;
  chatRef: ScopedThreadRef;
}): React.ReactElement {
  const gt = useGT();
  const accent = botAccent(bot.manifest);
  const saveButton = cn(SAVE_BUTTON, accent.solid, accent.onSolid);
  const sendButton = cn(SEND_BUTTON, accent.solid, accent.onSolid);
  const { environmentId } = chatRef;
  const cwd = bot.project.workspaceRoot;
  const meta = readRunMeta(useBotFile(environmentId, cwd, xDraftRunMetaPath(draft)));
  const savedFinalRaw = useBotFile(environmentId, cwd, xDraftSavedFinalPath(draft));
  const exemplars = useBotFile(environmentId, cwd, xDraftExemplarsPath(draft));
  const savedFinal = savedFinalRaw === null ? null : normalizeDraftText(savedFinalRaw);

  const total = Math.max(meta.rev ?? draft.rev, draft.rev);
  const [viewRev, setViewRev] = useState<number | null>(null);
  const view = viewRev === null ? total : Math.min(viewRev, total);
  const fileText = useBotFile(
    environmentId,
    cwd,
    view === draft.rev ? null : xDraftRevisionPath(draft, view),
  );
  const revisionText =
    view === draft.rev ? draft.text : fileText === null ? null : normalizeDraftText(fileText);
  // Runs from before `final_rev` saved their final from the newest revision.
  const finalRev = meta.finalRev ?? meta.rev ?? draft.rev;
  const baseText = savedFinal !== null && view === finalRev ? savedFinal : revisionText;

  // Keep unfinished edits separate from the final, including when switching drafts and returning.
  const scratchKey = JSON.stringify(["xwriter-edit", environmentId, cwd, draft.run, view]);
  const [edit, setEdit] = useState<{ rev: number; text: string; source: string | null } | null>(
    null,
  );
  const scratch = parseFile<{ source: string; text: string }>(sessionStorage.getItem(scratchKey));
  const pendingEdit = edit?.rev === view ? edit : scratch;
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<Waiting>(null);
  const [rewriteFailed, setRewriteFailed] = useState(false);
  const shown =
    pendingEdit && pendingEdit.source === baseText && typeof pendingEdit.text === "string"
      ? pendingEdit.text
      : baseText;
  const shownNormalized = shown === null ? "" : normalizeDraftText(shown);
  // Saved means this revision's text is the final, not just the same words on another revision.
  const finalSaved = savedFinal !== null && view === finalRev && shownNormalized === savedFinal;
  const exemplarSaved = savedFinal !== null && isSavedExemplar(exemplars, draft, savedFinal);

  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  // Like the composer, the card's messages run on the bot's model and effort.
  const botModel = useBotModel(bot);
  const scope = useContext(PostScope);
  const { copyToClipboard, isCopied } = useCopyToClipboard<void>({
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy the post` }),
  });

  // Look for the bot's answer until it lands, then stop.
  const pending =
    waiting === null
      ? null
      : waiting.kind === "revise"
        ? (meta.rev ?? 0) > waiting.from || meta.errorCount > waiting.errors
          ? null
          : "revise"
        : waiting.kind === "final"
          ? savedFinal === waiting.text && finalRev === waiting.rev
            ? null
            : "final"
          : isSavedExemplar(exemplars, draft, waiting.text)
            ? null
            : "exemplar";
  // The answer landed: forget the request, so a later change to the files never revives it.
  if (waiting !== null && pending === null) {
    // A rewrite that ended in a new error instead of a new revision says so on the card.
    if (waiting.kind === "revise" && (meta.rev ?? 0) <= waiting.from) setRewriteFailed(true);
    setWaiting(null);
  }
  const { account, runId } = draft;
  const since = waiting?.since ?? 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer that re-reads the bot's files until its answer lands, gives up after POLL_LIMIT_MS
  useEffect(() => {
    if (pending === null) return;
    const run = { account, runId };
    const paths = [xDraftSavedFinalPath(run), xDraftRunMetaPath(run), xDraftExemplarsPath(run)];
    const timer = setInterval(() => {
      if (Date.now() - since > POLL_LIMIT_MS) {
        setWaiting(null);
        return;
      }
      for (const path of paths) appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, path));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, since, account, runId, environmentId, cwd]);

  // Nothing is sent without the bot's model; the note and edits stay for when one is picked.
  function sendableModel(): ModelSelection | null {
    if (botModel) return botModel;
    toastManager.add({
      type: "error",
      title: gt`Message not sent`,
      description: gt`Pick a model for ${{ name: bot.manifest.name }} first.`,
    });
    return null;
  }

  async function tellBot(message: string): Promise<boolean> {
    const model = sendableModel();
    if (!model) return false;
    const input = buildBotMessageInput(
      chatRef,
      { text: message, images: [] },
      { messageId: newMessageId(), createdAt: new Date().toISOString() },
      model,
    );
    if (!input) return false;
    const result = await startTurn(postTurn(input, scope));
    if (result._tag === "Success") return true;
    toastManager.add({ type: "error", title: gt`Message not sent` });
    return false;
  }

  async function saveFinal() {
    const final = shownNormalized;
    if (!final || busy || !sendableModel()) return;
    setBusy(true);
    setEditing(false);
    copyToClipboard(final, undefined);
    const written = await writeFile({
      environmentId,
      input: { cwd, relativePath: xDraftFinalInboxPath(draft), contents: `${final}\n` },
    });
    if (written._tag === "Failure") {
      toastManager.add({ type: "error", title: gt`Could not save the final text` });
    } else if (await tellBot(xDraftSaveFinalMessage(draft, view))) {
      setWaiting({ kind: "final", text: final, rev: view, since: requestTime() });
    }
    setBusy(false);
  }

  async function saveExemplar() {
    // Only the saved final can become an exemplar, so an unsaved edit never slips in as the original.
    if (!finalSaved || busy || savedFinal === null || !sendableModel()) return;
    setBusy(true);
    if (await tellBot(xDraftSaveExemplarMessage(draft))) {
      setWaiting({ kind: "exemplar", text: savedFinal, since: requestTime() });
    }
    setBusy(false);
  }

  async function askForChange() {
    const request = note.trim();
    if (!request || busy || pending !== null || !sendableModel()) return;
    setBusy(true);
    // The bot revises what the card shows: an older revision or his own edit, not only the newest.
    const base = await writeFile({
      environmentId,
      input: { cwd, relativePath: xDraftBaseInboxPath(draft), contents: `${shownNormalized}\n` },
    });
    const written =
      base._tag === "Failure"
        ? base
        : await writeFile({
            environmentId,
            input: { cwd, relativePath: xDraftNoteInboxPath(draft), contents: `${request}\n` },
          });
    if (written._tag === "Failure") {
      toastManager.add({ type: "error", title: gt`Could not send the change` });
    } else if (await tellBot(xDraftReviseMessage(draft, request))) {
      setNote("");
      setEditing(false);
      setViewRev(null);
      setRewriteFailed(false);
      setWaiting({ kind: "revise", from: total, errors: meta.errorCount, since: requestTime() });
    }
    setBusy(false);
  }

  const count = [...shownNormalized].length;
  const status =
    pending === "revise"
      ? gt`Rewriting…`
      : rewriteFailed
        ? gt`Rewrite failed, see the bot's reply`
        : pending === "final"
          ? gt`Saving…`
          : pending === "exemplar"
            ? gt`Saving exemplar…`
            : exemplarSaved && finalSaved
              ? gt`Final saved · Exemplar`
              : finalSaved
                ? gt`Final saved`
                : view < total
                  ? gt`Older revision`
                  : null;

  return (
    <div
      data-x-draft={draft.run}
      data-x-draft-rev={view}
      className={cn(BOTS_THEME.chatCard, "flex w-full min-w-0 flex-col gap-2 p-3")}
    >
      <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1">
          <span className="min-w-0 truncate">{gt`X draft`}</span>
          {total > 1 ? (
            <span className="flex shrink-0 items-center">
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Older revision`}
                disabled={view <= 1}
                onClick={() => {
                  setEditing(false);
                  setViewRev(view - 1);
                }}
              >
                <ChevronLeftIcon />
              </Button>
              <span data-x-draft-revision="" className="tabular-nums">
                {gt`revision ${{ rev: view }} of ${{ total }}`}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Newer revision`}
                disabled={view >= total}
                onClick={() => {
                  setEditing(false);
                  setViewRev(view + 1 >= total ? null : view + 1);
                }}
              >
                <ChevronRightIcon />
              </Button>
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {status ? (
            <span data-x-draft-status="" className={cn("font-medium", finalSaved && accent.text)}>
              {status}
            </span>
          ) : null}
          <span className="tabular-nums">{gt`${{ count }} chars`}</span>
        </span>
      </div>
      {editing && shown !== null ? (
        <textarea
          ref={focusOnMount}
          aria-label={gt`Edit the draft`}
          value={shown}
          onChange={(event) => {
            const value = { rev: view, text: event.target.value, source: baseText };
            setEdit(value);
            if (scope) {
              if (value.text === baseText) sessionStorage.removeItem(scratchKey);
              else sessionStorage.setItem(scratchKey, JSON.stringify(value));
            }
          }}
          className={BOTS_THEME.xDraftField}
        />
      ) : (
        <div
          data-x-draft-text=""
          aria-busy={shown === null || pending === "revise"}
          className={cn(
            BOTS_THEME.xDraftText,
            (shown === null || pending === "revise") && "text-muted-foreground",
          )}
        >
          {shown ?? gt`Loading revision…`}
        </div>
      )}
      <Rating
        key={view}
        bot={bot}
        draft={draft}
        rev={view}
        shown={editing ? "" : shownNormalized}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={shown === null}
          onClick={() => setEditing((on) => !on)}
        >
          {editing ? <CheckIcon /> : <PencilIcon />}
          {editing ? gt`Done` : gt`Edit`}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!shownNormalized}
          onClick={() => copyToClipboard(shownNormalized, undefined)}
        >
          {isCopied ? <CheckIcon /> : <CopyIcon />}
          {isCopied ? gt`Copied` : gt`Copy`}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!finalSaved || exemplarSaved || busy || pending !== null}
          title={finalSaved ? undefined : gt`Save the final first`}
          onClick={() => void saveExemplar()}
        >
          <StarIcon />
          {gt`Save as Exemplar`}
        </Button>
        <button
          type="button"
          className={saveButton}
          disabled={finalSaved || busy || pending !== null || !shownNormalized}
          onClick={() => void saveFinal()}
        >
          {finalSaved ? <CheckIcon /> : <SendIcon />}
          {finalSaved ? gt`Saved` : gt`Save Final`}
        </button>
      </div>
      {(!scope || editing || shown !== baseText) && (
        <form
          className={BOTS_THEME.xDraftAsk}
          onSubmit={(event) => {
            event.preventDefault();
            void askForChange();
          }}
        >
          <input
            aria-label={gt`Ask for a change`}
            placeholder={gt`Ask for a change…`}
            value={note}
            disabled={pending === "revise"}
            onChange={(event) => setNote(event.target.value)}
            className="min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="submit"
            aria-label={gt`Send the change`}
            className={sendButton}
            disabled={!note.trim() || busy || pending !== null}
          >
            <ArrowUpIcon />
          </button>
        </form>
      )}
    </div>
  );
}

export function parseFile<T>(text: string | null): T | null {
  try {
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

function Rating({
  bot,
  draft,
  rev,
  shown,
}: {
  bot: Bot;
  draft: XDraft;
  rev: number;
  shown: string;
}) {
  const gt = useGT();
  const { environmentId } = bot.ref;
  const cwd = bot.project.workspaceRoot;
  const path = `runs/${draft.run}/rating_v${rev}.json`;
  const saved = parseFile<{ score: number; note: string }>(useBotFile(environmentId, cwd, path));
  const brief = useBotFile(environmentId, cwd, `runs/${draft.run}/brief.txt`);
  const original = useBotFile(environmentId, cwd, xDraftRevisionPath(draft, rev));
  const [input, setInput] = useState<{ score: number; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const { score, note } = input ?? saved ?? { score: 0, note: "" };
  const unchanged = saved?.score === score && saved.note === note;
  const matches = original !== null && normalizeDraftText(original) === shown;
  async function save() {
    if (!matches || !brief || !score || busy || unchanged) return;
    setBusy(true);
    const record = {
      brief: brief.replace(/\r\n/g, "\n"),
      draft: original,
      score,
      note,
      timestamp: new Date().toISOString(),
      rev,
    };
    const result = await write({
      environmentId,
      input: { cwd, relativePath: path, contents: JSON.stringify(record) },
    });
    if (result._tag === "Success") {
      appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, path));
      toastManager.add({ type: "success", title: gt`Rating saved` });
    } else toastManager.add({ type: "error", title: gt`Could not save rating` });
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-2">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={gt`Voice feel`}>
        <span className="me-1 text-xs text-muted-foreground">{gt`Voice feel`}</span>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <Button
            key={n}
            size="xs"
            variant={score === n ? "default" : "outline"}
            aria-pressed={score === n}
            disabled={busy}
            onClick={() => setInput({ score: n, note })}
          >
            {n}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            size="sm"
            aria-label={gt`Gut reaction`}
            placeholder={gt`Gut reaction (optional)`}
            value={note}
            disabled={busy}
            onChange={(e) => setInput({ score, note: e.target.value })}
          />
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={!score || !brief || !matches || busy || unchanged}
          onClick={() => void save()}
        >
          {unchanged ? gt`Rating saved` : gt`Save Rating`}
        </Button>
      </div>
      {original !== null && !matches ? (
        <span className="text-xs text-muted-foreground">{gt`Only the original writer output can be rated.`}</span>
      ) : null}
    </div>
  );
}
