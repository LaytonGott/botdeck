import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { ChevronRightIcon, PencilIcon } from "lucide-react";
import { Checkbox } from "~/components/ui/checkbox";
import { DialogClose, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import type { Bot } from "../../botRoster";
import { parseFile, useBotFile, xDraftFileQuery } from "./XDraftCard";
import type { XWriterConfig } from "./xWriterConfig";

type Entry = { id: string; text: string; scope: string };
type Memory = { items: Entry[]; resolved: string[] };
type Change = Omit<Entry, "id"> & { why: string; before: Entry[] };
type Review = {
  id: string;
  title: string;
  source: string;
  rev: number | null;
  changes: Change[];
  local: string;
};
/** Writing memory belongs to the writer's first account with `writingMemory` on, if any. */
export function useWritingMemory(bot: Bot, config: XWriterConfig | null) {
  const { environmentId } = bot.ref;
  const cwd = bot.project.workspaceRoot;
  const account = config?.accounts.find((entry) => entry.writingMemory) ?? null;
  const library = account && `accounts/${account.key}/writing_memory.json`;
  const proposals = account && `accounts/${account.key}/memory_reviews.json`;
  const raw = useBotFile(environmentId, cwd, library);
  const incoming = useBotFile(environmentId, cwd, proposals);
  const memory = parseFile<Memory>(raw) ?? { items: [], resolved: [] };
  const reviews = parseFile<Review[]>(incoming) ?? [];
  const pending = account ? reviews.filter((r) => !memory.resolved.includes(r.id)) : [];
  const active = !!bot.chat?.runtime?.activeRunId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- production reviews arrive through writer files outside React.
  useEffect(() => {
    if (!library || !proposals) return;
    const paths = [library, proposals];
    function refresh() {
      for (const path of paths) appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, path));
    }
    refresh();
    const timer = setInterval(refresh, active ? 2200 : 12000);
    return () => clearInterval(timer);
  }, [environmentId, cwd, active, library, proposals]);
  return {
    environmentId,
    cwd,
    raw,
    incoming,
    memory,
    pending,
    handle: account?.handle ?? null,
    library,
    proposals,
  };
}

type State = ReturnType<typeof useWritingMemory>;

function Fields({ entry, change }: { entry: Entry; change: (entry: Entry) => void }) {
  const gt = useGT();
  return (
    <div className="flex flex-col gap-1">
      <Textarea
        aria-label={gt`Preference`}
        value={entry.text}
        maxLength={180}
        rows={2}
        onChange={(event) => change({ ...entry, text: event.target.value })}
      />
      <input
        aria-label={gt`Keywords (blank for all posts)`}
        placeholder={gt`Keywords (blank for all posts)`}
        className="rounded-md border border-border bg-transparent px-2 py-1 text-xs"
        maxLength={60}
        value={entry.scope}
        onChange={(event) => change({ ...entry, scope: event.target.value })}
      />
    </div>
  );
}

