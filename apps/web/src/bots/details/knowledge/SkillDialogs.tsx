import { T, useGT } from "gt-react";
import { useEffect, useId, useState } from "react";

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
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../../screen/botsTheme";
import { friendlySkillName } from "../logos/brandLogos";
import {
  type BotFolder,
  type BotSkill,
  collectYourSkills,
  oneLine,
  type SkillChangeResult,
  skillMdText,
  skillNameFrom,
  type YourSkill,
} from "./botSkills";
import { knowledgeRow, skillErrorText } from "./knowledgeParts";

type AddSkill = (skill: { name: string; text: string }) => Promise<SkillChangeResult>;

/** A new skill: its name, when to use it, and what to do. */
export function NewSkillDialog({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: AddSkill;
}): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPopup className="max-w-lg">
        {open ? <NewSkillForm onClose={onClose} onAdd={onAdd} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function NewSkillForm({ onClose, onAdd }: { onClose: () => void; onAdd: AddSkill }) {
  const gt = useGT();
  const ids = { name: useId(), description: useId(), body: useId() };
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slug = skillNameFrom(name);
  const ready = slug !== "" && oneLine(description) !== "" && body.trim() !== "";

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    const result = await onAdd({
      name: slug,
      text: skillMdText({ name: slug, description, body }),
    });
    setSaving(false);
    if (result.ok) onClose();
    else setError(skillErrorText(gt, result));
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
          <T>New skill</T>
        </DialogTitle>
        <DialogDescription>
          <T>Steps the bot follows whenever a task calls for them.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
          <div className="space-y-1.5">
            <Label htmlFor={ids.name}>
              <T>Name</T>
            </Label>
            <Input
              id={ids.name}
              autoFocus
              value={name}
              placeholder={gt`weekly-report`}
              onChange={(event) => setName(event.target.value)}
            />
            {slug && slug !== name ? (
              <p className="text-xs text-muted-foreground">{gt`Saved as ${{ slug }}`}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.description}>
              <T>When to use it</T>
            </Label>
            <Input
              id={ids.description}
              value={description}
              placeholder={gt`When someone asks for the weekly report.`}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.body}>
              <T>What to do</T>
            </Label>
            <Textarea
              id={ids.body}
              rows={8}
              value={body}
              placeholder={gt`1. Collect what got done this week.`}
              onChange={(event) => setBody(event.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </fieldset>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" size="sm" disabled={!ready || saving}>
          {saving ? <Spinner /> : null}
          <T>Add skill</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The skills the user's other bots have, to copy one into this bot. */
export function YourSkillsDialog({
  open,
  botName,
  others,
  has,
  onClose,
  onAdd,
}: {
  open: boolean;
  botName: string;
  others: readonly { readonly name: string; readonly folder: BotFolder }[];
  has: ReadonlySet<string>;
  onClose: () => void;
  onAdd: (skill: YourSkill) => Promise<SkillChangeResult>;
}): React.ReactElement {
  const gt = useGT();
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Add from your skills</T>
          </DialogTitle>
          <DialogDescription>
            {gt`Skills your other bots have. Adding one copies it into ${{ name: botName }}.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {open ? <YourSkillsList others={others} has={has} onAdd={onAdd} /> : null}
        </DialogPanel>
        <DialogFooter>
          <Button size="sm" onClick={onClose}>
            <T>Done</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function YourSkillsList({
  others,
  has,
  onAdd,
}: {
  others: readonly { readonly name: string; readonly folder: BotFolder }[];
  has: ReadonlySet<string>;
  onAdd: (skill: YourSkill) => Promise<SkillChangeResult>;
}) {
  const gt = useGT();
  const [skills, setSkills] = useState<readonly YourSkill[] | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  /** The last failed add, shown in that skill's own row. */
  const [error, setError] = useState<{ readonly name: string; readonly text: string } | null>(null);
  const othersKey = others.map((other) => other.folder.queueKey).join("\n");

  // oxlint-disable react/exhaustive-effect-dependencies -- the folders are rebuilt each render; their keys say when to read again
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the other bots' skill folders from the server as the list opens
  useEffect(() => {
    let cancelled = false;
    void collectYourSkills(others).then((found) => {
      if (!cancelled) setSkills(found);
    });
    return () => {
      cancelled = true;
    };
  }, [othersKey]);
  // oxlint-enable react/exhaustive-effect-dependencies

  if (skills === null) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        <T>Looking through your bots…</T>
      </p>
    );
  }
  const shown = skills.filter((skill) => !has.has(skill.name));
  if (shown.length === 0) {
    return (
      <div className={BOTS_THEME.card}>
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
          {skills.length === 0 ? (
            <T>Your other bots have no skills yet.</T>
          ) : (
            <T>This bot already has every skill your bots have.</T>
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div data-testid="your-skills" className={cn(BOTS_THEME.card, "px-4 py-1")}>
        {shown.map((skill) => (
          <div key={skill.name} data-testid={`your-skill-${skill.name}`} className={knowledgeRow}>
            <span className="flex min-w-0 flex-col">
              <span className="truncate">{skill.name}</span>
              {skill.description ? (
                <span className="line-clamp-2 text-sm leading-5 text-muted-foreground">
                  {skill.description}
                </span>
              ) : null}
              <span className="truncate text-xs text-muted-foreground">
                {gt`In ${{ bots: skill.botNames.join(", ") }}`}
              </span>
              {error?.name === skill.name ? (
                <span
                  role="alert"
                  className="mt-1 wrap-anywhere text-xs leading-5 text-destructive-foreground"
                >
                  {error.text}
                </span>
              ) : null}
            </span>
            <Button
              size="xs"
              variant="outline"
              className="shrink-0"
              disabled={adding !== null}
              aria-label={gt`Add ${{ name: skill.name }}`}
              onClick={async () => {
                setAdding(skill.name);
                setError(null);
                const result = await onAdd(skill);
                setAdding(null);
                const text = skillErrorText(gt, result, skill.name);
                setError(text === null ? null : { name: skill.name, text });
              }}
            >
              {adding === skill.name ? <Spinner /> : null}
              <T>Add</T>
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A built-in skill's SKILL.md description is trigger text for the agent, so people read this. */
function BuiltInSkillSummary({ name }: { name: string }): React.ReactElement | null {
  let summary: React.ReactElement;
  switch (name) {
    case "bot-protocol":
      summary = (
        <T>
          Lets this bot message your other bots, run its routines, and ask you when it needs a
          decision.
        </T>
      );
      break;
    case "make-template":
      summary = (
        <T>
          When you choose Create a copy, this bot prepares a template you can review before sharing.
        </T>
      );
      break;
    default:
      return null;
  }
  return <span className="text-sm leading-5 text-muted-foreground">{summary}</span>;
}

/** The skills every bot comes with, listed to read; none of them can be changed or removed. */
export function BuiltInSkillsDialog({
  open,
  skills,
  onClose,
}: {
  open: boolean;
  skills: readonly BotSkill[];
  onClose: () => void;
}): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>Built-in skills</T>
          </DialogTitle>
          <DialogDescription>
            <T>Every bot has these. They come with the bot and stay.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <ul data-testid="built-in-skills" className={cn(BOTS_THEME.card, "px-4 py-1")}>
            {skills.map((skill) => (
              <li
                key={skill.name}
                data-testid={`built-in-skill-${skill.name}`}
                className={knowledgeRow}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{friendlySkillName(skill.name)}</span>
                  <BuiltInSkillSummary name={skill.name} />
                </span>
              </li>
            ))}
          </ul>
        </DialogPanel>
        <DialogFooter>
          <Button size="sm" onClick={onClose}>
            <T>Done</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
