import * as Hash from "effect/Hash";
import { type ReactElement, useEffect, useId, useRef } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import type { BotAvatarColor, BotAvatarShape } from "../botManifest";
import { BOT_PALETTE_CLASSES, type BotPaletteEntry } from "./botPaletteClasses";

export type BotAvatarFaceShape = BotAvatarShape;
export type BotAvatarFaceColor = BotAvatarColor;

export interface BotAvatarFaceProps {
  readonly shape: BotAvatarFaceShape;
  readonly color: BotAvatarFaceColor;
  /** Rendered width and height in px. Default 28. */
  readonly size?: number;
  /** The face pulses slowly while true. Default false. */
  readonly working?: boolean;
  /** Accessible name; when omitted the svg is aria-hidden. */
  readonly label?: string;
  /** Sets this face's blink rhythm apart from faces with the same shape and color, e.g. a bot handle. */
  readonly seed?: string;
  readonly className?: string;
}

const BLINK_KEYFRAMES = [
  { transform: "scaleY(1)" },
  { transform: "scaleY(0)" },
  { transform: "scaleY(1)" },
];
const BLINK_MS = 150;

/** Delays before the first blink, then alternately between the two blinks of each cycle. */
function blinkDelays(
  shape: BotAvatarFaceShape,
  color: BotAvatarFaceColor,
  seed: string | undefined,
) {
  const key = seed === undefined ? `${shape}/${color}` : `${shape}/${color}/${seed}`;
  const hash = Hash.string(key) >>> 0;
  const cycleMs = 7000 + (hash % 4001);
  const first = 1000 + (hash % 2300);
  const gap = 1700 + (hash % 1200);
  return [first, gap, cycleMs - gap] as const;
}

