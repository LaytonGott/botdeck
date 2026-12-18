import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { useGT, T } from "gt-react";
import { useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import {
  baseName,
  type BotEnvironment,
  dataTextError,
  editableText,
  fileViewOf,
  isSafeBotPath,
  newSkillPath,
  parentFolder,
  readableData,
  textToSave,
} from "./botEnvironment";
import { EnvironmentDataView } from "./EnvironmentDataView";
import { EnvironmentPageShell, LoadingCard } from "./EnvironmentList";

type Save = (relativePath: string, contents: string) => Promise<boolean>;

/** Writes a file in the bot's folder; false when the path is unsafe or the write failed. */
function useSaveBotFile(bot: Bot): Save {
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  return async (relativePath, contents) => {
    if (!isSafeBotPath(relativePath)) return false;
    const result = await writeFile({
      environmentId: bot.project.environmentId,
      input: { cwd: bot.project.workspaceRoot, relativePath, contents },
    });
    return result?._tag === "Success";
  };
}

/**
 * One file of the bot's folder. JSON and JSON Lines read as cards with a Raw toggle; text files in
 * editable rows open as a text box with Save; everything else is read-only.
 */
export function EnvironmentFilePage({
  bot,
  path,
  editable,
  onBack,
  onSaved,
}: {
  bot: Bot;
  path: string;
  editable: boolean;
  onBack: () => void;
  onSaved: () => void;
}): React.ReactElement {
  const gt = useGT();
  const safe = isSafeBotPath(path);
  const query = useEnvironmentQuery(
    safe
      ? projectEnvironment.readFile({
          environmentId: bot.project.environmentId,
          input: { cwd: bot.project.workspaceRoot, relativePath: path, allowMissing: true },
        })
      : null,
  );
  const view = fileViewOf(path);
  const [mode, setMode] = useState<"readable" | "raw">("readable");
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveBotFile(bot);
  const field = useRef<HTMLTextAreaElement>(null);

  const data = query.data;
  const missing = data !== null && data.exists === false;
  const contents = data && !missing ? data.contents : null;
  // A cut-off read must never be saved back: it would drop the rest of the file.
  const truncated = data?.truncated === true;
  const canEdit = editable && safe && !truncated && contents !== null;
  // The text box holds LF only; `textToSave` puts the file's own line endings back on write.
  const original = contents === null ? null : editableText(contents);
  const text = draft ?? original ?? "";
  const dirty = draft !== null && draft !== original && draft !== saved;
  const readable = view === "text" || contents === null ? null : readableData(path, text);
  const showRaw = view === "text" || mode === "raw" || readable === null;
  const folder = parentFolder(path);
  const subtitle = [folder, canEdit ? null : gt`Read only`].filter(Boolean).join(" · ");

  const submit = async () => {
    if (!canEdit || !dirty || saving || draft === null || contents === null) return;
    const bad = dataTextError(path, draft);
    if (bad) {
      setError(
        bad.line === null
          ? gt`This is not valid JSON, so it was not saved.`
          : gt`Line ${{ line: bad.line }} is not valid JSON, so it was not saved.`,
      );
      return;
    }
    setSaving(true);
    setError(null);
    const ok = await save(path, textToSave(draft, contents));
    setSaving(false);
    if (!ok) {
      setError(gt`Could not save the file.`);
      return;
    }
    setSaved(draft);
    // Save turns disabled once saved; keep focus in the page so Escape still steps back.
    field.current?.focus();
    query.refresh();
    onSaved();
  };

  return (
    <EnvironmentPageShell
      title={baseName(path)}
      subtitle={subtitle || null}
      busy={saving}
      onBack={onBack}
      end={
        view !== "text" && contents !== null ? (
          <ToggleGroup
            size="sm"
            aria-label={gt`View`}
            className="shrink-0"
            value={[mode]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "readable" || next === "raw") setMode(next);
            }}
          >
            <Toggle value="readable">
              <T>Cards</T>
            </Toggle>
            <Toggle value="raw">
              <T>Raw</T>
            </Toggle>
          </ToggleGroup>
        ) : null
      }
    >
      {!safe ? (
        <Notice alert>{gt`This file is outside the bot's folder.`}</Notice>
      ) : query.error && !data ? (
        <Notice alert>{query.error}</Notice>
      ) : !data ? (
        <LoadingCard />
      ) : missing ? (
        <Notice>{gt`This file is gone. It may have been moved or deleted.`}</Notice>
      ) : (
        <>
          {truncated ? (
            <p className="px-1 text-xs text-muted-foreground">
              <T>This file is too large to show in full, so it cannot be edited here.</T>
            </p>
          ) : null}
          {!showRaw && readable ? (
            <EnvironmentDataView data={readable} />
          ) : canEdit ? (
            <form
              className="flex min-w-0 flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <textarea
                ref={field}
                aria-label={gt`Contents of ${{ name: baseName(path) }}`}
                spellCheck={view === "text"}
                readOnly={saving}
                className={cn(
                  BOTS_THEME.envField,
                  view === "text" ? "text-sm leading-6" : "font-mono text-xs leading-5",
                )}
                value={text}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(null);
                  // Editing stays in Raw, even once the text parses again and cards could show.
                  if (view !== "text") setMode("raw");
                }}
              />
              {error ? (
                <p role="alert" className="px-1 text-sm text-destructive-foreground">
                  {error}
                </p>
              ) : null}
              <div className="flex items-center justify-end gap-3">
                {draft !== null && draft === saved ? (
                  <span className="text-xs text-muted-foreground">
                    <T>Saved</T>
                  </span>
                ) : null}
                <Button type="submit" size="sm" disabled={!dirty || saving}>
                  {saving ? <Spinner /> : null}
                  <T>Save</T>
                </Button>
              </div>
            </form>
          ) : (
            <pre
              data-testid="bot-env-text"
              className={cn(
                BOTS_THEME.card,
                "max-h-[70vh] overflow-auto px-4 py-3",
                view === "text" && extensionIsProse(path)
                  ? "text-sm leading-6 font-sans whitespace-pre-wrap wrap-break-word"
                  : "font-mono text-xs leading-5",
              )}
            >
              {text}
            </pre>
          )}
        </>
      )}
    </EnvironmentPageShell>
  );
}

