import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, CircleIcon, XIcon } from "lucide-react";
import { useState } from "react";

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
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";

import type { BotAvatarSpec } from "../botManifest";
import { useBots } from "../useBots";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { useOpenBot } from "../screen/useSelectedBot";
import { BotForm } from "./BotForm";
import { EnvironmentDefaultModel } from "./EnvironmentDefaultModel";
import { EMPTY_BOT_FORM_VALUES, jobFromPreset, type BotFormValues } from "./botFormValues";
import type { CreateBotResult, CreateBotStep } from "./createBot";
import { useOwnerName } from "./ownerName";
import { useCreateBot } from "./useCreateBot";

type FailedResult = Extract<CreateBotResult, { ok: false }>;
type Translate = ReturnType<typeof useGT>;

const STEPS: ReadonlyArray<CreateBotStep> = [
  "check-folder",
  "create-project",
  "write-files",
  "start-chat",
];

function stepLabel(gt: Translate, step: CreateBotStep): string {
  switch (step) {
    case "check-folder":
      return gt`Check the name is free`;
    case "create-project":
      return gt`Add the project`;
    case "write-files":
      return gt`Write the bot's files`;
    case "start-chat":
      return gt`Start the Bot Chat`;
  }
}

// The raw error names folders and files, so the dialog says what failed in plain words.
function failureMessage(gt: Translate, step: CreateBotStep): string {
  switch (step) {
    case "check-folder":
      return gt`Could not check whether the name is free. Try again.`;
    case "create-project":
      return gt`Could not set up the bot. Try again.`;
    case "write-files":
      return gt`Could not save the bot's setup. Try again.`;
    case "start-chat":
      return gt`Could not start the Bot Chat. Try again.`;
  }
}

function OwnerPrompt({ onChoose }: { onChoose: (name: string) => void }) {
  const gt = useGT();
  const [name, setName] = useState("");
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next) onChoose("");
      }}
    >
      <DialogPopup className="max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            <T>What should your bots call you?</T>
          </DialogTitle>
          <DialogDescription>
            <T>You can change this later in Settings.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Input
            aria-label={gt`Your name`}
            placeholder={gt`Your name`}
            autoComplete="given-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && name.trim())
                onChoose(name.trim());
            }}
          />
        </DialogPanel>
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={() => onChoose("")}>
            <T>Skip</T>
          </Button>
          <Button size="sm" disabled={!name.trim()} onClick={() => onChoose(name.trim())}>
            <T>Continue</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function NewBotDialog(): React.ReactElement | null {
  const gt = useGT();
  const { open, preset, draft } = useBotsScreenStore((state) => state.newBot);
  const closeNewBot = useBotsScreenStore((state) => state.closeNewBot);
  const keepNewBotDraft = useBotsScreenStore((state) => state.keepNewBotDraft);
  const { bots, isPending, hasFailedReads } = useBots();
  const [owner, setOwner] = useOwnerName();
  const connected = useEnvironments().environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { status, create, resume } = useCreateBot();
  const openBot = useOpenBot();
  const [failure, setFailure] = useState<FailedResult | null>(null);
  // Each opening gets a fresh form, so a cancelled draft never comes back.
  const [openings, setOpenings] = useState(open ? 1 : 0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenings(openings + 1);
    setFailure(null);
  }

  const busy = status === "creating";
  const environmentId =
    connected.length === 1 ? (connected[0]?.environmentId ?? null) : primaryEnvironmentId;
  const initialValues: BotFormValues = draft?.values ?? {
    ...EMPTY_BOT_FORM_VALUES,
    ...(preset ? { name: preset.name, description: jobFromPreset(preset) } : {}),
    environmentId,
  };
  const existingHandles = (environment: EnvironmentId | null) =>
    bots.filter((bot) => bot.ref.environmentId === environment).map((bot) => bot.manifest.handle);

  const settle = (result: CreateBotResult) => {
    if (result.ok) {
      closeNewBot();
      openBot(result.ref);
      return;
    }
    setFailure(result);
  };
  const submit = async (values: BotFormValues, face: BotAvatarSpec | null) => {
    setFailure(null);
    settle(await create(values, face));
  };
  const retry = async () => {
    settle(await resume());
  };
  const cancel = () => {
    if (!busy) closeNewBot();
  };

  const folderExists = failure?.reason === "folder-exists";
  const formError =
    failure && folderExists ? gt`That name is already in use. Pick another name.` : null;
  const stepFailure = failure && !folderExists ? failure : null;
  const failedIndex = stepFailure ? STEPS.indexOf(stepFailure.step) : -1;

  if (
    owner === null &&
    bots.length === 0 &&
    (open || (!isPending && !hasFailedReads && connected.length > 0))
  ) {
    return <OwnerPrompt onChoose={setOwner} />;
  }

  // One dialog for the form and the failed steps, so a failure swaps the content under a
  // single backdrop instead of crossfading two dialogs.
  return (
    <Dialog
      open={open}
      // A stray click outside would discard the draft; Escape and Cancel still close it.
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next) cancel();
      }}
    >
      <DialogPopup className="max-w-lg" showCloseButton={!busy}>
        {stepFailure === null ? (
          <>
            <DialogHeader>
              <DialogTitle>
                <T>New Bot</T>
              </DialogTitle>
              <DialogDescription>
                <T>Give it a name and a job. You can change anything later.</T>
              </DialogDescription>
            </DialogHeader>
            <BotForm
              key={openings}
              initialValues={initialValues}
              initialFace={draft?.face}
              existingHandles={existingHandles}
              defaultModelSource={EnvironmentDefaultModel}
              busy={busy}
              error={formError}
              onSubmit={(values, face = null) => void submit(values, face)}
              onCancel={cancel}
              onConnect={(values, face) => keepNewBotDraft({ values, face })}
            />
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                <T>New Bot</T>
              </DialogTitle>
              <DialogDescription>
                <T>The bot is not finished yet.</T>
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <div className="space-y-4">
                <ol className={cn(BOTS_THEME.card, "divide-y divide-border/60")}>
                  {STEPS.map((step, index) => {
                    const state =
                      index < failedIndex ? "done" : index === failedIndex ? "failed" : "pending";
                    return (
                      <li
                        key={step}
                        className="flex min-w-0 items-center gap-3 px-4 py-2.5 text-sm"
                        data-state={state}
                      >
                        {state === "done" ? (
                          <CheckIcon
                            aria-hidden
                            className="size-4 shrink-0 text-success-foreground"
                          />
                        ) : state === "failed" ? (
                          <XIcon
                            aria-hidden
                            className="size-4 shrink-0 text-destructive-foreground"
                          />
                        ) : (
                          <CircleIcon
                            aria-hidden
                            className="size-4 shrink-0 text-muted-foreground/50"
                          />
                        )}
                        <span
                          className={cn(
                            "min-w-0 truncate",
                            state === "pending" ? "text-muted-foreground" : "text-foreground",
                          )}
                        >
                          {stepLabel(gt, step)}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                {stepFailure ? (
                  <div role="alert" className="space-y-1 text-sm wrap-break-word">
                    <p className="text-destructive-foreground">
                      {failureMessage(gt, stepFailure.step)}
                    </p>
                    {stepFailure.ref ? (
                      <p className="text-muted-foreground">
                        <T>The project was added; you can finish from the roster.</T>
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </DialogPanel>
            <DialogFooter>
              <Button variant="outline" size="sm" disabled={busy} onClick={cancel}>
                <T>Cancel</T>
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void retry()}>
                {busy ? <Spinner /> : null}
                <T>Retry</T>
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogPopup>
    </Dialog>
  );
}
