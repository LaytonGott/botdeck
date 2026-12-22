import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import type { ModelSelection } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

import { AvatarPicker } from "../avatar/AvatarPicker";
import type { BotAvatarSpec } from "../botManifest";
import type { Bot } from "../botRoster";
import { useBotModel } from "../chat/useBotModel";
import type { BotFormValues } from "../newBot/botFormValues";
import { validateBotForm } from "../newBot/botFormValues";
import { useEditBot } from "../newBot/useEditBot";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotModelCard } from "./BotModelCard";
import { withShownBotEffort } from "./botEffort";
import { botModelChange } from "./botModelChange";
import { botModelLabel, useBotModelLabels } from "./botModelName";
import { parseRules, withRulesReplaced } from "./knowledge/agentsLists";
import { takeRuleDraft, useRuleDrafts } from "./knowledge/ruleDrafts";
import { agentsErrorText } from "./knowledge/RulesCard";
import { useBotFolderFactory } from "./knowledge/useBotFolder";
import { saveAgentsChange, useAgentsText } from "./knowledge/useBotKnowledge";

export type BotEditView = "identity" | "description" | "rules" | "avatar" | "model";

/** A details card row that opens something: full-width hover tint, inset focus ring. */
export const ROW_ACTION =
  "-mx-2 w-[calc(100%+1rem)] rounded-xl px-2 text-left hover:bg-foreground/4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The small muted label above a details card, with an optional note or link at its end. */
export function BotCardLabel({
  id,
  children,
  end,
}: {
  id?: string;
  children: ReactNode;
  end?: ReactNode;
}): React.ReactElement {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 px-1">
      <h3 id={id} className="min-w-0 truncate text-sm text-muted-foreground">
        {children}
      </h3>
      {end}
    </div>
  );
}

