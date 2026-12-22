import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { ArrowDownIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Skeleton } from "~/components/ui/skeleton";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import { TemplateReply } from "../templates/TemplateCard";
import { requestId } from "../templates/template";
import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotMessageBubble } from "./BotMessageBubble";
import { BotWorkDetails } from "./BotWorkDetails";
import { botChatDayLabel } from "./botChatDayLabel";
import type { BotChatDayItem, BotChatItem } from "./botChatItems";
import { useBotChatItems } from "./useBotChatItems";

/** Within this distance of the end, new content keeps the reader pinned to it. */
const FOLLOW_THRESHOLD_PX = 120;

/** Matches the `rounded-2xl` in `BOTS_THEME.bubble`, so loading turns into bubbles without a shape change. */
const BUBBLE_RADIUS = "rounded-2xl";

/** Placeholder bubbles, alternating bot (left) and you (right) like a conversation. */
const LOADING_BUBBLES = [
  "h-10 w-3/5 self-start",
  "h-9 w-2/5 self-end",
  "h-16 w-2/3 self-start",
  "h-9 w-1/3 self-end",
];

type ItemSide = "user" | "bot" | "day";

function itemSide(item: BotChatItem): ItemSide {
  if (item.kind === "day") return "day";
  if (item.kind === "details") return "bot";
  return item.role;
}

/** Same-side runs sit close; a change of speaker or a new day gets room. */
function itemGap(previous: BotChatItem | undefined, item: BotChatItem): string {
  if (!previous) return "";
  const side = itemSide(item);
  if (side === "day") return "pt-6";
  const previousSide = itemSide(previous);
  if (previousSide === "day") return "";
  return previousSide === side ? "mt-2" : "mt-5";
}

/** A message or work row the reader was looking at, and how many rows sat above it. */
interface ScrollAnchor {
  readonly id: string;
  readonly top: number;
  readonly index: number;
}

function itemElements(content: HTMLElement): HTMLElement[] {
  return [...content.querySelectorAll<HTMLElement>("[data-item-id]")];
}

