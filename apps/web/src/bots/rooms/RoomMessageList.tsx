import { Link } from "@tanstack/react-router";
import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { BotIcon, CircleAlertIcon, HandIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "~/timestampFormat";

import { BotAvatar } from "../avatar/BotAvatar";
import { resolveBotAvatar } from "../avatar/botAvatar.logic";
import { BOT_PALETTE_CLASSES } from "../avatar/botPaletteClasses";
import type { Bot } from "../botRoster";
import { hasUserMention } from "../preview/botChatPreview";
import { BOTS_THEME } from "../screen/botsTheme";
import { roomTranscriptItems, splitUserMentionLines } from "./roomTranscript";
import type { RoomMessage, RoomRunNotice, StoredRoom } from "./roomTypes";

/** Within this distance of the end, new messages keep the reader pinned to it. */
const FOLLOW_THRESHOLD_PX = 120;

/** The bot of a room member: same environment as the host, same handle. */
export function roomMemberBot(
  stored: StoredRoom,
  bots: ReadonlyArray<Bot>,
  handle: string,
): Bot | undefined {
  return bots.find(
    (bot) => bot.ref.environmentId === stored.host.environmentId && bot.manifest.handle === handle,
  );
}

/** Stands in for a member whose bot was deleted. */
export function LeftMemberAvatar({ size }: { size: "xs" | "sm" | "md" }): React.ReactElement {
  return (
    <span
      aria-hidden
      data-room-left-avatar=""
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground",
        { xs: "size-5", sm: "size-7", md: "size-11" }[size],
      )}
    >
      <BotIcon className={{ xs: "size-3", sm: "size-4", md: "size-5" }[size]} />
    </span>
  );
}

