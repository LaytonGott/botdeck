import {
  BotTemplateShareError,
  type BotTemplateAudience,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { toastManager } from "~/components/ui/toast";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import type { BotFolder } from "../details/knowledge/botSkills";
import { readOwnerName } from "../newBot/ownerName";
import type { Template } from "./template";
import { useShareTemplate } from "./templateShareRpc";
import {
  announcedTemplate,
  deleteTemplate,
  publishTemplate,
  subscribeTemplates,
  TemplateSaveError,
  updateTemplate,
} from "./templateSharing";

const isShareError = Schema.is(BotTemplateShareError);
const isSaveError = Schema.is(TemplateSaveError);

/** The template as last saved by any view of it, so the chat card follows the Share menu. */
export function useSharedTemplate(folder: BotFolder, initial: Template): Template {
  const latest = useSyncExternalStore(subscribeTemplates, () =>
    announcedTemplate(folder, initial.id),
  );
  return latest ?? initial;
}

type Action = "publish" | "update" | "delete";
type Step = {
  action: Action;
  template: Template;
  folder: BotFolder;
  problem?: "gh-missing" | "signed-out" | undefined;
};

export interface TemplatePublisher {
  run(action: Action | "copy", template: Template, folder: BotFolder): void;
  /** The publish, delete and GitHub sign-in dialogs; render it once next to the buttons. */
  dialog: ReactNode;
}

export function useTemplatePublisher(
  environmentId: EnvironmentId,
  onChange?: (template: Template) => void,
): TemplatePublisher {
  const gt = useGT();
  const share = useShareTemplate(environmentId);
  const [step, setStep] = useState<Step | null>(null);
  const [audience, setAudience] = useState<BotTemplateAudience>("link");
  const [busy, setBusy] = useState(false);
  const { copyToClipboard } = useCopyToClipboard<void>({
    onCopy: () => toastManager.add({ type: "success", title: gt`Link copied` }),
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy the link` }),
  });

  async function execute(next: Step) {
    setBusy(true);
    const owners = [readOwnerName()];
    const settled = await (
      next.action === "publish"
        ? publishTemplate(next.folder, owners, audience, share)
        : next.action === "update"
          ? updateTemplate(next.folder, owners, share)
          : deleteTemplate(next.folder, share)
    ).then(
      (template) => ({ ok: true as const, template }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    setBusy(false);
    if (settled.ok) {
      const result = settled.template;
      onChange?.(result);
      setStep(null);
      toastManager.add(
        next.action === "publish"
          ? {
              type: "success",
              title: gt`Template published`,
              description: gt`Use Copy link to share it.`,
            }
          : next.action === "update"
            ? {
                type: "success",
                title: gt`Template updated to version ${{ version: result.version }}`,
                description: gt`Bots people already added keep their own copy.`,
              }
            : { type: "success", title: gt`Template deleted. The link no longer works.` },
      );
      return;
    }
    const { error } = settled;
    if (isShareError(error) && error.reason !== "failed") {
      setStep({ ...next, problem: error.reason });
      return;
    }
    setStep(next.action === "update" ? null : { ...next, problem: undefined });
    toastManager.add({
      type: "error",
      title:
        next.action === "publish"
          ? gt`Could not publish the template`
          : next.action === "update"
            ? gt`Could not update the template`
            : gt`Could not delete the template`,
      description: isSaveError(error)
        ? error.withdrawn
          ? gt`It could not be saved in the bot’s folder from this device, so the new link was taken down again.`
          : gt`It went live but could not be saved or taken down. Delete it on GitHub: ${{ url: error.gistUrl }}`
        : error instanceof Error
          ? error.message
          : undefined,
    });
  }

  function run(action: Action | "copy", template: Template, folder: BotFolder) {
    if (busy) return;
    if (action === "copy") {
      if (template.published) copyToClipboard(template.published.url, undefined);
      return;
    }
    const next = { action, template, folder };
    if (action === "update") void execute(next);
    else setStep(next);
  }

  const close = () => {
    if (!busy) setStep(null);
  };
  let dialog: ReactNode = null;
  if (step?.problem) {
    dialog = (
      <SignInStep
        reason={step.problem}
        busy={busy}
        onClose={close}
        onRetry={() => void execute({ ...step, problem: undefined })}
      />
    );
  } else if (step?.action === "publish") {
    dialog = (
      <ShareDialog onClose={close}>
        <DialogHeader>
          <DialogTitle>
            <T>Publish template</T>
          </DialogTitle>
          <DialogDescription>
            <T>Nothing is live until you publish.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="rounded-2xl bg-card py-1 text-sm ring-1 ring-border">
            <RadioGroup
              aria-label={gt`Who can open it`}
              value={audience}
              onValueChange={(value) => setAudience(value === "gallery" ? "gallery" : "link")}
            >
              <AudienceOption value="link" title={gt`Anyone with the link`}>
                <T>Not listed in the gallery. Saved as a secret gist on your GitHub account.</T>
              </AudienceOption>
              <AudienceOption value="gallery" title={gt`Public gallery`}>
                <T>
                  Listed in Bot templates for everyone, so anyone can see what’s in it. Opens a pull
                  request from your GitHub account.
                </T>
              </AudienceOption>
            </RadioGroup>
          </div>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button size="sm-pill" variant="secondary" onClick={close} disabled={busy}>
            <T>Cancel</T>
          </Button>
          <Button size="sm-pill" disabled={busy} onClick={() => void execute(step)}>
            {busy ? <T>Publishing…</T> : <T>Publish</T>}
          </Button>
        </DialogFooter>
      </ShareDialog>
    );
  } else if (step?.action === "delete") {
    dialog = (
      <ShareDialog onClose={close}>
        <DialogHeader>
          <DialogTitle>
            <T>Delete template?</T>
          </DialogTitle>
          <DialogDescription>
            {step.template.published?.audience === "gallery" ? (
              <T>
                The link stops working and the gallery request is withdrawn. Bots people already
                added keep their own copy.
              </T>
            ) : (
              <T>The link stops working. Bots people already added keep their own copy.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter variant="bare">
          <Button size="sm-pill" variant="secondary" onClick={close} disabled={busy}>
            <T>Cancel</T>
          </Button>
          <Button
            size="sm-pill"
            variant="destructive"
            disabled={busy}
            onClick={() => void execute(step)}
          >
            {busy ? <T>Deleting…</T> : <T>Delete template</T>}
          </Button>
        </DialogFooter>
      </ShareDialog>
    );
  }
  return { run, dialog };
}

function ShareDialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-md">{children}</DialogPopup>
    </Dialog>
  );
}

function AudienceOption({
  value,
  title,
  children,
}: {
  value: BotTemplateAudience;
  title: string;
  children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 px-4 py-2">
      <Radio value={value} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-muted-foreground">{children}</span>
      </span>
    </label>
  );
}

const SIGN_IN_COMMAND = "gh auth login";

/** gh keeps the GitHub sign-in to itself; the app never asks for or sees a token. */
function SignInStep({
  reason,
  busy,
  onClose,
  onRetry,
}: {
  reason: "gh-missing" | "signed-out";
  busy: boolean;
  onClose: () => void;
  onRetry: () => void;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard<void>({
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy the command` }),
  });
  return (
    <ShareDialog onClose={onClose}>
      <DialogHeader>
        <DialogTitle>
          {reason === "gh-missing" ? <T>Install the GitHub CLI</T> : <T>Sign in to GitHub</T>}
        </DialogTitle>
        <DialogDescription>
          {reason === "gh-missing" ? (
            <T>
              Templates are shared from your own GitHub account with the GitHub CLI (gh). Install it
              on the computer running this bot, then sign in.
            </T>
          ) : (
            <T>
              The GitHub CLI on the computer running this bot isn’t signed in. Run this in a
              terminal there and follow the steps, then try again.
            </T>
          )}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        {reason === "gh-missing" && (
          <Button
            size="sm-pill"
            variant="secondary"
            render={<a href="https://cli.github.com" target="_blank" rel="noreferrer" />}
          >
            <T>Get the GitHub CLI</T>
          </Button>
        )}
        <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3 ring-1 ring-border">
          <code className="min-w-0 flex-1 font-mono text-sm">{SIGN_IN_COMMAND}</code>
          <Button
            size="sm-pill"
            variant="secondary"
            onClick={() => copyToClipboard(SIGN_IN_COMMAND, undefined)}
          >
            {isCopied ? <T>Copied</T> : <T>Copy</T>}
          </Button>
        </div>
        <p className="px-1 text-muted-foreground text-xs">
          <T>BotDeck never asks for your GitHub password or token.</T>
        </p>
      </DialogPanel>
      <DialogFooter variant="bare">
        <Button size="sm-pill" variant="secondary" onClick={onClose} disabled={busy}>
          <T>Cancel</T>
        </Button>
        <Button size="sm-pill" disabled={busy} onClick={onRetry}>
          {busy ? <T>Checking…</T> : <T>Try again</T>}
        </Button>
      </DialogFooter>
    </ShareDialog>
  );
}
