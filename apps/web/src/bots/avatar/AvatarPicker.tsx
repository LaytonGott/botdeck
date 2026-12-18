import { msg, T, useGT, useMessages } from "gt-react";
import { useId, type FocusEvent } from "react";

import { Button } from "~/components/ui/button";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import type { BotAvatarColor, BotAvatarShape, BotAvatarSpec } from "../botManifest";
import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES, avatarFromHandle } from "./botAvatar.logic";
import { BotAvatarFace, type BotAvatarFaceColor } from "./BotAvatarFace";
import { BOT_PALETTE_CLASSES } from "./botPaletteClasses";

const SHAPE_LABELS: Record<BotAvatarShape, string> = {
  circle: msg("Circle"),
  squircle: msg("Rounded square"),
  hexagon: msg("Hexagon"),
  diamond: msg("Diamond"),
  blob: msg("Blob"),
  triangle: msg("Triangle"),
  pill: msg("Pill"),
  drop: msg("Drop"),
  cloud: msg("Cloud"),
  arch: msg("Arch"),
  shield: msg("Shield"),
  bubble: msg("Speech bubble"),
  play: msg("Play"),
};

const COLOR_LABELS: Record<BotAvatarColor, string> = {
  red: msg("Red"),
  maroon: msg("Maroon"),
  orange: msg("Orange"),
  gold: msg("Gold"),
  yellow: msg("Yellow"),
  lime: msg("Lime"),
  green: msg("Green"),
  mint: msg("Mint"),
  teal: msg("Teal"),
  cyan: msg("Cyan"),
  blue: msg("Blue"),
  navy: msg("Navy"),
  violet: msg("Purple"),
  lavender: msg("Lavender"),
  fuchsia: msg("Magenta"),
  pink: msg("Pink"),
  brown: msg("Brown"),
  black: msg("Black"),
  gray: msg("Gray"),
  white: msg("White"),
  clear: msg("Clear"),
};

// Shapes and colors share one 8-column grid that spans the card, so both rows line up.
/** Eight to a row (seven 2 px gaps), with a short last row centered under the full ones. */
const PICKER_GRID = "flex w-full flex-wrap justify-center *:w-[calc((100%-0.875rem)/8)]";

export interface AvatarPickerProps {
  /** The face picked here, or null while the bot keeps its starting face. */
  readonly value: BotAvatarSpec | null;
  readonly handle: string;
  readonly onChange: (next: BotAvatarSpec | null) => void;
  /** A new bot's random starting face; without one the starting face is made from the handle. */
  readonly startingFace?: BotAvatarSpec;
  readonly bare?: boolean;
  readonly disabled?: boolean;
}

// A ToggleGroup's arrow keys only move focus and its Tab stop starts on the first item.
// Keyboard focus from a sibling selects, so arrows move the pick; keyboard entry from outside
// moves on to the pressed item without changing the pick. Pointer presses pick on click, so a
// press dragged away before release changes nothing.
function radioFocus(select: () => void) {
  return (event: FocusEvent<HTMLButtonElement>) => {
    const item = event.currentTarget;
    if (!item.matches(":focus-visible")) return;
    const group = item.parentElement;
    const from = event.relatedTarget;
    if (from instanceof Node && group?.contains(from)) return select();
    const pressed = group?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // After the composite records this item, so its highlight follows the pressed one.
    if (pressed && pressed !== item) queueMicrotask(() => pressed.focus());
  };
}

export function AvatarPicker({
  value,
  handle,
  onChange,
  startingFace,
  bare = false,
  disabled = false,
}: AvatarPickerProps) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const effective = value ?? startingFace ?? avatarFromHandle(handle);
  // BOT_PALETTE_CLASSES covers every manifest color; the face's prop type lists fewer.
  const faceColor = effective.color as BotAvatarFaceColor;
  const pick = (next: BotAvatarSpec) => {
    if (next.shape !== effective.shape || next.color !== effective.color) onChange(next);
  };
  // Pressing the already-pressed option empties the group; that press picks the face it shows,
  // so the preview stops reading as random or default once the user has chosen.
  const keepShown = () => {
    if (value === null) onChange(effective);
  };

  return (
    <div
      className={cn("flex min-w-0 flex-col gap-4", !bare && "rounded-xl border border-border p-3")}
    >
      <div className="flex min-w-0 items-center gap-3">
        <BotAvatarFace
          shape={effective.shape}
          color={faceColor}
          size={48}
          label={gt`Avatar preview`}
          className="shrink-0"
        />
        <p className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
          {value !== null ? (
            <T>Custom face</T>
          ) : startingFace ? (
            <T>Random face</T>
          ) : (
            <T>Default face</T>
          )}
        </p>
        {value !== null ? (
          <Button
            variant="ghost-muted"
            size="xs"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            <T>Reset</T>
          </Button>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-1.5">
        <span id={`${id}-shape`} className="text-muted-foreground text-xs">
          <T>Shape</T>
        </span>
        <ToggleGroup
          variant="default"
          size="sm"
          aria-labelledby={`${id}-shape`}
          className={PICKER_GRID}
          disabled={disabled}
          value={[effective.shape]}
          onValueChange={(values) => {
            const shape = BOT_AVATAR_SHAPES.find((candidate) => candidate === values[0]);
            if (shape) pick({ shape, color: effective.color });
            else keepShown();
          }}
        >
          {BOT_AVATAR_SHAPES.map((shape) => (
            <Toggle
              key={shape}
              value={shape}
              aria-label={m(SHAPE_LABELS[shape])}
              onFocus={radioFocus(() => pick({ shape, color: effective.color }))}
            >
              <BotAvatarFace
                shape={shape}
                color={faceColor}
                size={24}
                className="size-6 opacity-100"
              />
            </Toggle>
          ))}
        </ToggleGroup>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5">
        <span id={`${id}-color`} className="text-muted-foreground text-xs">
          <T>Color</T>
        </span>
        <ToggleGroup
          variant="default"
          size="sm"
          aria-labelledby={`${id}-color`}
          className={PICKER_GRID}
          disabled={disabled}
          value={[effective.color]}
          onValueChange={(values) => {
            const color = BOT_AVATAR_COLORS.find((candidate) => candidate === values[0]);
            if (color) pick({ shape: effective.shape, color });
            else keepShown();
          }}
        >
          {BOT_AVATAR_COLORS.map((color) => (
            <Toggle
              key={color}
              value={color}
              aria-label={m(COLOR_LABELS[color])}
              onFocus={radioFocus(() => pick({ shape: effective.shape, color }))}
            >
              <span
                className={cn(
                  "size-5 rounded-full inset-ring inset-ring-black/10 dark:inset-ring-white/25",
                  BOT_PALETTE_CLASSES[color].glass?.swatchClassName ??
                    BOT_PALETTE_CLASSES[color].swatchClassName,
                )}
              />
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
    </div>
  );
}
