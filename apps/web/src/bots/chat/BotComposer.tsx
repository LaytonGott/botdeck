import { useContext } from "react";
import { PostScope, postTurn } from "./xDraft/postScope";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef, UploadChatImageAttachment } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowUpIcon, MicIcon, PlusIcon, SquareIcon, XIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { m } from "~/i18n/messages";
import { cn, newMessageId } from "~/lib/utils";
import { TextFieldSpeechControls, useTextFieldSpeech } from "~/speech/useTextFieldSpeech";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../botRoster";
import {
  SkillQuarantineNotices,
  useGitHubSkillsCheck,
} from "../details/skills/GitHubSkillsSection";
import { UNCHECKED } from "../details/skills/skillTamper";
import { BOTS_THEME, botAccent } from "../screen/botsTheme";
import {
  buildBotMessageInput,
  readImageAttachment,
  type BotMessageDraft,
  type ImageAttachmentResult,
} from "./botComposerSend";
import {
  capDraftImages,
  EMPTY_BOT_COMPOSER_DRAFT,
  useBotComposerDrafts,
} from "./botComposerDrafts";
import { useBotChatItems } from "./useBotChatItems";
import { useBotModel } from "./useBotModel";
import { useBotPendingRequests } from "./useBotPendingRequests";

/** One text line in `BOTS_THEME.composerField` (py-2 around a 20 px line). */
const ONE_LINE_FIELD_PX = 36;
/**
 * Disabled keeps the bot's hue under a veil: white in light, and in dark the chat surface
 * (`BOTS_THEME.chatSurface`, under the pill's faint fill) at 65%, so the hex shows at about 35%.
 */
const ROUND_BUTTON =
  "mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full disabled:bg-linear-to-b disabled:from-white/45 disabled:to-white/45 dark:disabled:from-(--bots-chat-surface)/65 dark:disabled:to-(--bots-chat-surface)/65 disabled:*:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** A soft muted circle in both themes, so it balances the accent action on the right. */
const ADD_BUTTON =
  "bg-foreground/6 text-muted-foreground hover:bg-foreground/10 hover:text-foreground";

const keepFocus = (event: PointerEvent) => event.preventDefault();

type ImageRead = Promise<ReadonlyArray<UploadChatImageAttachment>>;

/** Image reads still in flight per chat; a read lands in the draft unless a send took it first. */
const pendingReads = new Map<string, Set<ImageRead>>();

function takeReads(chatKey: string): ReadonlyArray<ImageRead> {
  const reads = pendingReads.get(chatKey);
  pendingReads.delete(chatKey);
  const taken = [...(reads ?? [])];
  reads?.clear();
  return taken;
}

const draftHasContent = (draft: BotMessageDraft) =>
  draft.text.trim().length > 0 || draft.images.length > 0;

/** The Bots mode composer: a rounded pill with images, a plain text field and one action. */
export function BotComposer({
  bot,
  chatRef,
}: {
  bot: Bot;
  chatRef: ScopedThreadRef;
}): React.ReactElement | null {
  const chatKey = scopedThreadKey(chatRef);
  return <ComposerPill key={chatKey} bot={bot} chatRef={chatRef} chatKey={chatKey} />;
}