/** One row of a details card: label left, value right, and a chevron when it opens something. */
export function BotDetailRow({
  label,
  value,
  onOpen,
  testId,
}: {
  label: string;
  value?: ReactNode;
  onOpen?: () => void;
  testId?: string;
}): React.ReactElement {
  const content = (
    <>
      <span className="shrink-0">{label}</span>
      <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
        {value === undefined || value === null ? null : (
          <span className="min-w-0 truncate">{value}</span>
        )}
        {onOpen ? <ChevronRightIcon aria-hidden className="size-4 shrink-0" /> : null}
      </span>
    </>
  );
  if (!onOpen) {
    return (
      <div data-testid={testId} className={BOTS_THEME.cardRow}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      className={cn(BOTS_THEME.cardRow, ROW_ACTION)}
      onClick={onOpen}
    >
      {content}
    </button>
  );
}

/** The bot's model by name; its effort is set in the Model editor. */
export function useBotModelName(bot: Bot): string {
  const { environmentId } = bot.ref;
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  return botModelLabel(useBotModel(bot), providers, settings, useBotModelLabels());
}

/** Edits one part of the bot inside the details panel; Back leaves without saving. */
export function BotInlineEditor({
  bot,
  view,
  onBack,
}: {
  bot: Bot;
  view: BotEditView;
  onBack: () => void;
}): React.ReactElement {
  const gt = useGT();
  const edit = useEditBot(bot.ref);
  const agents = useAgentsText(bot);
  const title = editorTitle(gt, view);
  // The rules editor starts from the rules the Rules card lists, examples in code blocks left out.
  const initialValues =
    view !== "rules"
      ? edit.initialValues
      : edit.initialValues && agents.text !== null
        ? { ...edit.initialValues, rules: parseRules(agents.text).join("\n") }
        : null;
  // Leaving mid-save would let the finished save close whatever editor is open by then.
  const [saving, setSaving] = useState(false);

  return (
    <section
      aria-label={title}
      className="flex min-w-0 grow flex-col gap-3"
      onKeyDown={(event) => {
        // Escape steps back to the rows instead of closing the whole panel with a draft in it.
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
        event.preventDefault();
        if (!saving) onBack();
      }}
    >
      <div className="flex min-w-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          autoFocus={view === "model" || view === "avatar"}
          aria-label={gt`Back`}
          disabled={saving}
          onClick={onBack}
        >
          <ChevronLeftIcon />
        </Button>
        <h3 className="text-base font-semibold">{title}</h3>
      </div>
      {initialValues ? (
        <EditorForm
          bot={bot}
          view={view}
          initialValues={initialValues}
          initialAvatar={edit.initialAvatar}
          save={edit.save}
          saving={saving}
          setSaving={setSaving}
          onDone={onBack}
        />
      ) : (
        <div className={cn(BOTS_THEME.card, "px-4 py-4")}>
          {edit.error ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {edit.error}
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              <T>Loading…</T>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function editorTitle(gt: ReturnType<typeof useGT>, view: BotEditView): string {
  switch (view) {
    case "identity":
      return gt`Profile`;
    case "description":
      return gt`Instructions`;
    case "rules":
      return gt`Rules`;
    case "avatar":
      return gt`Avatar`;
    case "model":
      return gt`Model`;
  }
}

function EditorForm({
  bot,
  view,
  initialValues,
  initialAvatar,
  save,
  saving,
  setSaving,
  onDone,
}: {
  bot: Bot;
  view: BotEditView;
  initialValues: BotFormValues;
  initialAvatar: BotAvatarSpec | null;
  save: ReturnType<typeof useEditBot>["save"];
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onDone: () => void;
}) {
  const gt = useGT();
  const draftKey = scopedProjectKey(bot.ref);
  const [draft] = useState(() =>
    view === "rules" ? useRuleDrafts.getState().drafts[draftKey] : undefined,
  );
  const [values, setValues] = useState(() =>
    draft?.trim()
      ? { ...initialValues, rules: [initialValues.rules, draft].filter(Boolean).join("\n") }
      : initialValues,
  );
  const [avatar, setAvatar] = useState(initialAvatar);
  const botModel = useBotModel(bot);
  const settings = useEnvironmentSettings(bot.ref.environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(bot.ref.environmentId)) ??
    EMPTY_SERVER_PROVIDERS;
  const [pickedModel, setPickedModel] = useState<ModelSelection | null>(null);
  const setChatModel = useOrchestrationCommand(threadEnvironment.setModelSelection, {
    reportFailure: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const openFolder = useBotFolderFactory();

  const fieldErrors =
    view === "identity"
      ? validateBotForm(values, []).filter(
          (entry) =>
            entry === "name-required" || entry === "name-no-handle" || entry === "title-required",
        )
      : [];
  const nameError = fieldErrors.includes("name-required")
    ? gt`Give the bot a name`
    : fieldErrors.includes("name-no-handle")
      ? gt`Use letters or digits`
      : null;
  const titleError = fieldErrors.includes("title-required") ? gt`Say what the bot does` : null;

  const submit = async () => {
    if (saving) return;
    if (fieldErrors.length > 0) {
      setAttempted(true);
      return;
    }
    setSaving(true);
    setError(null);
    if (view === "rules") {
      // Only the rules change: every other line of AGENTS.md stays as the bot or the user wrote it.
      const result = await saveAgentsChange(bot, openFolder(bot.project), (agents) =>
        withRulesReplaced(agents, values.rules),
      );
      setSaving(false);
      const message = agentsErrorText(gt, result);
      if (message) setError(message);
      else {
        if (draft) takeRuleDraft(draftKey, draft);
        onDone();
      }
      return;
    }
    // Saving the Model editor pins the shown model, so the bot has exactly one. The effort is
    // the one the picker shows: a stored level the model does not list becomes its default.
    const shownModel =
      view === "model" ? (pickedModel ?? botModel) : bot.project.defaultModelSelection;
    const modelSelection = shownModel && withShownBotEffort(shownModel, providers, settings);
    const result = await save({ ...values, modelSelection }, avatar);
    if (result.ok && view === "model" && modelSelection) await moveChat(modelSelection);
    setSaving(false);
    if (!result.ok) setError(result.message);
    else onDone();
  };
  // The chat header shows the new model at once where T3 can switch an idle thread; another
  // provider instance switches with the next message, which always sends the bot's model.
  const moveChat = async (modelSelection: ModelSelection) => {
    const chat = bot.chat;
    const chatRef = bot.chatRef;
    if (!chat || !chatRef) return;
    if (botModelChange(chat.modelSelection, modelSelection) !== "now") return;
    await setChatModel({
      environmentId: chatRef.environmentId,
      input: { threadId: chatRef.threadId, modelSelection },
    });
  };
  const submitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submit();
  };

  return (
    <form
      className="flex min-w-0 grow flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset
        disabled={saving}
        className={cn(BOTS_THEME.card, "min-w-0", view === "model" ? "px-4 py-1" : "space-y-4 p-4")}
      >
        {view === "identity" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="bot-edit-name">
                <T>Name</T>
              </Label>
              <Input
                id="bot-edit-name"
                autoFocus
                value={values.name}
                aria-invalid={attempted && nameError !== null}
                onChange={(event) => setValues({ ...values, name: event.target.value })}
                onKeyDown={submitOnEnter}
              />
              {attempted && nameError ? (
                <p className="text-xs text-destructive-foreground">{nameError}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bot-edit-title">
                <T>Role</T>
              </Label>
              <Input
                id="bot-edit-title"
                value={values.title}
                placeholder={gt`What this bot does, in one line`}
                aria-invalid={attempted && titleError !== null}
                onChange={(event) => setValues({ ...values, title: event.target.value })}
                onKeyDown={submitOnEnter}
              />
              {attempted && titleError ? (
                <p className="text-xs text-destructive-foreground">{titleError}</p>
              ) : null}
            </div>
          </>
        ) : null}
        {view === "description" ? (
          <div className="space-y-1.5">
            <Label htmlFor="bot-edit-description">
              <T>Instructions</T>
            </Label>
            <Textarea
              id="bot-edit-description"
              autoFocus
              rows={6}
              value={values.description}
              placeholder={gt`What this bot is for and how it should work.`}
              onChange={(event) => setValues({ ...values, description: event.target.value })}
            />
          </div>
        ) : null}
        {view === "rules" ? (
          <div className="space-y-1.5">
            <Label className="flex items-baseline justify-between" htmlFor="bot-edit-rules">
              <span>
                <T>Rules</T>
              </span>
              <span className="font-normal text-2xs text-muted-foreground/80">
                <T>One per line</T>
              </span>
            </Label>
            <Textarea
              id="bot-edit-rules"
              autoFocus
              rows={6}
              value={values.rules}
              placeholder={gt`Ask before posting anything in public.`}
              onChange={(event) => setValues({ ...values, rules: event.target.value })}
            />
          </div>
        ) : null}
        {view === "avatar" ? (
          <AvatarPicker
            bare
            value={avatar}
            handle={bot.manifest.handle}
            disabled={saving}
            onChange={setAvatar}
          />
        ) : null}
        {view === "model" ? (
          <BotModelCard
            bot={bot}
            value={pickedModel ?? botModel}
            onChange={setPickedModel}
            disabled={saving}
          />
        ) : null}
      </fieldset>
      {error ? (
        <p role="alert" className="px-1 text-sm text-destructive-foreground">
          {error}
        </p>
      ) : null}
      <div
        data-slot="bot-editor-footer"
        className="inset-x-0 bottom-0 mt-auto flex h-14 items-center justify-end gap-2 border-t border-border px-4 in-data-[slot=bot-details-panel]:absolute in-data-[slot=bot-details-panel]:px-7 in-data-[slot=bot-details-panel]:scrollbar-gutter-stable in-data-[slot=bot-details-panel]:overflow-hidden"
      >
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onDone}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? <Spinner /> : null}
          <T>Save</T>
        </Button>
      </div>
    </form>
  );
}
