import { T, useGT } from "gt-react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { useId, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup } from "~/components/ui/popover";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";

import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { BOTS_THEME } from "../screen/botsTheme";
import { filterMentionOptions, mentionQueryAt } from "./roomMentionQuery";
import { ROOM_MAX_MESSAGE_CHARS, type RoomMember } from "./roomTypes";

/** The room's composer: Enter sends, Shift+Enter breaks the line, "@" suggests the room's members. */
export function RoomComposer(props: {
  members: ReadonlyArray<RoomMember & { readonly bot: Bot }>;
  running: boolean;
  error: string | null;
  onSend: (text: string) => void;
  onStop: () => void;
}): React.ReactElement {
  const gt = useGT();
  const listId = useId();
  const [text, setText] = useState("");
  const [field, setField] = useState<HTMLTextAreaElement | null>(null);
  const [pill, setPill] = useState<HTMLDivElement | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [highlight, setHighlight] = useState({ query: "", index: 0 });

  const trimmed = text.trim();
  const canSend = trimmed !== "" && !props.running;
  const placeholder = gt`Message the room`;

  const mention = caret === null ? null : mentionQueryAt(text, caret);
  const options = mention ? filterMentionOptions(props.members, mention.query) : [];
  const open = mention !== null && options.length > 0 && mention.start !== dismissedAt;
  const activeIndex =
    mention !== null && highlight.query === mention.query
      ? Math.min(highlight.index, options.length - 1)
      : 0;
  const active = open ? options[activeIndex] : undefined;
  const optionId = (handle: string) => `${listId}-${handle}`;

  const syncCaret = (target: HTMLTextAreaElement) => {
    setCaret(target.selectionStart === target.selectionEnd ? target.selectionStart : null);
  };

  const insert = (member: RoomMember) => {
    if (mention === null || caret === null || field === null) return;
    const next = `${text.slice(0, mention.start)}@${member.handle} ${text.slice(caret)}`;
    // Cutting the draft to fit would silently drop its end; leave it as typed instead.
    if (next.length > ROOM_MAX_MESSAGE_CHARS) return;
    const cursor = mention.start + member.handle.length + 2;
    flushSync(() => setText(next));
    field.setSelectionRange(cursor, cursor);
    setCaret(cursor);
  };

  const send = () => {
    if (!canSend) return;
    props.onSend(trimmed);
    setText("");
    setCaret(0);
  };

  // The same scrollbar gutter as the transcript keeps the two columns lined up at every width.
  return (
    <div className="w-full shrink-0 overflow-hidden scrollbar-gutter-both border-t border-border py-3">
      <div className={cn(BOTS_THEME.chatColumn, "flex flex-col gap-1.5")}>
        {props.running ? (
          <p className="px-3 text-xs text-muted-foreground">
            <T>The bots are taking turns (up to 3 rounds).</T>
          </p>
        ) : null}
        {props.error ? (
          <p role="alert" className="px-3 text-xs text-destructive">
            {props.error}
          </p>
        ) : null}
        <div
          ref={setPill}
          className={cn(
            BOTS_THEME.composerPill,
            // The textarea inherits this size; 16px on touch keeps iOS from zooming in on focus.
            "ps-2 text-(length:--font-size-prompt-touch) sm:text-sm [&_textarea]:resize-none",
            text.includes("\n") && "rounded-3xl",
          )}
        >
          <Textarea
            unstyled
            ref={setField}
            className="flex max-h-40 min-w-0 flex-1 self-center overflow-y-auto"
            rows={1}
            maxLength={ROOM_MAX_MESSAGE_CHARS}
            aria-label={placeholder}
            placeholder={placeholder}
            aria-autocomplete="list"
            aria-controls={open ? listId : undefined}
            aria-activedescendant={active ? optionId(active.handle) : undefined}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              syncCaret(event.target);
              setDismissedAt(null);
            }}
            onSelect={(event) => syncCaret(event.currentTarget)}
            onFocus={(event) => syncCaret(event.currentTarget)}
            onBlur={() => setCaret(null)}
            onKeyDown={(event) => {
              // Some IMEs confirm a composition with an Enter that reports keyCode 229 but not isComposing.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
              if (open && mention !== null) {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setDismissedAt(mention.start);
                  return;
                }
                if ((event.key === "ArrowDown" || event.key === "ArrowUp") && plain) {
                  event.preventDefault();
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setHighlight({
                    query: mention.query,
                    index: (activeIndex + step + options.length) % options.length,
                  });
                  return;
                }
                if ((event.key === "Enter" || event.key === "Tab") && plain && active) {
                  event.preventDefault();
                  insert(active);
                  return;
                }
                // A modified Enter must not send a half-typed mention; Shift+Enter still breaks the line.
                if (event.key === "Enter") {
                  if (!event.shiftKey) event.preventDefault();
                  return;
                }
              }
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (!event.repeat) send();
              }
            }}
          />
          {props.running ? (
            <Button variant="outline" size="sm-pill" onClick={props.onStop}>
              <SquareIcon className="fill-current" />
              <T>Stop</T>
            </Button>
          ) : null}
          <Button size="icon-sm-pill" aria-label={gt`Send`} disabled={!canSend} onClick={send}>
            <ArrowUpIcon />
          </Button>
        </div>
      </div>
      <Popover
        open={open}
        modal={false}
        onOpenChange={(next, details) => {
          if (next || details.event?.target === field) return;
          if (mention !== null) setDismissedAt(mention.start);
        }}
      >
        <PopoverPopup
          anchor={pill}
          side="top"
          align="start"
          sideOffset={6}
          padding="compact"
          width="sm"
          initialFocus={false}
          finalFocus={false}
        >
          <div id={listId} role="listbox" aria-label={gt`Room members`} className="-mx-1.5">
            {options.map((member, index) => (
              <div
                key={member.handle}
                id={optionId(member.handle)}
                role="option"
                aria-selected={index === activeIndex}
                className={cn(
                  "flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                  index === activeIndex &&
                    "bg-accent text-accent-foreground dark:bg-white/10 dark:text-foreground",
                )}
                onMouseMove={() => {
                  if (index !== activeIndex) setHighlight({ query: mention?.query ?? "", index });
                }}
                // Keeps focus, and the caret, in the textarea.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(member)}
              >
                <span aria-hidden className="flex shrink-0">
                  <BotAvatar bot={member.bot} size="xs" />
                </span>
                <span className="shrink-0 font-medium">@{member.handle}</span>
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {member.name}
                </span>
              </div>
            ))}
          </div>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