function ComposerPill({
  bot,
  chatRef,
  chatKey,
}: {
  bot: Bot;
  chatRef: ScopedThreadRef;
  chatKey: string;
}) {
  const gt = useGT();
  const draft = useBotComposerDrafts((state) => state.drafts[chatKey] ?? EMPTY_BOT_COMPOSER_DRAFT);
  const setText = useBotComposerDrafts((state) => state.setText);
  const addImages = useBotComposerDrafts((state) => state.addImages);
  const removeImage = useBotComposerDrafts((state) => state.removeImage);
  const clear = useBotComposerDrafts((state) => state.clear);
  const restore = useBotComposerDrafts((state) => state.restore);
  // Every message carries the bot's model and effort, so a chat left on another model moves to it.
  const botModel = useBotModel(bot);
  const scope = useContext(PostScope);
  const { working } = useBotChatItems(chatRef);
  const { questions } = useBotPendingRequests(chatRef);
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn, { reportFailure: false });
  const checkSkills = useGitHubSkillsCheck(bot);
  const desktop = useMediaQuery("md");
  const [sending, setSending] = useState(false);
  const [tall, setTall] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const accent = botAccent(bot.manifest);
  const speech = useTextFieldSpeech({
    environmentId: chatRef.environmentId,
    projectId: bot.ref.projectId,
    ownerKey: JSON.stringify(["bot-composer", chatKey]),
    text: draft.text,
    textareaRef,
    onTextChange: (text) => setText(chatKey, text),
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the field's laid-out height to round the pill only while it holds one line
  useLayoutEffect(() => {
    const field = textareaRef.current;
    if (field) setTall(field.offsetHeight > ONE_LINE_FIELD_PX);
  });

  const hasContent = draftHasContent(draft);
  const placeholder =
    questions.length > 0
      ? gt`Answer above, or type a reply…`
      : gt`Message ${{ name: bot.manifest.name }}…`;

  function rejectTitle(reason: Extract<ImageAttachmentResult, { ok: false }>["reason"]) {
    if (reason === "not-image") return gt`Only images can be added`;
    if (reason === "too-large") return gt`Image is too large`;
    return gt`Image could not be read`;
  }

  function addFiles(files: ReadonlyArray<File>) {
    if (files.length === 0) return;
    const read = readImages(files);
    const reads = pendingReads.get(chatKey) ?? new Set<ImageRead>();
    pendingReads.set(chatKey, reads.add(read));
    void read.then((images) => {
      if (!reads.delete(read)) return;
      if (reads.size === 0 && pendingReads.get(chatKey) === reads) pendingReads.delete(chatKey);
      if (images.length > 0) addImages(chatKey, images);
    });
  }

  async function readImages(files: ReadonlyArray<File>) {
    const results = await Promise.all(files.map(readImageAttachment));
    const reasons = new Set(results.flatMap((result) => (result.ok ? [] : [result.reason])));
    for (const reason of reasons) toastManager.add({ type: "error", title: rejectTitle(reason) });
    return results.flatMap((result) => (result.ok ? [result.attachment] : []));
  }

  async function send() {
    // Draft, image reads and model are taken at Enter; later edits start the next draft.
    const typed = useBotComposerDrafts.getState().drafts[chatKey] ?? EMPTY_BOT_COMPOSER_DRAFT;
    const model = botModel;
    if (!model) {
      // Nothing is sent without the bot's model; the draft stays for when one is picked.
      if (draftHasContent(typed) || pendingReads.has(chatKey)) {
        toastManager.add({
          type: "error",
          title: gt`Message not sent`,
          description: gt`Pick a model for ${{ name: bot.manifest.name }} first.`,
        });
      }
      return;
    }
    const reads = takeReads(chatKey);
    if (reads.length === 0 && !draftHasContent(typed)) return;
    clear(chatKey);
    setSending(true);
    // A changed GitHub skill is quarantined before the turn starts and the message goes out anyway;
    // one that couldn't be switched off, or a check that couldn't run, keeps the draft.
    const [read, checked] = await Promise.all([
      Promise.all(reads).then((images) => images.flat()),
      checkSkills().catch(() => UNCHECKED),
    ]);
    const sent = { text: typed.text, images: capDraftImages([...typed.images, ...read]) };
    if (checked.failed || checked.live.length > 0) {
      setSending(false);
      restore(chatKey, sent);
      toastManager.add({
        type: "error",
        title: gt`Message not sent`,
        description: checked.failed
          ? gt`Couldn't check this bot's GitHub skills, so the message wasn't sent. Try again.`
          : gt`${{ names: checked.live.join(", ") }} changed and couldn't be switched off. Fix its files, then try again.`,
      });
      return;
    }
    const message = buildBotMessageInput(
      chatRef,
      sent,
      { messageId: newMessageId(), createdAt: new Date().toISOString() },
      model,
    );
    if (!message) {
      setSending(false);
      return;
    }
    const result = await startTurn(postTurn(message, scope));
    setSending(false);
    if (result._tag === "Success") return;
    restore(chatKey, sent);
    toastManager.add({
      type: "error",
      title: gt`Message not sent`,
      description:
        errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Could not send the message.`,
    });
  }

  function submit() {
    if (sending) return;
    speech.submitAfterDictation(() => void send());
  }

  async function stop() {
    const result = await interruptTurn({
      environmentId: chatRef.environmentId,
      input: { threadId: chatRef.threadId },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Could not stop the bot`,
        description:
          errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Try again in a moment.`,
      });
    }
  }

  const action = sending
    ? "sending"
    : working && !hasContent
      ? "stop"
      : hasContent || !speech.available
        ? "send"
        : speech.state.phase === "idle"
          ? "mic"
          : null;
  const roundButton = cn(ROUND_BUTTON, accent.solid, accent.onSolid);

  return (
    <div className={cn(BOTS_THEME.chatColumn, "relative shrink-0 pb-4")}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-full h-6 bg-linear-to-t from-background to-transparent dark:hidden"
      />
      <SkillQuarantineNotices bot={bot} />
      <div
        className={cn(
          BOTS_THEME.composerPill,
          // A firmer edge in dark, where the raised fill alone sits close to the chat surface.
          "flex-wrap gap-y-0.5 dark:border-white/12",
          (tall || draft.images.length > 0 || speech.preview) && "rounded-3xl",
        )}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) event.preventDefault();
        }}
        onDrop={(event) => {
          const files = [...event.dataTransfer.files];
          if (files.length === 0) return;
          event.preventDefault();
          addFiles(files);
        }}
      >
        {draft.images.length > 0 ? (
          <ul className="flex basis-full flex-wrap gap-2 px-1.5 pt-1.5">
            {draft.images.map((image, index) => (
              <li key={image.dataUrl} className="relative">
                <img
                  src={image.dataUrl}
                  alt={image.name}
                  className="size-12 rounded-xl border border-border object-cover"
                />
                <button
                  type="button"
                  aria-label={gt`Remove ${{ name: image.name }}`}
                  onClick={() => removeImage(chatKey, index)}
                  className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-background bg-foreground text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          aria-label={gt`Add images`}
          className={cn(ROUND_BUTTON, ADD_BUTTON)}
          onPointerDown={keepFocus}
          onClick={() => fileInputRef.current?.click()}
        >
          <PlusIcon className="size-4" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            event.currentTarget.value = "";
            addFiles(files);
          }}
        />
        <textarea
          ref={textareaRef}
          rows={1}
          autoFocus={desktop}
          className={cn(BOTS_THEME.composerField, "field-sizing-content max-h-44 wrap-anywhere")}
          aria-label={placeholder}
          placeholder={placeholder}
          value={draft.text}
          readOnly={speech.freezesEditor}
          onChange={(event) => setText(chatKey, event.target.value)}
          onPaste={(event) => {
            const files = [...event.clipboardData.files];
            if (files.length === 0) return;
            event.preventDefault();
            addFiles(files);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey) return;
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            if (!event.repeat) submit();
          }}
        />
        {/* The accent mic below replaces the controls' own button. */}
        <TextFieldSpeechControls speech={{ ...speech, available: false }} />
        {action === "stop" ? (
          <button
            type="button"
            aria-label={gt`Stop`}
            className={roundButton}
            onPointerDown={keepFocus}
            onClick={() => void stop()}
          >
            <SquareIcon className="size-3.5 fill-current" />
          </button>
        ) : action === "mic" ? (
          <button
            type="button"
            aria-label={gt`Start voice input`}
            className={roundButton}
            onPointerDown={keepFocus}
            onClick={() => void speech.start()}
          >
            <MicIcon className="size-4" />
          </button>
        ) : action === "send" || action === "sending" ? (
          <button
            type="button"
            aria-label={gt`Send`}
            aria-busy={action === "sending"}
            disabled={action === "sending" || !hasContent}
            className={roundButton}
            onPointerDown={keepFocus}
            onClick={submit}
          >
            {action === "sending" ? (
              <Spinner aria-hidden size="md" />
            ) : (
              <ArrowUpIcon className="size-4" />
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}
