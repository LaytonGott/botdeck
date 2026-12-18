import { Button } from "~/components/ui/button";
import { PostScope } from "./postScope";
import { MessageCopyButton } from "~/components/chat/MessageCopyButton";
import { cn } from "~/lib/utils";
import { xDraftRevisionPath, normalizeDraftText } from "./xDraftFence";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CheckIcon, PencilIcon, RefreshCwIcon, StarIcon } from "lucide-react";
import { useContext, useEffect } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";

import { BOTS_THEME } from "../../screen/botsTheme";
import { useBotFile, xDraftFileQuery } from "./XDraftCard";
import { type XDraftCardMessage, type XDraftUpdate, xDraftRunMetaPath } from "./xDraftFence";

/** A message the draft card sent for the user, shown as a small chip instead of a full bubble. */
export function XDraftMessageChip({ message }: { message: XDraftCardMessage }) {
  const gt = useGT();
  const rev = message.kind === "final" ? message.rev : null;
  return (
    <span data-x-draft-chip={message.kind} className={BOTS_THEME.xDraftChip}>
      {message.kind === "final" ? (
        <>
          <CheckIcon aria-hidden />
          {rev === null ? gt`Save final` : gt`Save final · revision ${{ rev }}`}
        </>
      ) : message.kind === "exemplar" ? (
        <>
          <StarIcon aria-hidden />
          {gt`Save as exemplar`}
        </>
      ) : (
        <>
          <PencilIcon aria-hidden />
          <span className="min-w-0 truncate">{gt`Change: ${{ note: message.note }}`}</span>
        </>
      )}
    </span>
  );
}

/**
 * The bot's one line after an in-place revision. The card above shows the new text, so this is a
 * chip, and it re-reads the run as it appears so the card moves to the new revision.
 */
export function XDraftUpdateChip({
  update,
  environmentId,
  cwd,
}: {
  update: XDraftUpdate;
  environmentId: EnvironmentId;
  cwd: string;
}) {
  const gt = useGT();
  const [account = "", runId = ""] = update.run.split("/");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-reads the run's files on disk when the bot reports a new revision, so the card above shows it
  useEffect(() => {
    appAtomRegistry.refresh(
      xDraftFileQuery(environmentId, cwd, xDraftRunMetaPath({ account, runId })),
    );
  }, [environmentId, cwd, account, runId]);
  const { rev } = update;
  return (
    <span data-x-draft-chip="update" className={BOTS_THEME.xDraftChip}>
      <RefreshCwIcon aria-hidden />
      {gt`Draft updated to revision ${{ rev }}`}
    </span>
  );
}

/** Plain post text keeps literal line breaks, markers and links intact when copied. */
export function PostMessage({
  text,
  children,
  revision,
  saved = false,
}: {
  revision?: { run: string; rev: number };
  saved?: boolean;
  text: string | null;
  children?: import("react").ReactNode;
}) {
  const gt = useGT();
  const scope = useContext(PostScope);
  const body = text === null ? null : normalizeDraftText(text);
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1">
      <div
        data-post-message=""
        data-bubble-block="text"
        className={cn(
          BOTS_THEME.bubble,
          BOTS_THEME.bubbleBot,
          "min-w-0 whitespace-pre-wrap wrap-anywhere",
        )}
      >
        {body ?? gt`Loading draft…`}
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {body && <MessageCopyButton text={body} label={gt`Copy`} variant="ghost" size="icon-xs" />}
        {body && scope?.finish && scope.run === revision?.run && revision && (
          <Button
            size="xs"
            variant="ghost"
            disabled={scope.finishBusy === true}
            onClick={() => scope.finish?.(revision.rev, saved)}
          >
            {scope.finished?.rev === revision.rev &&
            scope.finished.saved === saved &&
            scope.finished.text.trim() === body.trim()
              ? gt`Finished · Review again`
              : gt`Finish Post`}
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}

// Saved short replies point at an immutable revision. Do not show today's draft in yesterday's reply.
export function PostRevision({
  update,
  environmentId,
  cwd,
}: {
  update: XDraftUpdate;
  environmentId: EnvironmentId;
  cwd: string;
}) {
  const [account = "", runId = ""] = update.run.split("/");
  const file = xDraftRevisionPath({ account, runId }, update.rev);
  const body = useBotFile(environmentId, cwd, file);
  return <PostMessage text={body} revision={update} />;
}
