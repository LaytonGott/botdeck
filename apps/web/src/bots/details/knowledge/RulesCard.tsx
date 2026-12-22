import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { T, useGT } from "gt-react";
import { EllipsisIcon, PencilIcon, TrashIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import type { Bot } from "../../botRoster";
import { BOTS_THEME } from "../../screen/botsTheme";
import { PAGE_LABEL_ACTION, PageEmpty, PageSection } from "../BotPageParts";
import { parseRules, withRuleAdded, withRuleRemoved } from "./agentsLists";
import type { AgentsChangeResult } from "./knowledgeActions";
import { KnowledgeSkeletons } from "./knowledgeParts";
import { setRuleDraft, submitRuleDraft, useRuleDrafts } from "./ruleDrafts";
import { type BotFolders, saveAgentsChange, useAgentsText } from "./useBotKnowledge";

type GT = ReturnType<typeof useGT>;

export function agentsErrorText(gt: GT, result: AgentsChangeResult): string | null {
  switch (result) {
    case "ok":
      return null;
    case "changed":
      return gt`The instructions changed meanwhile. Look again and retry.`;
    case "read-failed":
      return gt`Could not read the bot's instructions.`;
    case "write-failed":
      return gt`Could not write to the bot's folder.`;
  }
}

/**
 * The bullets under "Your rules" in the bot's instructions: one row each, the whole rule shown.
 * A row's menu (hover, right-click or long-press) removes it; the last row adds one.
 */
export function RulesCard({
  bot,
  folders,
  onEditAll,
}: {
  bot: Bot;
  folders: BotFolders;
  onEditAll: () => void;
}): React.ReactElement {
  const gt = useGT();
  const agents = useAgentsText(bot);
  const rules = agents.text === null ? null : parseRules(agents.text);
  const draftKey = scopedProjectKey(bot.ref);
  const pending = useRuleDrafts((state) => state.pending.has(draftKey));
  const [changing, setBusy] = useState(false);
  const busy = changing || pending;
  const [error, setError] = useState<string | null>(null);

  const change = async (edit: (text: string) => string | null) => {
    setBusy(true);
    const result = await saveAgentsChange(bot, folders.folder, edit);
    setBusy(false);
    setError(agentsErrorText(gt, result));
    return result === "ok";
  };

  return (
    <>
      <PageSection label={<T>Rules</T>} testId="bot-rules-card">
        {agents.failed ? (
          <PageEmpty>
            <T>Could not read the rules</T>
          </PageEmpty>
        ) : rules === null ? (
          <div className="px-4.5">
            <KnowledgeSkeletons />
          </div>
        ) : (
          rules.map((rule, index) => (
            <RuleRow
              // oxlint-disable-next-line react/no-array-index-key -- two rules can read the same; the index is what removing them goes by
              key={`${index}:${rule}`}
              rule={rule}
              disabled={busy}
              onRemove={() => void change((text) => withRuleRemoved(text, index, rule))}
              onEditAll={onEditAll}
            />
          ))
        )}
        <AddRuleRow
          draftKey={draftKey}
          disabled={agents.text === null || busy}
          busy={busy}
          onAdd={(draft) => change((text) => withRuleAdded(text, draft))}
          onEditAll={onEditAll}
        />
      </PageSection>
      {error ? (
        <p role="alert" className="mx-1 mt-2 text-xs text-destructive-foreground">
          {error}
        </p>
      ) : null}
    </>
  );
}

function RuleRow({
  rule,
  disabled,
  onRemove,
  onEditAll,
}: {
  rule: string;
  disabled: boolean;
  onRemove: () => void;
  onEditAll: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <div
      data-testid="bot-rule"
      className={cn(BOTS_THEME.pageRow, "group items-start")}
      onContextMenu={(event) => {
        event.preventDefault();
        setOpen(true);
      }}
    >
      <span className="min-w-0 flex-1 wrap-break-word">{rule}</span>
      <Menu open={open} onOpenChange={setOpen}>
        {/* Shown on hover or focus; a right click or long press opens the same menu. */}
        <span className="flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100">
          <MenuTrigger
            disabled={disabled}
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`More for rule: ${{ rule }}`}
                className="-my-0.5"
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
        </span>
        <MenuPopup align="end">
          <MenuItem onClick={onEditAll}>
            <PencilIcon />
            <T>Edit all rules</T>
          </MenuItem>
          <MenuItem variant="destructive" onClick={onRemove}>
            <TrashIcon />
            <T>Remove rule</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

/**
 * "+ Add rule": a quiet row that turns into a field; Enter adds, Escape puts it away. The field
 * also opens the multiline editor, the way to paste several rules even when there are none yet.
 * What is typed stays open in the field after that editor and Back.
 */
function AddRuleRow({
  draftKey,
  disabled,
  busy,
  onAdd,
  onEditAll,
}: {
  draftKey: string;
  disabled: boolean;
  busy: boolean;
  onAdd: (draft: string) => Promise<boolean>;
  onEditAll: () => void;
}) {
  const gt = useGT();
  const fieldId = useId();
  const draft = useRuleDrafts((state) => state.drafts[draftKey] ?? "");
  const [editing, setEditing] = useState(draft !== "");
  if (!editing) {
    return (
      <button
        type="button"
        disabled={disabled}
        className={cn(
          BOTS_THEME.pageRow,
          BOTS_THEME.pageRowAction,
          "text-muted-foreground disabled:opacity-64",
        )}
        onClick={() => setEditing(true)}
      >
        <T>+ Add rule</T>
      </button>
    );
  }
  const submit = async () => {
    if (!draft.trim() || disabled) return;
    // Text typed while the rule saves is the next rule: only the sent text is cleared.
    if (await submitRuleDraft(draftKey, draft, onAdd)) setEditing(false);
  };
  return (
    <form
      className={cn(BOTS_THEME.pageRow, "flex-wrap gap-y-2 py-2")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={fieldId} className="sr-only">
        <T>New rule</T>
      </label>
      <Input
        id={fieldId}
        size="sm"
        autoFocus
        value={draft}
        className="min-w-0 flex-[1_1_16rem]"
        placeholder={gt`New rule`}
        onChange={(event) => setRuleDraft(draftKey, event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          setRuleDraft(draftKey, "");
          setEditing(false);
        }}
      />
      {/* Quiet text actions like the cards' header ones; they wrap under each other when narrow. */}
      <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
        <button
          type="submit"
          className={cn(PAGE_LABEL_ACTION, "inline-flex items-center gap-1.5")}
          disabled={disabled || !draft.trim()}
          aria-label={gt`Add rule`}
        >
          {busy ? <Spinner /> : null}
          <T>Add</T>
        </button>
        <button
          type="button"
          className={cn(PAGE_LABEL_ACTION, "text-end")}
          disabled={disabled}
          onClick={onEditAll}
        >
          <T>Edit all rules</T>
        </button>
      </div>
    </form>
  );
}
