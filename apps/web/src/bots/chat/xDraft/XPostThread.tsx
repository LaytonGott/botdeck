import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import { newMessageId } from "~/lib/utils";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildBotMessageInput } from "../botComposerSend";
import { useBotModel } from "../useBotModel";
import { useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MessagesSquareIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ThreadVisitWatermark } from "~/components/chat/ThreadVisitWatermark";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useQuietThreadShell, useThreadVisibleTurnItems } from "~/state/entities";
import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { useShownBotChat } from "../../shownBotChat";
import { BotChatTranscript } from "../BotChatTranscript";
import { BotComposer } from "../BotComposer";
import { BotPendingCards } from "../BotPendingCards";
import { PostMessage } from "./XDraftChips";
import { parseFile, useBotFile, xDraftFileQuery } from "./XDraftCard";
import { PostScope, legacyPostRef, postRef, postTime, type Selection } from "./postScope";
import { PostLesson } from "./XDraftQueue";
import { BotMessageBubble } from "../BotMessageBubble";
import { splitBubbleBlocks } from "../bubbleBlocks";
import { parseXDraft, readRunMeta, xDraftRevisionPath } from "./xDraftFence";
import { useXWriterConfig, xAccount } from "./xWriterConfig";

export function PostLink({
  post,
  open,
  handle,
  text,
}: {
  post: Selection;
  open: (p: Selection) => void;
  handle: string;
  text: string;
}) {
  const gt = useGT();
  return (
    <button
      type="button"
      onClick={() => open(post)}
      className={cn(
        BOTS_THEME.chatCard,
        "group flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      <MessagesSquareIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {text.trim().split("\n")[0] || gt`Open post chat`}
        </span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {handle}
          {(post.count ?? 3) > 1 && <span> · {gt`${{ count: post.count ?? 3 }} drafts`}</span>}
          <span className="sr-only"> · {gt`Open post chat`}</span>
        </span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

// A writer brief can include research or copied source material. Prefer the
// user's own message from the turn that returned this exact round.
function findPostPrompt(
  items: ReturnType<typeof useThreadVisibleTurnItems>,
  account: Selection["account"],
  batch: string,
) {
  const prefix = `${account}/${batch}-a`;
  for (const { item } of items) {
    if (item.type !== "assistant_message" || !item.runId || !item.text.includes(prefix)) continue;
    const matches = splitBubbleBlocks(item.text).some((block) => {
      if (block.kind !== "code") return false;
      const draft = parseXDraft(block.markdown);
      return (
        draft?.rev === 1 &&
        draft.run.startsWith(prefix) &&
        /^[123]$/.test(draft.run.slice(prefix.length))
      );
    });
    if (!matches) continue;
    for (const { item: request } of items) {
      if (
        request.type === "user_message" &&
        request.runId === item.runId &&
        !request.idleCompaction
      )
        return request;
    }
  }
  return null;
}

export function XPostThread({ bot, post, back }: { bot: Bot; post: Selection; back: () => void }) {
  const gt = useGT();
  const current = postRef(bot, post);
  const currentShell = useQuietThreadShell(current);
  const legacy = useQuietThreadShell(currentShell ? null : legacyPostRef(bot, post));
  const chatRef = currentShell ? current : postRef(bot, post, legacy);
  const storageKey = JSON.stringify(["xwriter-selection", chatRef.environmentId, chatRef.threadId]);
  // Older rounds had three drafts and no count field.
  const count = post.count ?? 3;
  const [index, setIndex] = useState(() => {
    const last = Number(sessionStorage.getItem(storageKey));
    return Number.isInteger(last) && last >= 1 && last <= count
      ? last
      : Math.min(post.index, count);
  });
  const [review, setReview] = useState(false);
  function choose(n: number) {
    setIndex(n);
    setReview(false);
    sessionStorage.setItem(storageKey, String(n));
  }
  const shell = currentShell ?? (chatRef.threadId === current.threadId ? null : legacy);
  const existing = !!shell;
  useShownBotChat(existing ? chatRef : null);
  const { environmentId } = chatRef;
  const cwd = bot.project.workspaceRoot;
  const { account, batch } = post;
  const writerAccount = xAccount(useXWriterConfig(bot), account);
  const canFinish = !!writerAccount?.finishing;
  const parentItems = useThreadVisibleTurnItems(bot.chatRef ?? null);
  const request = findPostPrompt(parentItems, account, batch);
  const runId = `${batch}-a${index}`;
  const run = `${account}/${runId}`;
  const dir = `runs/${run}`;
  const brief = useBotFile(environmentId, cwd, `${dir}/brief.txt`);
  const text = useBotFile(environmentId, cwd, `${dir}/draft.txt`);
  const firstDraft = useBotFile(
    environmentId,
    cwd,
    index === 1 ? null : `runs/${account}/${batch}-a1/draft.txt`,
  );
  const title = (index === 1 ? text : firstDraft)?.trim().split("\n")[0];
  const time = postTime(batch);
  const meta = readRunMeta(useBotFile(environmentId, cwd, `${dir}/run.json`));
  const final = useBotFile(environmentId, cwd, `${dir}/final.txt`)?.trim() ?? null;
  const active = shell?.runtime?.activeRunId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- external writer files can change while another draft or the main chat is visible.
  useEffect(() => {
    function refresh() {
      for (const file of ["run.json", "final.txt", "lesson.json", "finished.json"])
        appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, `${dir}/${file}`));
    }
    refresh();
    const timer = setInterval(refresh, active ? 2200 : 12000);
    return () => clearInterval(timer);
  }, [environmentId, cwd, dir, active]);
  const locked = shell && (shell.archivedAt !== null || shell.projectId !== bot.ref.projectId);
  const model = useBotModel(bot);
  const start = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [finishing, setFinishing] = useState(false);
  const finished = parseFile<{ rev: number; saved: boolean; text: string }>(
    useBotFile(environmentId, cwd, canFinish ? `${dir}/finished.json` : null),
  );
  async function finish(rev: number, saved: boolean) {
    const home = bot.chatRef;
    if (!home || !model || finishing || active || locked || !canFinish) return;
    setFinishing(true);
    const finishPost = async () => {
      const text = `Finish post ${run} revision ${rev}${saved ? " saved final" : ""}${existing ? " with chat" : ""}`;
      const message = buildBotMessageInput(
        home,
        { text, images: [] },
        { messageId: newMessageId(), createdAt: new Date().toISOString() },
        model,
      );
      if (!message || (await start(message))._tag !== "Success") throw new Error();
      back();
    };
    await finishPost().catch(() => {
      toastManager.add({
        type: "error",
        title: gt`Couldn't complete the review. Check the latest edit and try again.`,
      });
    });
    setFinishing(false);
  }
  const edited = (meta.rev ?? 1) > 1 || (final !== null && final !== text?.trim());
  const latest = useBotFile(
    environmentId,
    cwd,
    !existing && meta.rev && meta.rev > 1 ? xDraftRevisionPath({ account, runId }, meta.rev) : null,
  );
  const first = existing
    ? text
    : final && (meta.finalRev ?? meta.rev) === meta.rev
      ? final
      : meta.rev && meta.rev > 1
        ? latest
        : text;
  const promptText = request?.text.trim() ? request.text : (brief?.trim() ?? "");
  const opening = (
    <div className="flex min-w-0 flex-col gap-4">
      {(promptText || !!request?.attachments.length) && (
        <BotMessageBubble
          bot={bot}
          chatRef={bot.chatRef ?? chatRef}
          cwd={cwd}
          item={{
            kind: "post-prompt",
            role: "user",
            source: request?.scheduledTaskId
              ? "routine"
              : request?.senderThreadId || request?.linkedSender
                ? "other"
                : "you",
            text: promptText,
            attachments: request?.attachments ?? [],
          }}
        />
      )}
      <PostMessage
        text={first}
        revision={{ run, rev: existing ? 1 : (meta.rev ?? 1) }}
        saved={!existing && !!final && first === final && (meta.finalRev ?? meta.rev) === meta.rev}
      >
        {count > 1 && (
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Previous draft`}
              disabled={index === 1 || !!active}
              onClick={() => choose(index - 1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span className="tabular-nums" aria-live="polite">
              {index} / {count}
            </span>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Next draft`}
              disabled={index === count || !!active}
              onClick={() => choose(index + 1)}
            >
              <ChevronRightIcon />
            </Button>
          </>
        )}
      </PostMessage>
    </div>
  );
  return (
    <PostScope.Provider
      value={{
        bot,
        run,
        chatRef,
        existing,
        ...(canFinish
          ? {
              finish,
              finished,
              finishBusy:
                !!active ||
                !meta.rev ||
                finishing ||
                !bot.chatRef ||
                !model ||
                !!bot.chat?.runtime?.activeRunId,
            }
          : {}),
      }}
    >
      <div
        data-x-post-chat={run}
        className="flex min-h-0 flex-1 flex-col pt-(--workspace-topbar-height)"
      >
        <div className={cn(BOTS_THEME.chatColumn, "flex items-center gap-2 py-2")}>
          <Button size="sm" variant="ghost" onClick={back}>
            <ArrowLeftIcon />
            {gt`Main chat`}
          </Button>
          <span data-x-post-account="" className="max-w-1/3 truncate text-xs text-muted-foreground">
            {writerAccount?.handle ?? account}
          </span>
          {time && (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{time}</span>
          )}
          {title && (
            <span aria-hidden className="text-xs text-muted-foreground">
              {"\u00b7"}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-xs font-medium">{title}</span>
          {edited && !locked && (
            <SharedTooltipTrigger
              label={review ? gt`Close` : gt`Preferences`}
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"

                  aria-label={review ? gt`Close` : gt`Preferences`}

                  aria-expanded={review}
                  onClick={() => setReview(!review)}
                >
                  <SlidersHorizontalIcon />
                </Button>
              }
            />
          )}
        </div>
        {locked ? (
          <p role="alert" className="p-4">{gt`This post chat is unavailable or archived.`}</p>
        ) : (
          <>
            {edited && review && (
              <div
                className={cn(
                  BOTS_THEME.chatColumn,
                  "max-h-[55dvh] overflow-y-auto overscroll-contain py-2",
                )}
              >
                <PostLesson
                  key={run}
                  bot={bot}
                  chatRef={chatRef}
                  account={account}
                  run={run}
                  rev={meta.rev ?? 1}
                  final={final}
                  edited={edited}
                />
              </div>
            )}
            {existing ? (
              <>
                <ThreadVisitWatermark threadRef={chatRef} />
                <BotChatTranscript
                  bot={{ ...bot, chat: shell }}
                  chatRef={chatRef}
                  openingMessage={opening}
                  footer={<BotPendingCards bot={bot} chatRef={chatRef} />}
                />
              </>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className={cn(BOTS_THEME.chatColumn, "py-3")}>{opening}</div>
              </div>
            )}
            <BotComposer bot={bot} chatRef={chatRef} />
          </>
        )}
      </div>
    </PostScope.Provider>
  );
}
