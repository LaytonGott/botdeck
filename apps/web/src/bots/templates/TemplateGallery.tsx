import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { BotAvatarFace } from "../avatar/BotAvatarFace";
import { avatarFromHandle } from "../avatar/botAvatar.logic";
import { useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { OfficialBadge, ThirdPartyNotice } from "./TemplateReviewDialog";
import { isOfficialAuthor, loadGallery, type GalleryEntry } from "./templateSource";

type GalleryState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly entries: readonly GalleryEntry[] };

function useGallery(open: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ attempt: number; state: GalleryState } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads the public gallery list from GitHub while the gallery is open.
  useEffect(() => {
    if (!open) return;
    let active = true;
    void loadGallery((url, init) => fetch(url, init)).then(
      (entries) => {
        if (active) setLoaded({ attempt, state: { status: "ready", entries } });
      },
      () => {
        if (active) setLoaded({ attempt, state: { status: "failed" } });
      },
    );
    return () => {
      active = false;
    };
  }, [open, attempt]);
  const state: GalleryState = loaded?.attempt === attempt ? loaded.state : { status: "loading" };
  return { state, retry: () => setAttempt(attempt + 1) };
}

function TemplateGalleryGrid({
  entries,
  onOpen,
}: {
  entries: readonly GalleryEntry[];
  onOpen: (gistId: string) => void;
}): React.ReactElement {
  return (
    <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {entries.map((entry) => (
        <li key={entry.gistId} className="min-w-0">
          <button
            type="button"
            data-testid="template-gallery-card"
            className={cn(
              BOTS_THEME.liftedCard,
              "flex h-full w-full flex-col items-start gap-1 p-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none",
            )}
            onClick={() => onOpen(entry.gistId)}
          >
            <BotAvatarFace {...avatarFromHandle(entry.gistId)} size={36} seed={entry.gistId} />
            <span className="mt-1 w-full truncate font-semibold">{entry.name}</span>
            <span className="line-clamp-2 text-muted-foreground">{entry.description}</span>
            <span className="mt-auto flex w-full min-w-0 items-center gap-1.5 pt-1 text-xs text-muted-foreground">
              <span className="truncate">@{entry.author}</span>
              {isOfficialAuthor(entry.author) ? <OfficialBadge /> : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Bot templates people shared publicly; a card opens the same review as a template link. */
export function TemplateGallery(): React.ReactElement {
  const gt = useGT();
  const open = useBotsScreenStore((state) => state.templateGalleryOpen);
  const close = useBotsScreenStore((state) => state.closeTemplateGallery);
  const review = useBotsScreenStore((state) => state.reviewTemplate);
  const { state, retry } = useGallery(open);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>Bot templates</T>
          </DialogTitle>
          <DialogDescription>
            <T>Add a ready-made bot. You get your own copy to change as you like.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {state.status === "loading" ? (
            <div
              role="status"
              className="flex items-center gap-2 py-8 text-sm text-muted-foreground"
            >
              <Spinner />
              <T>Loading templates…</T>
            </div>
          ) : state.status === "failed" ? (
            <div role="alert" className="flex flex-col items-start gap-3 py-6 text-sm">
              <p className="text-muted-foreground">
                <T>Could not load templates. Check your connection and try again.</T>
              </p>
              <Button size="xs" variant="outline" onClick={retry}>
                <T>Try again</T>
              </Button>
            </div>
          ) : state.entries.length === 0 ? (
            <p role="status" className="py-6 text-sm text-muted-foreground">
              {gt`No templates yet. Publish one from a bot's Share menu to list it here.`}
            </p>
          ) : (
            <div className="space-y-3">
              <TemplateGalleryGrid
                entries={state.entries}
                onOpen={(gistId) => review({ gistId, from: "gallery" })}
              />
              <ThirdPartyNotice className="px-1" />
            </div>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
