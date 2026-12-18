import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react";
import { ArrowUpIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { cn, newMessageId } from "~/lib/utils";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

import type { Bot } from "../botRoster";
import { useBotModel } from "../chat/useBotModel";
import { BOT_MESSAGES } from "../contracts/botMessages";
import { BOTS_THEME } from "../screen/botsTheme";
import { requestRoutine, routineRequestText } from "./addRoutine";

/** A cancelled send is neither sent nor an error to show. */
const SEND_INTERRUPTED = Symbol("send-interrupted");

type Notice =
  | { readonly kind: "sent" }
  | { readonly kind: "error"; readonly message: string }
  | null;

/**
 * Asks the bot, in its own chat, to set up a routine; the bot creates the scheduled task itself.
 */
export function AddRoutineForm({
  bot,
  onSent,
}: {
  bot: Bot;
  /** Called once the bot has the request, e.g. to close the dialog it sits in. */
  onSent?: () => void;
}): React.ReactElement {
  const gt = useGT();
  const messages = useMessages();
  const fieldId = useId();
  const noticeId = useId();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const botModel = useBotModel(bot);
  const name = bot.manifest.name;
  const noChat = bot.chatRef === null;
  // Without the bot's model nothing is sent; the text stays and the note below says why.
  const noModel = botModel === null;
  const canSend = !noChat && !noModel && !sending && routineRequestText(text) !== null;

  async function send() {
    if (!canSend) return;
    setSending(true);
    setNotice(null);
    const result = await requestRoutine(bot, text, {
      modelSelection: botModel,
      newIds: () => ({ messageId: newMessageId(), createdAt: new Date().toISOString() }),
      send: async (request) => {
        const turn = await startTurn(request);
        if (turn._tag === "Success") return;
        if (isAtomCommandInterrupted(turn)) throw SEND_INTERRUPTED;
        throw squashAtomCommandFailure(turn);
      },
    });
    setSending(false);
    if (result.status === "sent") {
      setText("");
      setNotice({ kind: "sent" });
      toastManager.add({ type: "success", title: gt`Sent to ${{ name }}` });
      onSent?.();
      return;
    }
    if (result.status !== "failed" || result.error === SEND_INTERRUPTED) return;
    setNotice({
      kind: "error",
      message: errorDisplayMessage(result.error, m) ?? gt`Could not send it. Try again.`,
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  }

  return (
    <form
      data-routines-footer
      className="flex min-w-0 flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <Label htmlFor={fieldId} className="sr-only">
        {messages(BOT_MESSAGES.askTheBot)}
      </Label>
      <div
        className={cn(
          BOTS_THEME.composerPill,
          "gap-1 rounded-2xl p-1 text-sm has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring",
        )}
      >
        {/* The margin keeps scrolled lines clear of the pill's rounded edge; the height holds three
            whole lines plus the small field's padding. */}
        <Textarea
          id={fieldId}
          rows={1}
          size="sm"
          unstyled
          className="my-1 min-w-0 flex-1 *:max-h-[calc(3lh+--spacing(1.5))] *:resize-none"
          value={text}
          disabled={noChat}
          readOnly={sending}
          placeholder={gt`Describe a routine for ${{ name }}…`}
          aria-describedby={noticeId}
          aria-invalid={notice?.kind === "error" || undefined}
          onChange={(event) => {
            setText(event.target.value);
            if (notice?.kind === "sent") setNotice(null);
          }}
          onKeyDown={onKeyDown}
        />
        <SharedTooltipTrigger
          render={
            <Button
              type="submit"
              // Solid only once there is something to send; empty, it stays a quiet disabled circle.
              variant={canSend || sending ? "default" : "secondary"}
              size="icon-sm-pill"
              className="shrink-0"
              aria-label={gt`Ask ${{ name }}`}
              disabled={!canSend}
            />
          }
          label={gt`Ask ${{ name }}`}
        >
          {sending ? <Spinner /> : <ArrowUpIcon aria-hidden />}
        </SharedTooltipTrigger>
      </div>
      <p
        id={noticeId}
        role={notice?.kind === "error" ? "alert" : "status"}
        className={
          notice?.kind === "error"
            ? "px-2 text-xs text-destructive wrap-break-word"
            : "px-2 text-xs text-muted-foreground wrap-break-word"
        }
      >
        {notice?.kind === "sent"
          ? gt`Sent. ${{ name }} will confirm in the chat.`
          : notice?.kind === "error"
            ? notice.message
            : noModel && !noChat
              ? gt`Pick a model for ${{ name }} first.`
              : gt`${{ name }} sets it up and tells you the next run time.`}
      </p>
    </form>
  );
}