export function BotChatTranscript({
  bot,
  chatRef,
  footer,
  openingMessage,
}: {
  bot: Bot;
  chatRef: ScopedThreadRef;
  footer?: ReactNode;
  openingMessage?: ReactNode;
}): React.ReactElement {
  const gt = useGT();
  const { items, status, working, hasEarlier, loadEarlier } = useBotChatItems(chatRef);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const anchorRef = useRef<ScrollAnchor | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const name = bot.manifest.name;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Follows DOM scroll and content size, which React does not own; a new chat starts pinned.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    pinnedRef.current = true;
    anchorRef.current = null;
    setScrolledUp(false);
    scroller.scrollTop = scroller.scrollHeight;
    let lastTop = scroller.scrollTop;

    const onScroll = () => {
      const top = scroller.scrollTop;
      const distance = scroller.scrollHeight - top - scroller.clientHeight;
      // A scroll event can land after the viewport shrank but before the resize is seen;
      // only moving up leaves the bottom.
      if (distance <= FOLLOW_THRESHOLD_PX) pinnedRef.current = true;
      else if (top < lastTop) pinnedRef.current = false;
      lastTop = top;
      if (pinnedRef.current) anchorRef.current = null;
      setScrolledUp(!pinnedRef.current);
    };
    const onResize = () => {
      if (pinnedRef.current) {
        scroller.scrollTop = scroller.scrollHeight;
        return;
      }
      const anchor = anchorRef.current;
      if (!anchor) return;
      const elements = itemElements(content);
      const index = elements.findIndex((element) => element.dataset.itemId === anchor.id);
      // Waits for the earlier page to land above the anchor, then lets the reader scroll freely.
      if (index === anchor.index) return;
      anchorRef.current = null;
      const target = elements[index];
      if (!target) return;
      scroller.scrollTop +=
        target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.top;
    };
    const stopObserving = observeResize([content, scroller], onResize);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      stopObserving();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Opening another chat starts it pinned to the bottom again.
    chatRef.environmentId,
    chatRef.threadId,
  ]);

  function onLoadEarlier() {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (scroller && content) {
      const scrollerTop = scroller.getBoundingClientRect().top;
      const elements = itemElements(content);
      // Day separators reuse their id when an earlier page of the same day loads, so skip them.
      const index = elements.findIndex(
        (element) =>
          element.dataset.itemKind !== "day" &&
          element.getBoundingClientRect().bottom > scrollerTop,
      );
      const firstVisible = elements[index];
      anchorRef.current = firstVisible
        ? {
            id: firstVisible.dataset.itemId ?? "",
            top: firstVisible.getBoundingClientRect().top - scrollerTop,
            index,
          }
        : null;
      pinnedRef.current = false;
    }
    loadEarlier();
  }

  function jumpToLatest() {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    pinnedRef.current = true;
    anchorRef.current = null;
    scroller.scrollTop = scroller.scrollHeight;
  }

  const request = items.findLastIndex(
    (item) => item.kind === "message" && item.source === "you" && !!requestId(item.text),
  );
  const source = items[request];
  const id = source?.kind === "message" ? requestId(source.text) : null;
  const next = id
    ? items.findIndex((item, i) => i > request && item.kind === "message" && item.role === "user")
    : -1;
  const reply = id
    ? items.findLastIndex(
        (item, i) =>
          i > request &&
          (next < 0 || i < next) &&
          item.kind === "message" &&
          item.role === "bot" &&
          !item.streaming,
      )
    : -1;
  const last = items.at(-1);
  const showWorking = status === "ready" && working && !(last?.kind === "details" && last.running);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pt-3">
        <div
          ref={contentRef}
          className={cn(
            BOTS_THEME.chatColumn,
            "flex min-h-full flex-col pb-6",
            !openingMessage && "pt-(--workspace-topbar-height)",
          )}
        >
          {status === "error" ? (
            <Alert variant="error" className="mt-4">
              <AlertDescription>
                <T>This chat could not be loaded. Check that its environment is connected.</T>
              </AlertDescription>
            </Alert>
          ) : status === "loading" ? (
            <div className="flex flex-col gap-3" role="status" aria-label={gt`Loading messages`}>
              {LOADING_BUBBLES.map((size) => (
                <div
                  key={size}
                  data-loading-bubble=""
                  className={cn("overflow-hidden", BUBBLE_RADIUS, size)}
                >
                  <Skeleton className="size-full" />
                </div>
              ))}
            </div>
          ) : (
            <>
              {hasEarlier ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-3 self-center"
                  onClick={onLoadEarlier}
                >
                  <T>Load earlier messages</T>
                </Button>
              ) : null}
              {openingMessage && !hasEarlier && <div className="mb-4">{openingMessage}</div>}
              {items.length === 0 && !openingMessage ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-1 py-10 text-center">
                  <BotAvatar bot={bot} size="lg" className="mb-3" />
                  <p className="max-w-full truncate text-base font-medium">
                    <T>
                      Say hi to <Var>{name}</Var>
                    </T>
                  </p>
                  <p className="w-full max-w-sm wrap-anywhere text-sm text-muted-foreground">
                    {bot.manifest.title}
                  </p>
                </div>
              ) : (
                <ol className="flex min-w-0 flex-col">
                  {items.map((item, index) => (
                    <li
                      key={item.id}
                      data-item-id={item.id}
                      data-item-kind={item.kind}
                      className={cn("flex min-w-0 flex-col", itemGap(items[index - 1], item))}
                    >
                      {item.kind === "message" ? (
                        <BotMessageBubble
                          item={
                            item.source === "you" && requestId(item.text)
                              ? { ...item, text: gt`Create a copy` }
                              : item
                          }
                          bot={bot}
                          chatRef={chatRef}
                          cwd={bot.project.workspaceRoot}
                        />
                      ) : item.kind === "details" ? (
                        <BotWorkDetails item={item} bot={bot} chatRef={chatRef} />
                      ) : (
                        <DaySeparator item={item} />
                      )}
                      {index === reply && id && (!working || next >= 0) && (
                        <TemplateReply key={id} bot={bot} id={id} />
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {showWorking ? (
                <div
                  className={cn(
                    "flex min-w-0 items-center gap-2 text-sm text-muted-foreground",
                    items.length > 0 && "mt-3",
                  )}
                  role="status"
                >
                  <BotAvatar bot={bot} size="xs" working />
                  <span className="truncate">
                    <T>
                      <Var>{name}</Var> is working…
                    </T>
                  </span>
                </div>
              ) : null}
            </>
          )}
          {footer && status !== "error" ? (
            <div className="mt-4 flex min-w-0 flex-col">{footer}</div>
          ) : null}
        </div>
      </div>
      {scrolledUp && status !== "error" ? (
        // The outline button is translucent in dark mode; this solid backing keeps bubble text from
        // showing through and lifts it to the header pill's tone instead of a near-black spot.
        <div
          data-jump-backing=""
          // oxlint-disable-next-line shadcn/no-raw-colors -- Opaque match for BOTS_THEME.pill over the zinc chat.
          className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-background shadow-md dark:bg-zinc-700 dark:ring-1 dark:ring-white/16"
        >
          <SharedTooltipTrigger
            render={
              <Button
                variant="outline"
                size="icon-sm-pill"
                aria-label={gt`Jump to latest`}
                onClick={jumpToLatest}
              />
            }
            label={<T>Jump to latest</T>}
          >
            <ArrowDownIcon />
          </SharedTooltipTrigger>
        </div>
      ) : null}
    </div>
  );
}

function DaySeparator({ item }: { item: BotChatDayItem }) {
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  const label = botChatDayLabel(item.at, nowMs, useFormattingLocale());
  return (
    <p className="self-center pb-3 text-xs font-medium text-muted-foreground">
      {label.kind === "today" ? (
        <T>Today</T>
      ) : label.kind === "yesterday" ? (
        <T>Yesterday</T>
      ) : (
        label.text
      )}
    </p>
  );
}
