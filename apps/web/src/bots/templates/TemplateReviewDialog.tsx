import type { EnvironmentId } from "@t3tools/contracts";
import { part, plural, T, useGT } from "gt-react";
import { BadgeCheckIcon, ChevronRightIcon, ServerIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";

import { BotAvatarFace } from "../avatar/BotAvatarFace";
import { ConnectAppsHint } from "../details/connections/ConnectAppsHint";
import { SkillWarnings } from "../details/skills/SkillReviewIssues";
import { ConnectProviderHint } from "../empty/ConnectProviderHint";
import { useDefaultBotModel } from "../empty/useDefaultBotModel";
import { useBotsFolder } from "../newBot/botsFolder";
import type { CreateBotDeps } from "../newBot/createBot";
import { useCreateBotDeps } from "../newBot/useCreateBotDeps";
import { useBotsScreenStore, type TemplateReview } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { useOpenBot } from "../screen/useSelectedBot";
import { useBots } from "../useBots";
import { addTemplateBot, type AddTemplateBotResult } from "./addTemplateBot";
import { sharedTemplateFolder, type SharedTemplate } from "./template";
import { TemplateDetails } from "./TemplateCard";
import { isOfficialAuthor, loadTemplate, type LoadedTemplate } from "./templateSource";

type Loading = LoadedTemplate | { readonly status: "loading" };

function useLoadedTemplate(gistId: string) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; value: LoadedTemplate } | null>(null);
  const key = `${gistId}\n${attempt}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Downloads the template from GitHub each time it is opened or retried.
  useEffect(() => {
    let active = true;
    void loadTemplate(gistId, (url, init) => fetch(url, init)).then((value) => {
      if (active) setLoaded({ key, value });
    });
    return () => {
      active = false;
    };
  }, [gistId, key]);
  const state: Loading = loaded?.key === key ? loaded.value : { status: "loading" };
  return { state, retry: () => setAttempt(attempt + 1) };
}

export function OfficialBadge(): React.ReactElement {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary">
      <BadgeCheckIcon aria-hidden className="size-3.5" />
      <T>Official</T>
    </span>
  );
}

function TemplateAuthor({ author }: { author: string }): React.ReactElement | null {
  const gt = useGT();
  if (!author) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span className="truncate">{gt`by @${{ author }}`}</span>
      {isOfficialAuthor(author) ? <OfficialBadge /> : null}
    </span>
  );
}

/** The third-party notice shown wherever someone else's template can be added. */
export function ThirdPartyNotice({ className }: { className?: string }): React.ReactElement {
  return (
    <p className={cn("text-xs leading-5 text-muted-foreground", className)}>
      <T>
        Made by another BotDeck user, not by BotDeck. Once added, it can act for you on your
        computer.
      </T>
    </p>
  );
}

function Review({ shared }: { shared: SharedTemplate }) {
  const gt = useGT();
  const [viewing, setViewing] = useState(false);
  const { template } = shared;
  const { skills, routines, memories, apps } = template.includes;
  const parts = [gt`Instructions`];
  if (skills.length > 0)
    parts.push(
      gt`${plural(
        { count: skills.length },
        {
          one: part`${{ count: skills.length }} skill`,
          other: part`${{ count: skills.length }} skills`,
        },
      )}`,
    );
  if (routines.length > 0)
    parts.push(
      gt`${plural(
        { count: routines.length },
        {
          one: part`${{ count: routines.length }} routine`,
          other: part`${{ count: routines.length }} routines`,
        },
      )}`,
    );
  if (memories > 0)
    parts.push(
      gt`${plural(
        { count: memories },
        {
          one: part`${{ count: memories }} memory`,
          other: part`${{ count: memories }} memories`,
        },
      )}`,
    );
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <TemplateAuthor author={template.author} />
        {template.description ? (
          <p className="text-sm leading-6 wrap-anywhere text-foreground/80">
            {template.description}
          </p>
        ) : null}
      </div>
      <SkillWarnings warnings={shared.warnings} anyLink />
      <div className={cn(BOTS_THEME.card, "divide-y divide-border/60 overflow-hidden text-sm")}>
        <button
          type="button"
          className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
          onClick={() => setViewing(true)}
        >
          <span className="min-w-0 flex-1 wrap-anywhere">{parts.join(", ")}</span>
          <span className="flex shrink-0 items-center text-muted-foreground">
            <T>View</T>
            <ChevronRightIcon aria-hidden className="size-4" />
          </span>
        </button>
        {apps.map((app) => (
          <div key={app} className="flex items-center gap-3 px-4 py-2.5" data-testid="template-app">
            <span className="min-w-0 flex-1 truncate">{app}</span>
            <Popover>
              <PopoverTrigger render={<Button size="xs" variant="secondary" />}>
                <T>Connect</T>
              </PopoverTrigger>
              <PopoverPopup side="top" align="end" width="sm">
                <ConnectAppsHint />
              </PopoverPopup>
            </Popover>
          </div>
        ))}
      </div>
      {viewing ? (
        <TemplateDetails
          template={template}
          folder={sharedTemplateFolder(shared)}
          onClose={() => setViewing(false)}
        />
      ) : null}
    </div>
  );
}

function OpenReview({ review }: { review: TemplateReview }) {
  const gt = useGT();
  const close = useBotsScreenStore((state) => state.closeTemplateReview);
  const keepEnvironment = useBotsScreenStore((state) => state.keepTemplateReviewEnvironment);
  const finish = useBotsScreenStore((state) => state.finishTemplateReview);
  const { state, retry } = useLoadedTemplate(review.gistId);
  const { bots } = useBots();
  const connected = useEnvironments().environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [pickedId, setPickedId] = useState<EnvironmentId | null>(review.environmentId ?? null);
  /** The last failed try; Add bot goes on with the same bot. */
  const [unfinished, setUnfinished] = useState<AddTemplateBotResult | null>(null);
  const environmentId =
    (pickedId === null && connected.length === 1
      ? connected[0]
      : connected.find((entry) => entry.environmentId === (pickedId ?? primaryEnvironmentId))
    )?.environmentId ?? null;
  // The first one shown stays, so the bot never moves on its own when an environment disconnects.
  if (pickedId === null && environmentId !== null) setPickedId(environmentId);
  const modelSelection = useDefaultBotModel(environmentId);
  const [botsFolder] = useBotsFolder();
  const makeDeps = useCreateBotDeps();
  /** Kept across retries: it knows which folder and files this bot already has. */
  const deps = useRef<CreateBotDeps | null>(null);
  const openBot = useOpenBot();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const shared = state.status === "ready" ? state.shared : null;
  const add = async () => {
    if (!shared || !environmentId || !modelSelection || busy) return;
    setBusy(true);
    setFailed(false);
    const taken = bots
      .filter((bot) => bot.ref.environmentId === environmentId)
      .map((bot) => bot.manifest.handle);
    deps.current ??= makeDeps();
    const result = await addTemplateBot(
      deps.current,
      shared,
      { environmentId, modelSelection },
      botsFolder,
      taken,
      unfinished,
    ).catch(() => null);
    setBusy(false);
    // Another link may have replaced this review meanwhile; then that one stays in front.
    if (result?.ok) {
      if (finish(review)) openBot(result.ref);
      return;
    }
    if (result?.ref && result.step === "start-chat") {
      // The bot exists; only its first chat did not start.
      if (finish(review)) openBot(result.ref);
      toastManager.add({
        type: "error",
        title: gt`The bot was added, but its first chat did not start`,
        description: gt`Say hi to it to get started.`,
      });
      return;
    }
    if (result) setUnfinished(result);
    setFailed(true);
    if (useBotsScreenStore.getState().templateReview !== review)
      toastManager.add({
        type: "error",
        title: gt`Could not add ${{ name: shared.template.name }}`,
        description: gt`Open its link to try again.`,
      });
  };

  return (
    <Dialog
      open
      disablePointerDismissal={busy}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            {shared ? (
              <BotAvatarFace {...shared.template.avatar} size={48} className="shrink-0" />
            ) : null}
            <div className="min-w-0 space-y-1">
              <DialogTitle className="wrap-anywhere">
                {shared ? gt`Add ${{ name: shared.template.name }}?` : gt`Bot template`}
              </DialogTitle>
              {shared ? (
                <DialogDescription>
                  <T>You get your own copy. Your chats and logins stay yours.</T>
                </DialogDescription>
              ) : null}
            </div>
          </div>
        </DialogHeader>
        <DialogPanel>
          {state.status === "loading" ? (
            <div
              role="status"
              className="flex items-center gap-2 py-6 text-sm text-muted-foreground"
            >
              <Spinner />
              <T>Loading the template…</T>
            </div>
          ) : state.status === "missing" ? (
            <p role="alert" className="py-4 text-sm text-muted-foreground">
              <T>This template is no longer available.</T>
            </p>
          ) : state.status === "failed" ? (
            <div role="alert" className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted-foreground">
                <T>Could not load the template. Check your connection.</T>
              </span>
              <Button size="xs" variant="outline" onClick={retry}>
                <T>Try again</T>
              </Button>
            </div>
          ) : shared ? (
            <Review shared={shared} />
          ) : null}
          {failed ? (
            <p role="alert" className="mt-3 text-sm text-destructive-foreground">
              <T>Could not add the bot. Try again.</T>
            </p>
          ) : null}
          {shared && !environmentId ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {connected.length > 0 ? (
                <T>Pick an environment for the bot.</T>
              ) : (
                <T>No environment is connected. Connect one, then add the bot.</T>
              )}
            </p>
          ) : shared && environmentId && !modelSelection ? (
            <ConnectProviderHint
              environmentId={environmentId}
              className="mt-3"
              onConnect={() => keepEnvironment(environmentId)}
            />
          ) : null}
        </DialogPanel>
        <DialogFooter>
          {/* In the fixed footer, so it is on screen whenever Add bot is. */}
          {shared ? <ThirdPartyNotice className="w-full max-sm:order-last" /> : null}
          {shared && (connected.length > 1 || (connected.length > 0 && environmentId === null)) ? (
            <Select
              value={environmentId ?? ""}
              // A half-made bot is finished where its folder is, unless that one is gone.
              disabled={busy || (Boolean(unfinished?.ref) && environmentId !== null)}
              onValueChange={(id) => {
                const next = connected.find((entry) => entry.environmentId === id);
                if (!next) return;
                setPickedId(next.environmentId);
                setUnfinished(null);
                deps.current = null;
              }}
            >
              <SelectTrigger
                size="sm"
                variant="ghost"
                aria-label={gt`Environment`}
                className="w-auto max-w-full min-w-0 sm:me-auto sm:max-w-48"
              >
                <ServerIcon aria-hidden className="size-4 shrink-0 opacity-70" />
                <SelectValue>
                  {connected.find((entry) => entry.environmentId === environmentId)?.label ??
                    gt`Pick an environment`}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {connected.map((entry) => (
                  <SelectItem key={entry.environmentId} value={entry.environmentId}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          <Button variant="outline" size="sm" disabled={busy} onClick={() => close()}>
            <T>Cancel</T>
          </Button>
          {shared ? (
            <Button
              size="sm"
              disabled={busy || !environmentId || !modelSelection}
              onClick={() => void add()}
            >
              {busy ? <Spinner /> : null}
              <T>Add bot</T>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/** Review a template before adding it: opened from a template link or from the gallery. */
export function TemplateReviewDialog(): React.ReactElement | null {
  const review = useBotsScreenStore((state) => state.templateReview);
  if (!review) return null;
  return <OpenReview key={review.gistId} review={review} />;
}
