import { useContext } from "react";
import { OpenPost, PostScope, postMessage, postFor } from "./xDraft/postScope";
import { PostLink } from "./xDraft/XPostThread";
import { xAccount } from "./xDraft/xWriterConfig";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon, MessagesSquareIcon, RepeatIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useAssetUrls } from "~/assets/assetUrls";
import ChatMarkdown from "~/components/ChatMarkdown";
import { MessageCopyButton } from "~/components/chat/MessageCopyButton";
import { AttachmentImage } from "~/components/media/AttachmentImage";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { cn } from "~/lib/utils";
import { useEnvironment } from "~/state/environments";
import { joinDiffFilePath } from "~/diffFileActions";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "~/timestampFormat";
import {
  type ChatFileAttachment,
  type ChatImageAttachment,
  isFileAttachment,
  isImageAttachment,
} from "~/types";

import type { Bot } from "../botRoster";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import { BotFileAction } from "./BotFileAction";
import { BotFileCard } from "./BotFileCard";
import type { BotChatMessageItem } from "./botChatItems";
import {
  messageDefinitions,
  rendersNothing,
  splitBubbleBlocks,
  splitTextLinks,
} from "./bubbleBlocks";
import {
  PostMessage,
  PostRevision,
  XDraftMessageChip,
  XDraftUpdateChip,
} from "./xDraft/XDraftChips";
import {
  isFactGateEcho,
  parseXDraft,
  parseXDraftCardMessage,
  parseXDraftUpdate,
} from "./xDraft/xDraftFence";

