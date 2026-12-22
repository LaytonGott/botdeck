import { T, useGT } from "gt-react";
import { EllipsisIcon, FileTextIcon, LinkIcon, StickyNoteIcon, TrashIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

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
import { Label } from "~/components/ui/label";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { PAGE_LABEL_ACTION, PageEmpty, PageSection } from "../BotPageParts";
import {
  type BotReference,
  parseReferences,
  withReferenceAdded,
  withReferenceRemoved,
} from "./agentsLists";
import { oneLine } from "./botSkills";
import {
  addReferenceFile,
  type AgentsChangeResult,
  MAX_REFERENCE_BYTES,
  referenceFileText,
} from "./knowledgeActions";
import { KnowledgeSkeletons } from "./knowledgeParts";
import { agentsErrorText } from "./RulesCard";
import { type BotFolders, saveAgentsChange, useAgentsText } from "./useBotKnowledge";
import { refreshAgentsFile } from "./useBotFolder";

/** A web link the bot can open: http or https only. */
function linkFrom(typed: string): URL | null {
  const text = typed.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Files and links the bot should know, listed under "References" in its instructions. */
export function ReferencesCard({
  bot,
  folders,
}: {
  bot: Bot;
  folders: BotFolders;
}): React.ReactElement {
  const gt = useGT();
  const agents = useAgentsText(bot);
  const references = agents.text === null ? null : parseReferences(agents.text);
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A file whose copy stopped before anything was written, offered again with Try again. */
  const [retryFile, setRetryFile] = useState<File | null>(null);

  const finish = (result: AgentsChangeResult) => {
    setBusy(false);
    setRetryFile(null);
    setError(agentsErrorText(gt, result));
    return result;
  };
  const remove = async (reference: BotReference, index: number) => {
    setBusy(true);
    finish(
      await saveAgentsChange(bot, folders.folder, (text) =>
        withReferenceRemoved(text, index, reference),
      ),
    );
  };
  const addFile = async (file: File) => {
    setRetryFile(null);
    if (file.size > MAX_REFERENCE_BYTES) {
      setError(gt`That file is over 1 MB. Add a link to it instead.`);
      return;
    }
    const read = await referenceFileText(file);
    if (read === "binary") {
      setError(gt`Only text files can be added for now.`);
      return;
    }
    if (read === "not-utf8") {
      setError(
        gt`That file is not saved as UTF-8 text, so it was not added. Save it as UTF-8 or add a link to it instead.`,
      );
      return;
    }
    setBusy(true);
    const result = await addReferenceFile(
      folders.folder,
      { name: file.name, text: read.text },
      file.name,
    );
    refreshAgentsFile(bot.project);
    if (result === "names-unchecked") {
      setBusy(false);
      setError(gt`Could not reach the bot's folder, so the file was not added.`);
      setRetryFile(file);
      return;
    }
    finish(result);
  };

  return (
    <>
      <PageSection
        label={<T>References</T>}
        testId="bot-references-card"
        action={
          <Menu>
            <MenuTrigger
              disabled={agents.text === null || busy}
              render={
                <button
                  type="button"
                  aria-label={gt`Add a reference`}
                  className={cn(PAGE_LABEL_ACTION, "flex items-center gap-1")}
                />
              }
            >
              {busy ? <Spinner className="size-3.5" /> : null}
              <T>Add</T>
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => setLinkOpen(true)}>
                <LinkIcon />
                <T>Link</T>
              </MenuItem>
              <MenuItem onClick={() => fileInput.current?.click()}>
                <FileTextIcon />
                <T>File</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        }
      >
        {agents.failed ? (
          <PageEmpty>
            <T>Could not read the references</T>
          </PageEmpty>
        ) : references === null ? (
          <div className="px-4.5">
            <KnowledgeSkeletons />
          </div>
        ) : references.length === 0 ? (
          <PageEmpty>
            <T>No references yet</T>
          </PageEmpty>
        ) : (
          references.map((reference, index) => (
            <ReferenceRow
              // oxlint-disable-next-line react/no-array-index-key -- two references can read the same; the index is what removing them goes by
              key={`${index}:${reference.label}:${reference.target}`}
              reference={reference}
              disabled={busy}
              onRemove={() => void remove(reference, index)}
            />
          ))
        )}
      </PageSection>
      <input
        ref={fileInput}
        type="file"
        hidden
        data-testid="bot-reference-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void addFile(file);
        }}
      />
      {error ? (
        <div className="mx-1 mt-2 flex min-w-0 flex-col items-start gap-2">
          <p role="alert" className="wrap-anywhere text-xs text-destructive-foreground">
            {error}
          </p>
          {retryFile ? (
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void addFile(retryFile)}
            >
              <T>Try again</T>
            </Button>
          ) : null}
        </div>
      ) : null}
      <AddLinkDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        onAdd={async (label, url) => {
          setBusy(true);
          const result = finish(
            await saveAgentsChange(bot, folders.folder, (text) =>
              withReferenceAdded(text, label, url),
            ),
          );
          return result === "ok";
        }}
      />
    </>
  );
}