export function RoomMessageList(props: {
  stored: StoredRoom;
  bots: ReadonlyArray<Bot>;
  speaking: string | null;
  notices: ReadonlyArray<RoomRunNotice>;
}): React.ReactElement {
  const { stored, bots, speaking, notices } = props;
  const { room } = stored;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const locale = useFormattingLocale();
  const items = roomTranscriptItems(room.messages, notices);
  const speakingBot = speaking === null ? undefined : roomMemberBot(stored, bots, speaking);
  const speakingName =
    room.members.find((member) => member.handle === speaking)?.name ??
    speakingBot?.manifest.name ??
    speaking;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Follows DOM scroll and content size, which React does not own; opening a room starts it pinned to the bottom.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    pinnedRef.current = true;
    scroller.scrollTop = scroller.scrollHeight;
    const onScroll = () => {
      const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      pinnedRef.current = distance <= FOLLOW_THRESHOLD_PX;
    };
    const stopObserving = observeResize([content, scroller], () => {
      if (pinnedRef.current) scroller.scrollTop = scroller.scrollHeight;
    });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      stopObserving();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Opening another room starts it pinned to the bottom again.
    stored.key,
  ]);

  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(
    room.members.map((member) => member.name),
  );

  return (
    <div
      ref={scrollerRef}
      data-room-scroller=""
      className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-gutter-both py-4"
    >
      <div
        ref={contentRef}
        className={cn(
          BOTS_THEME.chatColumn,
          "flex min-h-full flex-col pt-(--workspace-topbar-height)",
        )}
      >
        {items.length === 0 && speaking === null ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 py-10 text-center">
            <p className="max-w-sm text-sm text-muted-foreground">
              <T>
                Say something to get <Var>{names}</Var> talking. Mention a bot with @handle to ask
                only that one.
              </T>
            </p>
          </div>
        ) : (
          <ol className="flex min-w-0 flex-col">
            {items.map((item, index) =>
              item.kind === "notice" ? (
                <li
                  key={item.key}
                  className={cn("flex min-w-0 justify-start ps-9", index > 0 && "mt-3")}
                >
                  <NoticeLine notice={item.notice} />
                </li>
              ) : (
                <li
                  key={item.message.id}
                  data-room-message={item.message.author === "user" ? "user" : "bot"}
                  data-room-message-id={item.message.id}
                  className={cn(
                    "flex min-w-0 flex-col",
                    index > 0 && (item.startsGroup ? "mt-3" : "mt-1"),
                  )}
                >
                  <MessageRow
                    message={item.message}
                    startsGroup={item.startsGroup}
                    stored={stored}
                    bots={bots}
                  />
                </li>
              ),
            )}
          </ol>
        )}
        {speaking !== null ? (
          <div
            role="status"
            className={cn(
              "flex min-w-0 items-center gap-3 text-sm text-muted-foreground",
              items.length > 0 && "mt-3",
            )}
          >
            <span className="flex w-6 shrink-0 justify-center">
              {speakingBot ? (
                <BotAvatar bot={speakingBot} size="xs" working />
              ) : (
                <LeftMemberAvatar size="xs" />
              )}
            </span>
            <span className="truncate">
              <T>
                <Var>{speakingName}</Var> is thinking…
              </T>
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function MessageRow(props: {
  message: RoomMessage;
  startsGroup: boolean;
  stored: StoredRoom;
  bots: ReadonlyArray<Bot>;
}): React.ReactElement {
  const { message, startsGroup, stored } = props;
  const gt = useGT();
  if (message.author === "user") {
    return (
      <div className="flex min-w-0 flex-col items-end gap-1">
        {startsGroup ? (
          <MessageTime at={message.at} environmentId={stored.host.environmentId} label={gt`You`} />
        ) : null}
        <div
          className={cn(
            BOTS_THEME.bubble,
            "max-w-[75%] min-w-0 bg-primary px-3 py-2 text-primary-foreground [&_.chat-markdown]:text-primary-foreground [--info-foreground:var(--primary-foreground)] [&_a]:underline! [&_a]:underline-offset-2",
            "[&_:is(h1,h2,h3,h4,h5,h6)]:text-primary-foreground! [&_:not(pre)>code]:border-primary-foreground/40! [&_:not(pre)>code]:bg-transparent! [&_:not(pre)>code]:text-primary-foreground!",
            "[&_.chat-markdown-codeblock]:-mx-2 [&_.chat-markdown-codeblock:last-child]:-mb-1 [&_.chat-markdown-codeblock:first-child]:-mt-1 [&_.chat-markdown-codeblock]:bg-(--code-background) [&_.chat-markdown-codeblock]:text-(color:--code-foreground)!",
          )}
        >
          <MessageText text={message.text} stored={stored} />
        </div>
      </div>
    );
  }

  const bot = roomMemberBot(stored, props.bots, message.author);
  const name =
    stored.room.members.find((member) => member.handle === message.author)?.name ??
    bot?.manifest.name ??
    message.author;
  const border = bot
    ? BOT_PALETTE_CLASSES[resolveBotAvatar(bot.manifest).color].borderClassName
    : "border-border";
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex w-6 shrink-0 justify-center">
        {!startsGroup ? null : bot ? (
          <BotAvatar bot={bot} size="xs" />
        ) : (
          <LeftMemberAvatar size="xs" />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        {startsGroup ? (
          <div className="grid min-h-5 min-w-0 grid-cols-[minmax(0,auto)_auto] content-center items-baseline gap-2">
            <span data-room-author="" className="truncate text-xs font-medium">
              {name}
            </span>
            <MessageTime at={message.at} environmentId={stored.host.environmentId} />
          </div>
        ) : null}
        <div
          data-room-bubble=""
          className={cn(
            BOTS_THEME.bubble,
            BOTS_THEME.bubbleBot,
            "min-w-0 border-l-3 px-3 py-2 dark:[--info-foreground:var(--color-blue-300)]",
            border,
          )}
        >
          <MessageText text={message.text} stored={stored} />
        </div>
      </div>
    </div>
  );
}

function MessageText({ text, stored }: { text: string; stored: StoredRoom }) {
  return splitUserMentionLines(text).map((segment, index) =>
    segment.kind === "mention" ? (
      <div
        // oxlint-disable-next-line react/no-array-index-key -- segments have no identity beyond their order
        key={index}
        data-room-user-mention=""
        className="-mx-1.5 my-1 rounded-lg bg-warning/12 px-1.5 font-medium dark:bg-warning/20"
      >
        <ChatMarkdown
          text={segment.text}
          cwd={stored.hostCwd}
          environmentId={stored.host.environmentId}
        />
      </div>
    ) : hasUserMention(segment.text) ? (
      // oxlint-disable-next-line react/no-array-index-key -- segments have no identity beyond their order
      <FencedMentionText key={index} text={segment.text} stored={stored} />
    ) : (
      <ChatMarkdown
        // oxlint-disable-next-line react/no-array-index-key -- segments have no identity beyond their order
        key={index}
        className="text-(length:--bots-text-body,0.9375rem) leading-6"
        text={segment.text}
        cwd={stored.hostCwd}
        environmentId={stored.host.environmentId}
      />
    ),
  );
}

/** Text whose code fence holds an `@user` line: the fence stays whole and only that line is marked. */
function FencedMentionText({ text, stored }: { text: string; stored: StoredRoom }) {
  const ref = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Shiki writes code lines as HTML outside React, so the @user line is marked in the DOM whenever that HTML lands or changes.
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const markLines = () => {
      for (const line of root.querySelectorAll("pre .line")) {
        line.toggleAttribute("data-room-user-mention", hasUserMention(line.textContent ?? ""));
      }
    };
    markLines();
    const observer = new MutationObserver(markLines);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className="[&_.line[data-room-user-mention]]:inline-block [&_.line[data-room-user-mention]]:min-w-full [&_.line[data-room-user-mention]]:rounded-sm [&_.line[data-room-user-mention]]:bg-warning/12 dark:[&_.line[data-room-user-mention]]:bg-warning/20"
    >
      <ChatMarkdown
        className="text-(length:--bots-text-body,0.9375rem) leading-6"
        text={text}
        cwd={stored.hostCwd}
        environmentId={stored.host.environmentId}
      />
    </div>
  );
}

function MessageTime({
  at,
  environmentId,
  label,
}: {
  at: string;
  environmentId: EnvironmentId;
  label?: string;
}) {
  const timestampFormat = useEnvironmentSettings(
    environmentId,
    (settings) => settings.timestampFormat,
  );
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  const time = formatDayAwareTimestamp(at, timestampFormat, nowMs);
  return (
    <span className="flex min-w-0 items-baseline gap-2 text-2xs text-muted-foreground">
      {label ? <span className="text-xs font-medium text-foreground">{label}</span> : null}
      <SharedTooltipTrigger
        render={<time dateTime={at} className="tabular-nums" />}
        label={formatChatTimestampTooltip(at, timestampFormat)}
      >
        {time}
      </SharedTooltipTrigger>
    </span>
  );
}

function NoticeLine({ notice }: { notice: RoomRunNotice }) {
  const handle = notice.handle;
  if (notice.kind === "failed") {
    return (
      <p
        data-room-notice="failed"
        className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
      >
        <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          {notice.timedOut ? (
            <T>
              @<Var>{handle}</Var> took longer than 10 minutes and was skipped
            </T>
          ) : (
            <T>
              @<Var>{handle}</Var>'s turn failed: <Var>{notice.message}</Var>
            </T>
          )}
        </span>
      </p>
    );
  }
  return (
    <p
      data-room-notice="waiting"
      className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground"
    >
      <HandIcon aria-hidden className="size-3.5 shrink-0" />
      <span>
        <T>
          @<Var>{handle}</Var> is waiting for you
        </T>
      </span>
      <span aria-hidden>·</span>
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(notice.thread)}
        className="rounded-sm font-medium text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <T>
          Open @<Var>{handle}</Var>'s room thread
        </T>
      </Link>
    </p>
  );
}
