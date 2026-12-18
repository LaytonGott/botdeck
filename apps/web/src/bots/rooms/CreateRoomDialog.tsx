import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { useEnvironments } from "~/state/environments";

import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { useBots } from "../useBots";
import { ROOM_MAX_MEMBERS, ROOM_NAME_MAX_LENGTH, validateRoomDraft } from "./roomTypes";
import { useRooms } from "./useRooms";

export function CreateRoomDialog(props: {
  open: boolean;
  onClose: () => void;
  onCreated: (key: string) => void;
}): React.ReactElement {
  // Each opening gets a fresh form, so a cancelled draft never comes back.
  const [openings, setOpenings] = useState(props.open ? 1 : 0);
  const [wasOpen, setWasOpen] = useState(props.open);
  const [busy, setBusy] = useState(false);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setOpenings(openings + 1);
  }

  return (
    <Dialog
      open={props.open}
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next && !busy) props.onClose();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            <T>New room</T>
          </DialogTitle>
        </DialogHeader>
        <CreateRoomForm
          key={openings}
          busy={busy}
          setBusy={setBusy}
          onCancel={props.onClose}
          onCreated={(key) => {
            props.onCreated(key);
            props.onClose();
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

function defaultEnvironment(bots: ReadonlyArray<Bot>): EnvironmentId | null {
  const counts = new Map<EnvironmentId, number>();
  for (const bot of bots) {
    counts.set(bot.ref.environmentId, (counts.get(bot.ref.environmentId) ?? 0) + 1);
  }
  let best: EnvironmentId | null = null;
  for (const [id, count] of counts) {
    if (best === null || count > counts.get(best)!) best = id;
  }
  return best;
}

function CreateRoomForm(props: {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onCancel: () => void;
  onCreated: (key: string) => void;
}): React.ReactElement {
  const gt = useGT();
  const { bots } = useBots();
  const { createRoom } = useRooms();
  const { environments } = useEnvironments();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [chosenEnvironment, setChosenEnvironment] = useState<EnvironmentId | null>(null);
  const [error, setError] = useState<string | null>(null);

  const environmentIds = [...new Set(bots.map((bot) => bot.ref.environmentId))];
  const environmentId =
    chosenEnvironment !== null && environmentIds.includes(chosenEnvironment)
      ? chosenEnvironment
      : defaultEnvironment(bots);
  const shown = bots.filter((bot) => bot.ref.environmentId === environmentId);
  const members = shown.filter((bot) => picked.has(bot.manifest.handle));
  const host = members[0] ?? null;
  const full = members.length >= ROOM_MAX_MEMBERS;
  const draftError = validateRoomDraft(
    name,
    members.map((bot) => bot.manifest.handle),
  );
  const environmentLabel = (id: EnvironmentId) =>
    environments.find((entry) => entry.environmentId === id)?.label ?? id;

  const toggle = (handle: string, checked: boolean) => {
    const next = new Set(picked);
    if (checked) next.add(handle);
    else next.delete(handle);
    setPicked(next);
    setError(null);
  };

  const errorMessage = (code: string) => {
    switch (code) {
      case "name-required":
        return gt`Give the room a name.`;
      case "name-too-long":
        return gt`Use at most ${{ max: ROOM_NAME_MAX_LENGTH }} characters.`;
      case "too-few-members":
        return gt`Pick at least two bots.`;
      case "too-many-members":
        return gt`Pick at most ${{ max: ROOM_MAX_MEMBERS }} bots.`;
      case "mixed-environments":
        return gt`Pick bots from one environment.`;
      default:
        return code;
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (props.busy || draftError !== null) return;
    props.setBusy(true);
    setError(null);
    try {
      const result = await createRoom({ name: name.trim(), members });
      props.setBusy(false);
      if (result.ok) props.onCreated(result.key);
      else setError(errorMessage(result.message));
    } catch (cause) {
      props.setBusy(false);
      setError(cause instanceof Error ? cause.message : gt`Could not create the room.`);
    }
  };

  return (
    <form className="contents" onSubmit={(event) => void submit(event)}>
      <DialogPanel>
        <div className="space-y-1.5">
          <Label htmlFor="create-room-name">
            <T>Name</T>
          </Label>
          <Input
            id="create-room-name"
            autoFocus
            required
            maxLength={ROOM_NAME_MAX_LENGTH}
            value={name}
            disabled={props.busy}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
        </div>
        <fieldset className="space-y-2" disabled={props.busy}>
          <div className="flex items-baseline justify-between gap-3">
            <legend className="text-sm font-medium">
              <T>Bots</T>
            </legend>
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {gt`${{ count: members.length }} of ${{ max: ROOM_MAX_MEMBERS }} selected`}
            </span>
          </div>
          {environmentIds.length > 1 ? (
            <Select
              value={environmentId ?? ""}
              onValueChange={(id) => {
                const next = environmentIds.find((entry) => entry === id);
                if (next === undefined || next === environmentId) return;
                setChosenEnvironment(next);
                setPicked(new Set());
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Environment`} className="w-full">
                <SelectValue>
                  {environmentId === null ? "" : environmentLabel(environmentId)}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {environmentIds.map((id) => (
                  <SelectItem key={id} value={id}>
                    {environmentLabel(id)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          <ul className="flex flex-col gap-0.5">
            {shown.map((bot) => {
              const handle = bot.manifest.handle;
              const checked = picked.has(handle);
              const id = `create-room-bot-${bot.ref.environmentId}-${bot.ref.projectId}`;
              return (
                <li key={`${bot.ref.environmentId}:${bot.ref.projectId}`}>
                  <label
                    htmlFor={id}
                    className="flex min-h-12 min-w-0 cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted/60 has-data-checked:bg-accent has-data-checked:hover:bg-accent has-data-disabled:cursor-default has-data-disabled:opacity-64"
                  >
                    <Checkbox
                      id={id}
                      aria-label={bot.manifest.name}
                      checked={checked}
                      disabled={!checked && full}
                      onCheckedChange={(next) => toggle(handle, next)}
                    />
                    <BotAvatar bot={bot} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{bot.manifest.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {bot.manifest.title}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
        {host ? (
          <p className="text-xs text-muted-foreground" data-create-room-host-hint="">
            {gt`The room is saved in ${{ host: host.manifest.name }}'s folder. Removing that bot removes the room.`}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-destructive-foreground">
            {error}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={props.busy}
          onClick={props.onCancel}
        >
          <T>Cancel</T>
        </Button>
        <Button type="submit" size="sm" disabled={props.busy || draftError !== null}>
          {props.busy ? <Spinner /> : null}
          <T>Create</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