/** Notes and plain text wrap like prose; code, logs and data keep their lines. */
function extensionIsProse(path: string): boolean {
  return /\.(md|txt)$/i.test(path);
}

function Notice({ alert = false, children }: { alert?: boolean; children: string }) {
  return (
    <div className={cn(BOTS_THEME.card, "px-4 py-4")}>
      <p
        role={alert ? "alert" : undefined}
        className={cn("text-sm", alert ? "text-destructive-foreground" : "text-muted-foreground")}
      >
        {children}
      </p>
    </div>
  );
}

/** Adds a skill: a name and what it says, saved as a new file under skills/. */
export function NewSkillPage({
  bot,
  environment,
  onBack,
  onCreated,
}: {
  bot: Bot;
  environment: BotEnvironment | null;
  onBack: () => void;
  onCreated: () => void;
}): React.ReactElement {
  const gt = useGT();
  const id = useId();
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveBotFile(bot);

  const path = newSkillPath(name);
  const taken =
    path !== null &&
    (environment?.skills ?? []).some((skill) => skill.toLowerCase() === path.toLowerCase());
  const nameError =
    path === null
      ? gt`Give the skill a name with letters or digits`
      : taken
        ? gt`A skill with this name already exists`
        : null;

  const submit = async () => {
    if (saving) return;
    if (nameError || path === null) {
      setAttempted(true);
      return;
    }
    setSaving(true);
    setError(null);
    // The listing may be cut off, so look at the file itself right before writing over nothing.
    const existing = await executeAtomQuery(
      appAtomRegistry,
      projectEnvironment.readFile({
        environmentId: bot.project.environmentId,
        input: { cwd: bot.project.workspaceRoot, relativePath: path, allowMissing: true },
      }),
      { refresh: true, reportFailure: false, reportDefect: false },
    );
    if (existing._tag !== "Success" || existing.value.exists !== false) {
      setSaving(false);
      setError(
        existing._tag === "Success"
          ? gt`A skill with this name already exists`
          : gt`Could not save the skill.`,
      );
      return;
    }
    const ok = await save(path, `# ${name.trim()}\n\n${body.trim()}\n`);
    setSaving(false);
    if (ok) onCreated();
    else setError(gt`Could not save the skill.`);
  };

  return (
    <EnvironmentPageShell title={gt`New skill`} busy={saving} onBack={onBack}>
      <form
        className="flex min-w-0 flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={saving} className={cn(BOTS_THEME.card, "min-w-0 space-y-4 p-4")}>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`}>
              <T>Name</T>
            </Label>
            <Input
              id={`${id}-name`}
              value={name}
              placeholder={gt`Find sources`}
              aria-invalid={attempted && nameError !== null}
              onChange={(event) => setName(event.target.value)}
            />
            {attempted && nameError ? (
              <p className="text-xs text-destructive-foreground">{nameError}</p>
            ) : path !== null ? (
              <p className="truncate font-mono text-xs text-muted-foreground">{path}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-body`}>
              <T>What the bot should do</T>
            </Label>
            <Textarea
              id={`${id}-body`}
              rows={5}
              value={body}
              placeholder={gt`When asked for sources, list three links with one line on each.`}
              onChange={(event) => setBody(event.target.value)}
            />
          </div>
        </fieldset>
        {error ? (
          <p role="alert" className="px-1 text-sm text-destructive-foreground">
            {error}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onBack}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Spinner /> : null}
            <T>Save</T>
          </Button>
        </div>
      </form>
    </EnvironmentPageShell>
  );
}