function ReferenceRow({
  reference,
  disabled,
  onRemove,
}: {
  reference: BotReference;
  disabled: boolean;
  onRemove: () => void;
}) {
  const gt = useGT();
  const Icon =
    reference.kind === "link"
      ? LinkIcon
      : reference.kind === "file"
        ? FileTextIcon
        : StickyNoteIcon;
  const detail =
    reference.kind === "link"
      ? (linkFrom(reference.target ?? "")?.host ?? reference.target)
      : reference.target;
  const [open, setOpen] = useState(false);
  return (
    <div
      data-testid="bot-reference"
      className={cn(BOTS_THEME.pageRow, "group")}
      onContextMenu={(event) => {
        event.preventDefault();
        setOpen(true);
      }}
    >
      <Icon aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{reference.label}</span>
      {detail && detail !== reference.label ? (
        <span className="max-w-[45%] min-w-0 shrink-0 truncate text-muted-foreground">
          {detail}
        </span>
      ) : null}
      <Menu open={open} onOpenChange={setOpen}>
        <span className="flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
          <MenuTrigger
            disabled={disabled}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`More for reference: ${{ name: reference.label }}`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
        </span>
        <MenuPopup align="end">
          <MenuItem variant="destructive" onClick={onRemove}>
            <TrashIcon />
            <T>Remove reference</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

function AddLinkDialog({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (label: string, url: string) => Promise<boolean>;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPopup className="max-w-md">
        {open ? <AddLinkForm onClose={onClose} onAdd={onAdd} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function AddLinkForm({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (label: string, url: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const ids = { url: useId(), label: useId() };
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const link = linkFrom(url);

  const submit = async () => {
    setAttempted(true);
    if (!link || saving) return;
    setSaving(true);
    const added = await onAdd(oneLine(label) || link.host, link.href);
    setSaving(false);
    if (added) onClose();
  };

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Add a link</T>
        </DialogTitle>
        <DialogDescription>
          <T>The bot sees it in its instructions every turn.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
          <div className="space-y-1.5">
            <Label htmlFor={ids.url}>
              <T>Link</T>
            </Label>
            <Input
              id={ids.url}
              autoFocus
              value={url}
              placeholder="https://"
              aria-invalid={attempted && !link}
              onChange={(event) => setUrl(event.target.value)}
            />
            {attempted && !link ? (
              <p className="text-xs text-destructive-foreground">
                <T>Paste a web link that starts with https://</T>
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.label}>
              <T>Short label</T>
            </Label>
            <Input
              id={ids.label}
              value={label}
              placeholder={gt`Style guide`}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
        </fieldset>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" size="sm" disabled={saving || !url.trim()}>
          {saving ? <Spinner /> : null}
          <T>Add link</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