export function WritingMemory({ state }: { state: State }) {
  const gt = useGT();
  const { memory, raw, incoming, cwd, environmentId, pending, handle, library, proposals } = state;
  const review = pending[0];
  const [edits, setEdits] = useState<Record<string, Entry>>({});
  const [skip, setSkip] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const options = (review?.changes ?? []).map((change, index) => {
    const id = `${review!.id}-${index}`;
    const entry = edits[id] ?? { id, text: change.text, scope: change.scope };
    const stale = change.before.some(
      (old) =>
        !memory.items.some(
          (item) => item.id === old.id && item.text === old.text && item.scope === old.scope,
        ),
    );
    return { change, entry, stale, selected: !stale && !skip.includes(id) };
  });
  const chosen = options.filter((option) => option.selected);
  const replaced = new Set(chosen.flatMap(({ change }) => change.before.map((item) => item.id)));
  const proposed = [
    ...memory.items.filter((item) => !replaced.has(item.id)),
    ...chosen.map(({ entry }) => entry),
  ];
  function valid(items: Entry[]) {
    return (
      items.length <= 40 &&
      items.every(
        (item) => item.text.trim() && item.text.length <= 180 && item.scope.length <= 60,
      ) &&
      new Set(items.map((item) => item.text.trim().toLowerCase())).size === items.length
    );
  }
  async function save(items: Entry[], resolve = false) {
    if (busy || !valid(items) || !library || !proposals) return;
    setBusy(true);
    const writeMemory = async () => {
      for (const [path, value] of [
        [library, raw],
        [proposals, incoming],
      ] as const) {
        const result = await executeAtomQuery(
          appAtomRegistry,
          xDraftFileQuery(environmentId, cwd, path),
          { refresh: true, reportFailure: false, reportDefect: false },
        );
        if (
          result._tag !== "Success" ||
          result.value.truncated ||
          (result.value.exists === false ? null : result.value.contents) !== value ||
          (value !== null && !parseFile(value))
        )
          throw new Error();
      }
      const resolved =
        resolve && review ? [...memory.resolved, review.id].slice(-40) : memory.resolved;
      const contents =
        JSON.stringify(
          {
            items: items.map((item) => ({
              ...item,
              text: item.text.trim(),
              scope: item.scope.trim(),
            })),
            resolved,
          },
          null,
          2,
        ) + "\n";
      const result = await write({
        environmentId,
        input: { cwd, relativePath: library, contents },
      });
      if (result._tag !== "Success") throw new Error();
      setEdits({});
      setSkip([]);
    };
    await writeMemory().catch(() => {
      toastManager.add({
        type: "error",
        title: gt`Couldn't complete the review. Check the latest edit and try again.`,
      });
    });
    for (const path of [library, proposals])
      appAtomRegistry.refresh(xDraftFileQuery(environmentId, cwd, path));
    setBusy(false);
  }
  function edit(entry: Entry) {
    setEdits((current) => ({ ...current, [entry.id]: entry }));
  }
  const editedItems = memory.items.map((item) => edits[item.id] ?? item);
  function updated(entry: Entry) {
    return memory.items.map((item) => (item.id === entry.id ? entry : item));
  }
  const source = review?.source === "history" ? gt`Previous feedback` : review?.title;
  const saved = editedItems.map((item) => (
    <div key={item.id} className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1 wrap-anywhere">
        {edits[item.id] ? (
          <Fields entry={item} change={edit} />
        ) : (
          <>
            <p>{item.text}</p>
            {item.scope && <p className="mt-1 text-xs text-muted-foreground">{item.scope}</p>}
          </>
        )}
      </div>
      {edits[item.id] ? (
        <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
          <Button
            size="xs"
            disabled={busy || !valid(updated(item))}
            onClick={() => void save(updated(item))}
          >{gt`Save`}</Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => void save(memory.items.filter((other) => other.id !== item.id))}
          >{gt`Remove`}</Button>
        </div>
      ) : (
        <Button
          size="icon-xs"
          variant="ghost"

          aria-label={gt`Edit`}
          onClick={() => edit(item)}
        >
          <PencilIcon />
        </Button>
      )}
    </div>
  ));
  return (
    <>
      <div className="shrink-0 border-b border-border/70 px-5 py-4 pr-12 sm:px-6 sm:pr-14">
        <DialogTitle>{gt`Writing memory`}</DialogTitle>
        <DialogDescription className="mt-1 wrap-anywhere">{source || handle}</DialogDescription>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 text-sm leading-relaxed sm:px-6">
        {review && (
          <div className="divide-y divide-border/60">
            {options.map(({ change, entry, selected, stale }) => (
              <div key={entry.id} className="flex items-start gap-3 py-4">
                <Checkbox
                  className="mt-1 shrink-0"
                  checked={selected}
                  disabled={busy || stale}
                  aria-label={entry.text || gt`Preference`}
                  onCheckedChange={(checked) =>
                    setSkip((current) =>
                      checked ? current.filter((id) => id !== entry.id) : [...current, entry.id],
                    )
                  }
                />
                <div className="min-w-0 flex-1 wrap-anywhere">
                  {change.before.map((old) => (
                    <p key={old.id} className="mb-1 text-xs text-muted-foreground line-through">
                      {old.text} {old.scope}
                    </p>
                  ))}
                  {edits[entry.id] ? (
                    <Fields entry={entry} change={edit} />
                  ) : (
                    <p className={selected ? "text-foreground" : "text-muted-foreground"}>
                      {entry.text}
                    </p>
                  )}
                  {stale ? (
                    <p className="text-xs text-muted-foreground">{gt`Preference changed`}</p>
                  ) : (
                    <details className="group mt-1.5 text-muted-foreground">
                      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-xs hover:text-foreground">
                        <ChevronRightIcon className="size-3 shrink-0 group-open:rotate-90" />
                        <span className="shrink-0 font-medium">{gt`Why?`}</span>
                        {!edits[entry.id] && entry.scope && (
                          <span className="ml-1.5 border-l border-border pl-2">{entry.scope}</span>
                        )}
                      </summary>
                      <p className="mt-2 border-l-2 border-border pl-3 text-sm leading-relaxed">
                        {change.why}
                      </p>
                    </details>
                  )}
                </div>
                {!stale && !edits[entry.id] && (
                  <SharedTooltipTrigger
                    label={gt`Edit`}
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost"

                        aria-label={gt`Edit`}

                        onClick={() => edit(entry)}
                      >
                        <PencilIcon />
                      </Button>
                    }
                  />
                )}
              </div>
            ))}
          </div>
        )}
        {review?.local && (
          <details className="group border-t border-border/60 py-3 text-muted-foreground">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-xs font-medium hover:text-foreground">
              <ChevronRightIcon className="size-3 group-open:rotate-90" />
              {gt`This post only`}
            </summary>
            <p className="mt-2 text-sm leading-relaxed wrap-anywhere">{review.local}</p>
          </details>
        )}
        {review ? (
          saved.length > 0 && (
            <details className="group border-t border-border/60 py-3">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
                <ChevronRightIcon className="size-3 group-open:rotate-90" />
                {gt`Saved`} ({saved.length})
              </summary>
              <div className="divide-y divide-border/60">{saved}</div>
            </details>
          )
        ) : saved.length ? (
          <div className="divide-y divide-border/60 py-1">{saved}</div>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">{gt`No saved preferences yet.`}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/70 px-5 py-3 sm:px-6">
        <span className="mr-auto text-xs tabular-nums text-muted-foreground">
          {review && <span className="mr-2 hidden sm:inline">{handle}</span>}
          {memory.items.length}
          {review && memory.items.length !== proposed.length && ` → ${proposed.length}`} / 40
        </span>
        {review ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void save(memory.items, true)}
            >{gt`Dismiss`}</Button>
            <Button
              size="sm"
              disabled={busy || !chosen.length || !valid(proposed)}
              onClick={() => void save(proposed, true)}
            >
              {gt`Approve`} ({chosen.length})
            </Button>
          </>
        ) : (
          <DialogClose render={<Button size="sm" variant="outline" />}>{gt`Close`}</DialogClose>
        )}
      </div>
    </>
  );
}
