import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ServerIcon } from "lucide-react";
import { type ComponentType, type KeyboardEvent, type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { DialogFooter, DialogPanel } from "~/components/ui/dialog";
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
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";
import { useEnvironments } from "~/state/environments";

import { AvatarPicker } from "../avatar/AvatarPicker";
import { BOT_PALETTE_CLASSES } from "../avatar/botPaletteClasses";
import type { BotAvatarColor, BotAvatarSpec } from "../botManifest";
import { ConnectProviderHint } from "../empty/ConnectProviderHint";
import { type BotAccentClasses, botAccent } from "../screen/botsTheme";
import { accentButtonClassName } from "./accentButton";
import { BotEffortField } from "./BotEffortField";
import { BotModelField } from "./BotModelField";
import type { EnvironmentDefaultModelProps } from "./EnvironmentDefaultModel";
import {
  type BotFormError,
  type BotFormValues,
  handlePreview,
  newBotValues,
  randomBotAvatar,
  validateBotForm,
} from "./botFormValues";

interface BotFormProps {
  readonly initialValues: BotFormValues;
  /** The face to start on; a random one when omitted. */
  readonly initialFace?: BotAvatarSpec | undefined;
  /** Handles already taken on each environment, for the handle-taken check. */
  readonly existingHandles: (environmentId: EnvironmentId | null) => ReadonlyArray<string>;
  readonly busy: boolean;
  /** Submit error from the parent, shown above the footer. */
  readonly error: string | null;
  /** Also hands over the picked face, or null for the one made from the handle. */
  readonly onSubmit: (values: BotFormValues, avatar: BotAvatarSpec | null) => void;
  readonly onCancel: () => void;
  /** Hands over the draft before Connect leaves for the setup page. */
  readonly onConnect?: (values: BotFormValues, face: BotAvatarSpec) => void;
  /** Resolves the model a new bot starts on at the destination, used until one is picked. */
  readonly defaultModelSource?: ComponentType<EnvironmentDefaultModelProps>;
}

type FieldKey = "name" | "title" | "model" | "environment";

const ERROR_FIELD: Record<BotFormError, FieldKey> = {
  "name-required": "name",
  "name-no-handle": "name",
  "handle-taken": "name",
  "title-required": "title",
  "model-required": "model",
  "environment-required": "environment",
};

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="flex items-baseline justify-between" htmlFor={htmlFor}>
        <span>{label}</span>
      </Label>
      {children}
    </div>
  );
}

function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="text-xs text-destructive-foreground">
      {children}
    </p>
  );
}

// The model list depends on the destination, so a missing destination is reported before the model.
const FIELD_ORDER: ReadonlyArray<FieldKey> = ["name", "title", "environment", "model"];

// An empty field is named only on submit: a line appearing on blur moves the avatar picker under
// the press that left the field, and the pick is lost.
const SUBMIT_ONLY_ERRORS: ReadonlySet<BotFormError> = new Set(["name-required", "title-required"]);

function relativeLuminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const [high, low] = [relativeLuminance(a), relativeLuminance(b)].toSorted((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

// The dialog's `--popover` per mode (white; neutral-950 with 3% white), as sRGB hex.
const DIALOG_SURFACE = { light: "ffffff", dark: "111111" } as const;
// Below this a face fill melts into the dialog and reads like the outline Cancel beside it. Create
// sits on the footer's muted band, a step darker than the dialog, so yellow (1.53) and mint (1.56)
// melt there too; lavender (1.85), the next lightest, still stands off.
const MIN_FILL_CONTRAST = 1.75;
// What Create takes instead, per mode: a fill that stands off that mode's dialog.
const STANDOUT_FILL = {
  light: "not-dark:bg-zinc-900 not-dark:text-white",
  dark: "dark:bg-zinc-100 dark:text-neutral-950",
} as const;

/** The face's own hex, from its swatch class (`bg-[#rrggbb]`). */
function faceHex(color: BotAvatarColor): string | null {
  return /bg-\[#([0-9a-f]{6})\]/i.exec(BOT_PALETTE_CLASSES[color].swatchClassName)?.[1] ?? null;
}

function createAccent(face: BotAvatarSpec, handle: string): BotAccentClasses {
  const accent = botAccent({ handle, avatar: face });
  const hex = faceHex(face.color);
  if (hex === null) return accent;
  const swaps = (["light", "dark"] as const)
    .filter((mode) => contrastRatio(hex, DIALOG_SURFACE[mode]) < MIN_FILL_CONTRAST)
    .map((mode) => STANDOUT_FILL[mode]);
  if (swaps.length === 0) return accent;
  return { ...accent, confirm: cn(accent.confirm ?? cn(accent.solid, accent.onSolid), swaps) };
}

export function BotForm({
  initialValues,
  initialFace,
  existingHandles,
  busy,
  error,
  onSubmit,
  onCancel,
  onConnect,
  defaultModelSource: DefaultModelSource,
}: BotFormProps) {
  const gt = useGT();
  const [values, setValues] = useState(initialValues);
  // A new bot starts on a random face; `avatar` holds only a face picked since.
  const [startingFace] = useState(() => initialFace ?? randomBotAvatar());
  const [avatar, setAvatar] = useState<BotAvatarSpec | null>(null);
  const face = avatar ?? startingFace;
  const [touched, setTouched] = useState<ReadonlySet<FieldKey>>(new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const jobRef = useRef<HTMLTextAreaElement>(null);
  const environmentRef = useRef<HTMLButtonElement>(null);

  const connectedEnvironments = useEnvironments().environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  // The bot goes to a connected environment: the only one, or the chosen one while connected.
  const environmentId =
    connectedEnvironments.length === 1
      ? (connectedEnvironments[0]?.environmentId ?? null)
      : (connectedEnvironments.find((entry) => entry.environmentId === values.environmentId)
          ?.environmentId ?? null);
  const showEnvironmentSelect = connectedEnvironments.length > 1;
  const handle = handlePreview(values.name);

  const touch = (field: FieldKey) => {
    if (!touched.has(field)) setTouched(new Set(touched).add(field));
  };
  const update = (field: FieldKey, patch: Partial<BotFormValues>) => {
    touch(field);
    setValues((current) => ({ ...current, ...patch }));
  };

  // Everything below depends on the destination's default model, which a hook resolves.
  const renderForm = (defaultModel: ModelSelection | null) => {
    // A model picked on another environment names a provider instance that may not exist here.
    const pickedModel =
      values.environmentId === null || values.environmentId === environmentId
        ? values.modelSelection
        : null;
    const modelSelection = pickedModel ?? defaultModel;
    const submitted = newBotValues({ ...values, environmentId, modelSelection });

    const errors = validateBotForm(submitted, existingHandles(environmentId));
    const firstFieldWith = (candidates: ReadonlyArray<BotFormError>) =>
      FIELD_ORDER.find((key) => candidates.some((entry) => ERROR_FIELD[entry] === key));
    // One field's problem at a time, in the form's order: the rest show once those above are fixed.
    const reportable = errors.filter(
      (entry) =>
        submitAttempted || (!SUBMIT_ONLY_ERRORS.has(entry) && touched.has(ERROR_FIELD[entry])),
    );
    const shownField = firstFieldWith(reportable);
    const shownErrors = new Set(reportable.filter((entry) => ERROR_FIELD[entry] === shownField));

    const submit = () => {
      if (busy) return;
      if (errors.length > 0) {
        setSubmitAttempted(true);
        const field = firstFieldWith(errors);
        if (field === "name") nameRef.current?.focus();
        else if (field === "title") jobRef.current?.focus();
        else if (field === "environment") environmentRef.current?.focus();
        return;
      }
      onSubmit(submitted, face);
    };
    const submitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      submit();
    };

    const nameError: ReactNode = shownErrors.has("name-required") ? (
      gt`Give the bot a name`
    ) : shownErrors.has("name-no-handle") ? (
      <T>Use letters or digits</T>
    ) : shownErrors.has("handle-taken") && handle ? (
      gt`Another bot already has this name`
    ) : null;

    const nameField = (
      <Field label={gt`Name`} htmlFor="bot-form-name">
        <Input
          ref={nameRef}
          id="bot-form-name"
          autoFocus
          value={values.name}
          aria-invalid={nameError !== null}
          aria-describedby={nameError ? "bot-form-name-error" : undefined}
          // The rule is named only once the name is left or submitted, never while typing.
          onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))}
          onBlur={() => touch("name")}
          onKeyDown={submitOnEnter}
        />
        {nameError ? <FieldError id="bot-form-name-error">{nameError}</FieldError> : null}
      </Field>
    );

    // With several computers connected, where the bot lives is a secondary choice in the footer,
    // not a fifth field; the model list follows it.
    const environmentSelect = showEnvironmentSelect ? (
      <Select
        value={environmentId ?? ""}
        disabled={busy}
        onValueChange={(id) => {
          const next = connectedEnvironments.find((entry) => entry.environmentId === id);
          if (!next || next.environmentId === environmentId) return;
          update("environment", { environmentId: next.environmentId, modelSelection: null });
        }}
      >
        <SelectTrigger
          ref={environmentRef}
          id="bot-form-environment"
          size="sm"
          variant="ghost"
          aria-label={gt`Environment`}
          aria-invalid={shownErrors.has("environment-required") || undefined}
          className="w-auto max-w-full min-w-0 sm:me-auto sm:max-w-56"
        >
          <ServerIcon aria-hidden className="size-4 shrink-0 opacity-70" />
          <SelectValue>
            {connectedEnvironments.find((entry) => entry.environmentId === environmentId)?.label ??
              gt`Pick an environment`}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {connectedEnvironments.map((entry) => (
            <SelectItem key={entry.environmentId} value={entry.environmentId}>
              {entry.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    ) : null;

    const modelField = (
      <Field label={gt`Model`}>
        {/* Start-aligned with a chevron, like the Effort select under it. */}
        <BotModelField
          dropdown
          environmentId={environmentId}
          value={modelSelection}
          disabled={busy}
          onChange={(next) => update("model", { modelSelection: next, environmentId })}
        />
        {environmentId !== null && modelSelection === null ? (
          <ConnectProviderHint
            environmentId={environmentId}
            onConnect={() => onConnect?.({ ...values, environmentId }, face)}
          />
        ) : null}
        {shownErrors.has("environment-required") && showEnvironmentSelect ? (
          <FieldError>
            <T>Pick an environment</T>
          </FieldError>
        ) : null}
        {shownErrors.has("model-required") && environmentId !== null ? (
          <FieldError>
            <T>Pick a model</T>
          </FieldError>
        ) : null}
      </Field>
    );

    // The levels the picked model lists; a model without any has no Effort field.
    const effortField = environmentId ? (
      <BotEffortField
        environmentId={environmentId}
        value={modelSelection}
        disabled={busy}
        labelId="bot-form-effort"
        onChange={(next) => update("model", { modelSelection: next, environmentId })}
      >
        {(picker) => (
          <div className="space-y-1.5">
            <Label id="bot-form-effort" render={<span />}>
              <T>Effort</T>
            </Label>
            {picker}
          </div>
        )}
      </BotEffortField>
    ) : null;

    return (
      <>
        <DialogPanel>
          {/* Fieldsets default to min-width: min-content, which lets the model picker widen the form. */}
          <fieldset disabled={busy} className="min-w-0 space-y-5">
            {nameField}

            <Field label={gt`What's its job, in plain words?`} htmlFor="bot-form-job">
              <Textarea
                ref={jobRef}
                id="bot-form-job"
                rows={3}
                value={values.description}
                placeholder={gt`Keeps my inbox tidy and drafts replies`}
                aria-invalid={shownErrors.has("title-required")}
                onChange={(event) =>
                  setValues((current) => ({ ...current, description: event.target.value }))
                }
                onBlur={() => touch("title")}
              />
              {shownErrors.has("title-required") ? (
                <FieldError>
                  <T>Say what the bot does</T>
                </FieldError>
              ) : null}
            </Field>

            {modelField}
            {effortField}

            <div role="group" aria-labelledby="bot-form-avatar" className="space-y-1.5">
              <Label id="bot-form-avatar" render={<span />}>
                <T>Avatar</T>
              </Label>
              <AvatarPicker
                value={avatar}
                handle={handle ?? ""}
                startingFace={startingFace}
                disabled={busy}
                onChange={setAvatar}
              />
            </div>
          </fieldset>

          {error ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </DialogPanel>

        <DialogFooter>
          {environmentSelect}
          <Button variant="outline" size="sm" disabled={busy} onClick={onCancel}>
            <T>Cancel</T>
          </Button>
          {/* Create stays live: a press with a problem points at the field to fix. */}
          <button
            type="button"
            disabled={busy}
            className={accentButtonClassName(createAccent(face, handle ?? ""))}
            onClick={submit}
          >
            {busy ? <Spinner /> : null}
            {busy ? gt`Creating…` : gt`Create bot`}
          </button>
        </DialogFooter>
      </>
    );
  };

  return environmentId && DefaultModelSource ? (
    <DefaultModelSource environmentId={environmentId}>{renderForm}</DefaultModelSource>
  ) : (
    renderForm(null)
  );
}