const WIDE_BUBBLE = "w-full max-w-full min-w-0 overflow-x-auto";
const SHORT_CELL_LENGTH = 16;
const DRAFT_OPEN = /^\s*(`{3,}|~{3,})[ \t]*x-draft(?:\s|$)/;
const DRAFT_HEADER = /(?:^|\n)[ \t]*DRAFT for @\w+ \([\w-]+\), run [\w-]+\/[\w-]+\s*$/;

function ArchivedDraft({ text }: { text: string }) {
  const gt = useGT();
  return (
    <Collapsible render={<div className={cn(BOTS_THEME.chatCard, "min-w-0 max-w-[85%]")} />}>
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
        <span className="shrink-0">{gt`X draft`}</span>
        <span className="min-w-0 flex-1 truncate text-left text-xs font-normal text-muted-foreground group-aria-expanded:hidden">
          {text.trim().split("\n", 1)[0]}
        </span>
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground group-aria-expanded:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel animate={false}>
        <pre className="mx-2 mb-2 rounded-xl bg-muted px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-break-word">
          {text}
        </pre>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/**
 * Tags short table cells ("Drive time", "4.4 (1,980)") so they keep one line in a narrow chat while
 * longer ones still wrap. ChatMarkdown owns the cells, and streaming rewrites them, so it watches.
 */
function markShortCells(element: HTMLElement | null) {
  if (!element) return;
  const mark = () => {
    for (const cell of element.querySelectorAll("th, td")) {
      const short = (cell.textContent ?? "").trim().length <= SHORT_CELL_LENGTH;
      if (cell.hasAttribute("data-short-cell") !== short) {
        cell.toggleAttribute("data-short-cell", short);
      }
    }
  };
  mark();
  const observer = new MutationObserver(mark);
  observer.observe(element, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}

function useImageUrls(
  environmentId: EnvironmentId,
  shown: ReadonlyArray<ChatImageAttachment>,
): ReadonlyMap<string, string> {
  const urls = useAssetUrls(
    environmentId,
    shown.map((attachment) => ({
      _tag: "attachment" as const,
      attachmentId: attachment.id,
      fileName: attachment.name,
      mimeType: attachment.mimeType,
    })),
  );
  return new Map(
    shown.flatMap((attachment, index) => {
      const url = urls[index] ?? attachment.previewUrl;
      return url ? [[attachment.id, url] as const] : [];
    }),
  );
}

function SourceChip({ source }: { source: BotChatMessageItem["source"] }) {
  const gt = useGT();
  if (source !== "routine" && source !== "other") return null;
  const Icon = source === "routine" ? RepeatIcon : MessagesSquareIcon;
  return (
    <span className={cn(BOTS_THEME.chip, "self-end text-muted-foreground")}>
      <Icon className="size-3 shrink-0" />
      <span className="truncate">
        {source === "routine" ? gt`From a routine` : gt`From another chat`}
      </span>
    </span>
  );
}

function UserText({ text }: { text: string }) {
  return splitTextLinks(text).map((part, index) =>
    part.kind === "link" ? (
      <a
        // oxlint-disable-next-line react/no-array-index-key -- parts have no identity beyond their order
        key={index}
        href={part.text}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2"
      >
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );
}

function BubbleMeta({
  item,
  environmentId,
}: {
  item: BotChatMessageItem;
  environmentId: EnvironmentId;
}) {
  const timestampFormat = useEnvironmentSettings(
    environmentId,
    (settings) => settings.timestampFormat,
  );
  const nowMinute = useNowMinute();
  const time = formatDayAwareTimestamp(item.at, timestampFormat, Date.parse(`${nowMinute}:00Z`));
  return (
    <div
      data-bot-bubble-meta=""
      className={cn(
        "flex shrink-0 items-center gap-0.5 opacity-0 group-hover/bubble:opacity-100 group-focus-within/bubble:opacity-100 pointer-coarse:opacity-100",
        item.role === "user" && "flex-row-reverse",
      )}
    >
      {item.text.trim() === "" ? null : (
        <MessageCopyButton text={item.text} size="icon-xs" variant="ghost" />
      )}
      <SharedTooltipTrigger
        render={<time dateTime={item.at} className="text-2xs text-muted-foreground tabular-nums" />}
        label={formatChatTimestampTooltip(item.at, timestampFormat)}
      >
        {time}
      </SharedTooltipTrigger>
    </div>
  );
}

function AttachmentCard({
  file,
  environmentId,
  sizeLabel,
}: {
  file: ChatFileAttachment;
  environmentId: EnvironmentId;
  sizeLabel: string;
}) {
  const configPath = useEnvironment(environmentId)?.serverConfig?.keybindingsConfigPath;
  // deriveServerPaths places attachments beside keybindings.json; attachmentFileExtension
  // stores unrecognized extensions (including the reserved .part suffix) as .bin.
  const directory = configPath?.match(/^(.*[\\/])keybindings\.json$/)?.[1];
  const filename = file.name.split(/[\\/]/).at(-1) ?? "";
  const extension = /^.+(\.[a-z0-9]{1,10})$/i.exec(filename)?.[1]?.toLowerCase();
  const suffix = extension && extension !== ".part" ? extension : ".bin";
  const path =
    directory && /^[a-z0-9_-]+$/i.test(file.id)
      ? joinDiffFilePath(directory, `attachments/${file.id}${suffix}`)
      : null;
  return (
    <BotFileAction environmentId={environmentId} path={path}>
      {(open) => <BotFileCard name={file.name} sizeLabel={sizeLabel} onOpen={open} />}
    </BotFileAction>
  );
}

// An opening post prompt is a read-only copy of a main chat message or its
// saved brief. It has no event or timestamp of its own in the post chat.
type PostPrompt = Pick<BotChatMessageItem, "text" | "source" | "attachments"> & {
  kind: "post-prompt";
  role: "user";
};

export function BotMessageBubble({
  item,
  bot,
  chatRef,
  cwd,
}: {
  item: BotChatMessageItem | PostPrompt;
  bot: Bot;
  chatRef: ScopedThreadRef;
  cwd: string;
}): React.ReactElement | null {
  const gt = useGT();
  const messages = useMessages();
  const locale = useFormattingLocale();
  const isBot = item.role === "bot";
  const accent = botAccent(bot.manifest);
  const images = item.attachments.filter(isImageAttachment);
  const urls = useImageUrls(chatRef.environmentId, images);
  const files = item.attachments.filter(isFileAttachment);
  // A wide block (table, code) takes the whole row, so its time and copy button go under it.
  const rows: Array<{ key: string; node: ReactNode; wide?: boolean }> = [];
  // Buttons on the X writer's draft card send these; they show as small chips, not bubbles.
  const openPost = useContext(OpenPost);
  const scope = useContext(PostScope);
  // Only a bot with a valid xwriter.json turns its messages into drafts and chips.
  const writer = openPost !== null || scope !== null;
  const prompt = item.kind === "post-prompt";
  const content = scope && !isBot && !prompt ? postMessage(item.text) : item.text;
  const cardMessage = isBot || prompt ? null : parseXDraftCardMessage(content);
  const rounds = new Set<string>();
  let postReply = false;

  if (isBot) {
    const blocks = splitBubbleBlocks(item.text);
    const definitions = blocks.length > 1 ? messageDefinitions(item.text) : "";
    let afterDraftCard = false;
    for (const [index, block] of blocks.entries()) {
      const next = blocks[index + 1];
      const markdown =
        !writer && block.kind === "text" && next?.kind === "code" && DRAFT_OPEN.test(next.markdown)
          ? block.markdown.replace(DRAFT_HEADER, "").trimEnd()
          : block.markdown;
      if (!markdown) continue;
      if (definitions !== "" && block.kind === "text" && rendersNothing(block.markdown)) continue;
      // Do not resurface obsolete diagnostics from archived chats.
      if (afterDraftCard && block.kind === "text" && isFactGateEcho(block.markdown)) continue;
      afterDraftCard = false;
      const update =
        block.kind === "text" && !item.streaming ? parseXDraftUpdate(block.markdown) : null;
      if (update && !writer) continue;
      if (
        update &&
        scope &&
        update.run.slice(0, -3) === scope.run.slice(0, -3) &&
        /-a[123]$/.test(update.run)
      ) {
        postReply = true;
        rows.push({
          key: `revision-${index}`,
          wide: true,
          node: <PostRevision update={update} environmentId={chatRef.environmentId} cwd={cwd} />,
        });
        continue;
      }
      if (update) {
        rows.push({
          key: `block-${index}`,
          node: (
            <XDraftUpdateChip update={update} environmentId={chatRef.environmentId} cwd={cwd} />
          ),
        });
        continue;
      }
      // The X writer's ```x-draft fence is a post; every other code block stays a code block.
      const marker = !writer && block.kind === "code" && DRAFT_OPEN.exec(markdown)?.[1];
      if (marker) {
        const lines = markdown.split(/\r?\n/).slice(1);
        const last = lines.at(-1)?.trim();
        if (last?.startsWith(marker) && [...last].every((char) => char === marker[0])) lines.pop();
        rows.push({
          key: `draft-${index}`,
          node: <ArchivedDraft text={lines.join("\n")} />,
        });
        afterDraftCard = true;
        continue;
      }
      const xDraft = writer && block.kind === "code" ? parseXDraft(block.markdown) : null;
      if (xDraft) {
        const post =
          openPost && postFor(openPost.config, xDraft.account, xDraft.runId, xDraft.count);
        if (scope || !openPost || !post) {
          postReply = true;
          rows.push({
            key: `post-${index}`,
            wide: true,
            node: <PostMessage text={xDraft.text} revision={xDraft} />,
          });
          afterDraftCard = true;
          continue;
        }
        const id = post.account + "/" + post.batch;
        if (!rounds.has(id))
          rows.push({
            key: id,
            wide: true,
            node: (
              <PostLink
                post={post}
                open={openPost.open}
                handle={xAccount(openPost.config, post.account)?.handle ?? post.account}
                text={xDraft.text}
              />
            ),
          });
        rounds.add(id);
        afterDraftCard = true;
        continue;
      }
      rows.push({
        key: `block-${index}`,
        wide: block.kind !== "text",
        node: (
          <div
            data-bubble-block={block.kind}
            ref={block.kind === "table" ? markShortCells : undefined}
            className={cn(
              BOTS_THEME.bubble,
              BOTS_THEME.bubbleBot,
              block.kind === "text" ? "min-w-0" : WIDE_BUBBLE,
              // Important: the unlayered `.chat-markdown th, td { text-wrap: pretty }` outranks utilities.
              block.kind === "table" && "[&_[data-short-cell]]:whitespace-nowrap!",
            )}
          >
            <ChatMarkdown
              className={`text-(length:--bots-text-body,0.9375rem) leading-6`}
              text={block.kind === "code" ? markdown : definitions + markdown}
              cwd={cwd}
              environmentId={chatRef.environmentId}
              threadRef={chatRef}
              isStreaming={item.streaming}
              streamingId={index === 0 ? item.id : `${item.id}:${index}`}
            />
          </div>
        ),
      });
    }
  } else if (cardMessage) {
    if (writer) rows.push({ key: "text", node: <XDraftMessageChip message={cardMessage} /> });
  } else if (item.text.trim() !== "") {
    rows.push({
      key: "text",
      node: (
        <div
          data-bubble-block="user"
          className={cn(
            BOTS_THEME.bubble,
            BOTS_THEME.bubbleUser,
            accent.bubble,
            "min-w-0 whitespace-pre-wrap",
          )}
        >
          <UserText text={content} />
        </div>
      ),
    });
  }
  if (images.length > 0) {
    rows.push({
      key: "images",
      node: (
        <div className={cn("flex min-w-0 flex-wrap gap-2", !isBot && "justify-end")}>
          {images.map((image) => {
            const src = urls.get(image.id);
            return src ? (
              <a
                key={image.id}
                href={src}
                target="_blank"
                rel="noreferrer"
                aria-label={gt`Open ${{ name: image.name }}`}
                className="block overflow-hidden rounded-2xl border border-border/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <AttachmentImage
                  name={image.name}
                  mimeType={image.mimeType}
                  src={src}
                  alt={image.name}
                  decoding="async"
                  className="block max-h-60 max-w-60 object-cover"
                />
              </a>
            ) : (
              <div
                key={image.id}
                className="flex size-32 items-center justify-center rounded-2xl border border-border/60 bg-muted px-2 text-center text-xs text-muted-foreground"
              >
                <span className="line-clamp-3 break-all">{image.name}</span>
              </div>
            );
          })}
        </div>
      ),
    });
  }
  for (const file of files) {
    const extension = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toUpperCase();
    const size = formatAttachmentSize(file.sizeBytes, messages, locale);
    rows.push({
      key: file.id,
      node: (
        <AttachmentCard
          environmentId={chatRef.environmentId}
          file={file}
          sizeLabel={extension ? `${extension} · ${size}` : size}
        />
      ),
    });
  }

  if (!rows.length) return null;
  return (
    <div data-bot-message={item.role} className="group/bubble flex w-full min-w-0 flex-col gap-2">
      {isBot ? null : <SourceChip source={item.source} />}
      {rows.map((row, index) => (
        <div
          key={row.key}
          className={cn(
            "flex w-full min-w-0 items-end gap-1",
            !isBot && "flex-row-reverse",
            row.wide && "flex-col items-start",
          )}
        >
          {row.node}
          {!prompt && !postReply && !rounds.size && index === rows.length - 1 ? (
            <BubbleMeta
              item={content === item.text ? item : { ...item, text: content }}
              environmentId={chatRef.environmentId}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