// Blinks run on timers so an idle face has no running animation between blinks.
function animateFace(svg: SVGSVGElement | null, delays: readonly [number, number, number]) {
  if (!svg) return;
  const eyes = svg.querySelector<SVGGElement>("[data-bot-avatar-eyes]");
  const stopObserving = observeVisibleAnimation(svg);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (step: number) => {
    const delay = step === 0 ? delays[0] : step % 2 === 1 ? delays[1] : delays[2];
    timer = setTimeout(() => {
      eyes?.animate(BLINK_KEYFRAMES, BLINK_MS);
      schedule(step + 1);
    }, delay);
  };
  const sync = () => {
    const running = svg.style.getPropertyValue("--visible-animation-state") === "running";
    // SMIL has its own clock and does not honor CSS animation-play-state.
    if (running) svg.unpauseAnimations();
    else svg.pauseAnimations();
    if (running === (timer !== undefined)) return;
    clearTimeout(timer);
    timer = undefined;
    if (running) schedule(0);
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(svg, { attributes: true, attributeFilter: ["style"] });
  return () => {
    observer.disconnect();
    clearTimeout(timer);
    stopObserving?.();
  };
}

interface FaceGeometry {
  /** Silhouette on the 64-unit grid. */
  readonly d: string;
  /** Eye placement: center x, eye line y, half the distance between the eyes, and eye scale. */
  readonly eyes: {
    readonly x?: number;
    readonly y: number;
    readonly gap?: number;
    readonly scale?: number;
  };
  /**
   * Where the glass (Clear) highlight sits, for shapes whose top-left corner is not on the body.
   * These shapes skip the small second glint, which would land on an eye.
   */
  readonly glint?: Glint;
}

interface Glint {
  readonly x: number;
  readonly y: number;
  /** Tilt of the highlight in degrees. */
  readonly angle: number;
  /** The small second glint below the highlight. */
  readonly dot?: boolean;
}

const GLINT: Glint = { x: 22, y: 19, angle: -35, dot: true };
/** Under this size the second glint is a speck that reads as dirt. */
const GLINT_DOT_MIN_PX = 32;

const FACES: Record<BotAvatarFaceShape, FaceGeometry> = {
  circle: { d: "M32 10 A22 22 0 1 1 31.99 10Z", eyes: { y: 31 } },
  squircle: {
    d: "M32 10 C50 10 54 14 54 32 C54 50 50 54 32 54 C14 54 10 50 10 32 C10 14 14 10 32 10Z",
    eyes: { y: 31 },
  },
  hexagon: {
    d: "M28 8.3 C30.5 6.9 33.5 6.9 36 8.3 L50.5 16.7 C53 18.1 54.5 20.8 54.5 23.6 V40.4 C54.5 43.2 53 45.9 50.5 47.3 L36 55.7 C33.5 57.1 30.5 57.1 28 55.7 L13.5 47.3 C11 45.9 9.5 43.2 9.5 40.4 V23.6 C9.5 20.8 11 18.1 13.5 16.7Z",
    eyes: { y: 32 },
  },
  diamond: {
    d: "M27.4 8.6 C30 6 34 6 36.6 8.6 L55.4 27.4 C58 30 58 34 55.4 36.6 L36.6 55.4 C34 58 30 58 27.4 55.4 L8.6 36.6 C6 34 6 30 8.6 27.4Z",
    eyes: { y: 32 },
  },
  blob: {
    d: "M22 10 C31 10 33 18 40 18 C49 18 56 23 56 34 C56 47 46 55 33 55 C18 55 8 46 8 31 C8 18 13 10 22 10Z",
    eyes: { y: 35 },
  },
  triangle: {
    d: "M27.7 12.5 C29.6 9.2 34.4 9.2 36.3 12.5 L55.4 45.5 C57.3 48.8 54.9 53 51.1 53 H12.9 C9.1 53 6.7 48.8 8.6 45.5Z",
    eyes: { y: 40 },
    glint: { x: 26.5, y: 25, angle: -60 },
  },
  pill: {
    d: "M32 7 C40.8 7 48 14.2 48 23 V41 C48 49.8 40.8 57 32 57 C23.2 57 16 49.8 16 41 V23 C16 14.2 23.2 7 32 7Z",
    eyes: { y: 26, gap: 6.8, scale: 0.9 },
    glint: { x: 25, y: 16.5, angle: -45 },
  },
  drop: {
    d: "M32 7 C39 16 52 25 52 38 C52 49 43 57 32 57 C21 57 12 49 12 38 C12 25 25 16 32 7Z",
    eyes: { y: 39 },
  },
  cloud: {
    d: "M19 50 C11.3 50 6 44.7 6 38 C6 31.8 10.7 27 16.6 26.4 C18 18 24.6 12 33 12 C41.2 12 47.6 17.6 49 25.6 C54.6 26.8 58 31.6 58 37.6 C58 44.5 52.8 50 46 50Z",
    eyes: { y: 35 },
  },
  arch: {
    d: "M10 32 C10 19.8 19.8 10 32 10 C44.2 10 54 19.8 54 32 V50 C54 52.2 52.2 54 50 54 H14 C11.8 54 10 52.2 10 50Z",
    eyes: { y: 32 },
  },
  shield: {
    d: "M32 6 L52 13 C53.2 13.4 54 14.6 54 15.9 V30 C54 44 44 53.5 32 58 C20 53.5 10 44 10 30 V15.9 C10 14.6 10.8 13.4 12 13Z",
    eyes: { y: 30 },
  },
  bubble: {
    d: "M32 9 C46 9 56 17.5 56 29 C56 40.5 46 49 32 49 C29.5 49 27 48.7 24.7 48.1 L14 55 L16.3 44.6 C11 40.9 8 35.3 8 29 C8 17.5 18 9 32 9Z",
    eyes: { y: 29 },
  },
  play: {
    d: "M18 13.5 C18 10.4 21.4 8.5 24 10.1 L52 27.4 C54.6 29 54.6 33 52 34.6 L24 51.9 C21.4 53.5 18 51.6 18 48.5Z",
    eyes: { x: 30, y: 31, gap: 6, scale: 0.75 },
    glint: { x: 25.5, y: 20, angle: 32 },
  },
};

/**
 * A see-through glass body (Clear): a faint blue-white tint that thickens toward the rim, an
 * iridescent sheen and a bright rim light inside the edge, a soft shadow along the bottom, a bright
 * top-left highlight and a thin 1 px edge, so it reads as a soap bubble or glass ball on light and
 * dark pages alike. Its colors live in the palette entry's `glass` classes.
 */
function GlassBody({
  id,
  d,
  glint,
  glass,
}: {
  readonly id: string;
  readonly d: string;
  readonly glint: Glint;
  readonly glass: NonNullable<BotPaletteEntry["glass"]>;
}): ReactElement {
  const [center, mid, rim] = glass.tintClassNames;
  return (
    <>
      <defs>
        <radialGradient id={`${id}-glass`} cx=".42" cy=".36" r=".75">
          <stop offset="0" stopColor="currentColor" className={center} />
          <stop offset=".62" stopColor="currentColor" className={mid} />
          <stop offset="1" stopColor="currentColor" className={rim} />
        </radialGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="1">
          {glass.sheenClassNames.map((className, index) => (
            <stop
              key={className}
              offset={index / (glass.sheenClassNames.length - 1)}
              stopColor="currentColor"
              className={className}
            />
          ))}
        </linearGradient>
        <radialGradient id={`${id}-floor`} cx=".5" cy="1" r=".6">
          <stop offset="0" stopColor="currentColor" className={glass.floorClassName} />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-glint`} className="text-white">
          <stop offset="0" stopColor="currentColor" stopOpacity="1" />
          <stop offset=".55" stopColor="currentColor" stopOpacity=".9" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path data-bot-avatar-body="" data-bot-avatar-glass="" d={d} fill={`url(#${id}-glass)`} />
      <g clipPath={`url(#${id}-clip)`}>
        <path d={d} fill={`url(#${id}-floor)`} />
        <path
          d={d}
          fill="none"
          stroke={`url(#${id}-sheen)`}
          strokeWidth="4"
          className={glass.sheenStrokeClassName}
        />
        <path
          d={d}
          fill="none"
          className="stroke-white"
          strokeOpacity=".75"
          strokeWidth="1.4"
          transform="translate(-1.3 -1.8)"
        />
        <ellipse
          cx={glint.x}
          cy={glint.y}
          rx="7.5"
          ry="4"
          fill={`url(#${id}-glint)`}
          transform={`rotate(${glint.angle} ${glint.x} ${glint.y})`}
        />
        {glint.dot && (
          <circle
            cx={glint.x - 5.5}
            cy={glint.y + 8.5}
            r="1.6"
            className="fill-white"
            fillOpacity=".8"
          />
        )}
      </g>
      <path
        data-bot-avatar-edge=""
        d={d}
        fill="none"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
        className={glass.edgeClassName}
      />
    </>
  );
}

const BLADE_EYE = "M-7 -3.6 L7 0.4 C7.4 4.4 4.5 7 0.6 7 C-4 7 -7.5 3.2 -7 -3.6Z";
const EYE_SCALE = 0.68;
/** Below 24 px the eyes grow to at least this scale, so the smallest faces don't read as specks. */
const SMALL_FACE_PX = 24;
const SMALL_EYE_SCALE = 0.8;
/** In blade units, before the eye scale: about 0.4 px at 20 px. */
const SMALL_EYE_STROKE = 1.6;
const EASE = "0.42 0 0.58 1";

export function BotAvatarFace({
  shape,
  color,
  size = 28,
  working = false,
  label,
  seed,
  className,
}: BotAvatarFaceProps): ReactElement {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [first, gap, rest] = blinkDelays(shape, color, seed);
  const svgRef = useRef<SVGSVGElement>(null);
  // Keyed on the delays alone, so a rerender for any other prop leaves the running blink timer be.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs the SVG's blink timer while mounted
  useEffect(() => {
    if (reducedMotion) return;
    return animateFace(svgRef.current, [first, gap, rest]);
  }, [reducedMotion, first, gap, rest]);
  const id = useId();
  const { d, eyes, glint = GLINT } = FACES[shape];
  const { x = 32, y, gap: eyeGap = 7.5, scale = 1 } = eyes;
  const small = size < SMALL_FACE_PX;
  const eyeScale = small ? Math.max(EYE_SCALE * scale * 1.2, SMALL_EYE_SCALE) : EYE_SCALE * scale;
  // The blade is 14 units wide: keep the bumped eyes apart without pushing them off the body.
  const spread = small ? Math.max(eyeGap, 7 * eyeScale + 0.6) : eyeGap;
  const palette = BOT_PALETTE_CLASSES[color];
  // Under 24 px the gloss lifts a dark body to the eyes' gray antialiased edges; drop it and thicken them.
  const crispEyes = small && palette.smallEyeStrokeClassName !== undefined;
  // The eyes' top edge in face units (the blade reaches 3.6 above its line, the stroke a little more).
  const eyeTop = y - 4.4 * eyeScale;
  return (
    <svg
      ref={svgRef}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      overflow="visible"
      className={className}
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      data-bot-avatar-shape={shape}
      data-bot-avatar-color={color}
      data-bot-avatar-working={working || undefined}
    >
      <defs>
        <radialGradient id={`${id}-light`} className="text-white" cx=".36" cy=".3" r=".85">
          <stop offset="0" stopColor="currentColor" stopOpacity=".32" />
          <stop offset=".5" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-shade`} className="text-black" cx=".36" cy=".3" r=".85">
          <stop offset=".5" stopColor="currentColor" stopOpacity="0" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".35" />
        </radialGradient>
        {crispEyes && (
          // The gloss's place on a crisp-eyed face: a faint top light that fades out above the eyes.
          <linearGradient
            id={`${id}-top`}
            className="text-white"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="6"
            x2="0"
            y2={eyeTop - 2}
          >
            <stop offset="0" stopColor="currentColor" stopOpacity=".22" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        )}
        <radialGradient id={`${id}-spec`} className="text-white">
          <stop offset="0" stopColor="currentColor" stopOpacity=".5" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <path d={d} />
        </clipPath>
        <filter
          id={`${id}-drop`}
          className="text-black"
          x="-30%"
          y="-30%"
          width="160%"
          height="170%"
        >
          <feDropShadow
            dx="0"
            dy="2"
            stdDeviation="1.8"
            floodColor="currentColor"
            floodOpacity=".2"
          />
        </filter>
      </defs>
      <g filter={`url(#${id}-drop)`}>
        <g transform="translate(32 32)">
          <g>
            {working && !reducedMotion && (
              <animateTransform
                attributeName="transform"
                type="scale"
                values="1; 0.9; 1"
                keyTimes="0; 0.5; 1"
                keySplines={`${EASE}; ${EASE}`}
                calcMode="spline"
                dur="1.4s"
                repeatCount="indefinite"
              />
            )}
            <g transform="translate(-32 -32)">
              {palette.glass ? (
                <GlassBody
                  id={id}
                  d={d}
                  glass={palette.glass}
                  glint={size < GLINT_DOT_MIN_PX ? { ...glint, dot: false } : glint}
                />
              ) : (
                <>
                  <path data-bot-avatar-body="" className={palette.fillClassName} d={d} />
                  {crispEyes ? (
                    <path data-bot-avatar-top-light="" d={d} fill={`url(#${id}-top)`} />
                  ) : (
                    <path d={d} fill={`url(#${id}-light)`} />
                  )}
                  <path d={d} fill={`url(#${id}-shade)`} />
                  <g clipPath={`url(#${id}-clip)`}>
                    <path
                      d={d}
                      fill="none"
                      className="stroke-white"
                      strokeOpacity=".2"
                      strokeWidth="2"
                      transform="translate(.8 1.1)"
                    />
                    <ellipse
                      cx="22"
                      cy="17"
                      rx="9"
                      ry="5"
                      fill={`url(#${id}-spec)`}
                      transform="rotate(-28 22 17)"
                    />
                  </g>
                  {palette.edgeClassName && (
                    <path
                      data-bot-avatar-edge=""
                      d={d}
                      fill="none"
                      strokeWidth="1.5"
                      className={palette.edgeClassName}
                    />
                  )}
                </>
              )}
              <g clipPath={crispEyes ? `url(#${id}-clip)` : undefined}>
                <g
                  data-bot-avatar-eyes=""
                  className={cn(
                    "origin-center [transform-box:fill-box]",
                    palette.eyeClassName,
                    crispEyes && palette.smallEyeStrokeClassName,
                  )}
                  strokeWidth={crispEyes ? SMALL_EYE_STROKE : undefined}
                  strokeLinejoin={crispEyes ? "round" : undefined}
                >
                  <path
                    d={BLADE_EYE}
                    transform={`translate(${x - spread} ${y}) scale(${eyeScale} ${eyeScale})`}
                  />
                  <path
                    d={BLADE_EYE}
                    transform={`translate(${x + spread} ${y}) scale(${-eyeScale} ${eyeScale})`}
                  />
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
