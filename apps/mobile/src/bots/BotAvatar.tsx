import type { BotAvatarColor, BotAvatarShape } from "@t3tools/client-runtime/bots/manifest";
import { useId } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";

import { useControlTheme } from "../components/ui/useControlTheme";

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
}

// The same silhouettes as the web face, so a bot looks the same on every surface.
const FACES: Record<BotAvatarShape, FaceGeometry> = {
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
  },
  pill: {
    d: "M32 7 C40.8 7 48 14.2 48 23 V41 C48 49.8 40.8 57 32 57 C23.2 57 16 49.8 16 41 V23 C16 14.2 23.2 7 32 7Z",
    eyes: { y: 26, gap: 6.8, scale: 0.9 },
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
  },
};

/** Face fill, and whether its eyes are dark (white eyes would drop below 3:1 on it). */
const PALETTE: Record<BotAvatarColor, { readonly fill: string; readonly darkEyes: boolean }> = {
  red: { fill: "#ef4444", darkEyes: false },
  maroon: { fill: "#9f1d35", darkEyes: false },
  orange: { fill: "#f97316", darkEyes: true },
  gold: { fill: "#d9a520", darkEyes: true },
  yellow: { fill: "#facc15", darkEyes: true },
  lime: { fill: "#84cc16", darkEyes: true },
  green: { fill: "#22c55e", darkEyes: true },
  mint: { fill: "#5ee6b0", darkEyes: true },
  teal: { fill: "#0f766e", darkEyes: false },
  cyan: { fill: "#06b6d4", darkEyes: true },
  blue: { fill: "#3b82f6", darkEyes: false },
  navy: { fill: "#1e3a8a", darkEyes: false },
  violet: { fill: "#8b5cf6", darkEyes: false },
  lavender: { fill: "#c4b5fd", darkEyes: true },
  fuchsia: { fill: "#d946ef", darkEyes: false },
  pink: { fill: "#ec4899", darkEyes: false },
  brown: { fill: "#8b5a2b", darkEyes: false },
  black: { fill: "#18181b", darkEyes: false },
  gray: { fill: "#8a8a94", darkEyes: false },
  white: { fill: "#f4f4f5", darkEyes: true },
  // Glass: GlassBody draws the body and its eyes follow the screen, so only the accent shade is here.
  clear: { fill: "#64748b", darkEyes: false },
};

const WHITE = "#ffffff";
const DARK_EYES = "#18181b";
const WORKING_DOT = "#0ea5e9";
const BLADE_EYE = "M-7 -3.6 L7 0.4 C7.4 4.4 4.5 7 0.6 7 C-4 7 -7.5 3.2 -7 -3.6Z";
const EYE_SCALE = 0.68;

/** Clear's see-through body per scheme, as on the web: tint stops (center, mid, rim), bottom shade, edge, eyes. */
const GLASS = {
  light: {
    tint: [
      ["#f0f9ff", 0.12],
      ["#e0f2fe", 0.2],
      ["#7dd3fc", 0.55],
    ],
    floor: ["#082f49", 0.2],
    edge: "rgba(100,116,139,0.55)",
    eyes: DARK_EYES,
  },
  dark: {
    tint: [
      ["#f0f9ff", 0.05],
      ["#e0f2fe", 0.1],
      ["#bae6fd", 0.4],
    ],
    floor: ["#000000", 0.45],
    edge: "rgba(255,255,255,0.45)",
    eyes: WHITE,
  },
} as const;
const SHEEN = ["#67e8f9", "#a5b4fc", "#f9a8d4", "#fde68a"] as const;

/** A see-through glass body (Clear): rim-heavy blue-white tint, iridescent sheen, bottom shade, top-left highlight, thin edge. */
function GlassBody(props: {
  readonly id: string;
  readonly d: string;
  readonly size: number;
  readonly scheme: (typeof GLASS)["light" | "dark"];
}): React.ReactElement {
  const { id, d, size, scheme } = props;
  const [center, mid, rim] = scheme.tint;
  return (
    <>
      <Defs>
        <RadialGradient id={`${id}-glass`} cx="42%" cy="36%" r="75%">
          <Stop offset="0" stopColor={center[0]} stopOpacity={center[1]} />
          <Stop offset="0.62" stopColor={mid[0]} stopOpacity={mid[1]} />
          <Stop offset="1" stopColor={rim[0]} stopOpacity={rim[1]} />
        </RadialGradient>
        <LinearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="1">
          {SHEEN.map((color, index) => (
            <Stop key={color} offset={index / (SHEEN.length - 1)} stopColor={color} />
          ))}
        </LinearGradient>
        <RadialGradient id={`${id}-floor`} cx="50%" cy="100%" r="60%">
          <Stop offset="0" stopColor={scheme.floor[0]} stopOpacity={scheme.floor[1]} />
          <Stop offset="1" stopColor={scheme.floor[0]} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id={`${id}-glint`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={WHITE} stopOpacity={1} />
          <Stop offset="0.55" stopColor={WHITE} stopOpacity={0.9} />
          <Stop offset="1" stopColor={WHITE} stopOpacity={0} />
        </RadialGradient>
        <ClipPath id={`${id}-clip`}>
          <Path d={d} />
        </ClipPath>
      </Defs>
      <Path d={d} fill={`url(#${id}-glass)`} />
      <G clipPath={`url(#${id}-clip)`}>
        <Path d={d} fill={`url(#${id}-floor)`} />
        <Path d={d} fill="none" stroke={`url(#${id}-sheen)`} strokeOpacity={0.5} strokeWidth={4} />
        <Ellipse
          cx={22}
          cy={19}
          rx={7.5}
          ry={4}
          fill={`url(#${id}-glint)`}
          transform="rotate(-35 22 19)"
        />
        {/* Like the web face: the second glint dot only from 32 px, smaller it reads as dirt. */}
        {size >= 32 ? <Circle cx={16.5} cy={27.5} r={1.6} fill={WHITE} fillOpacity={0.8} /> : null}
      </G>
      {/* About 1 px at any size, like the web's non-scaling edge. */}
      <Path d={d} fill="none" stroke={scheme.edge} strokeWidth={64 / size} />
    </>
  );
}

export function BotAvatar(props: {
  readonly shape: BotAvatarShape;
  readonly color: BotAvatarColor;
  readonly size: number;
  readonly working: boolean;
}): React.ReactElement {
  const { colorScheme, colors } = useControlTheme();
  // Gradient ids go into url(#...) references: keep them to plain characters.
  const id = `bot-avatar-${useId().replace(/[^\w-]/g, "")}`;
  const { d, eyes } = FACES[props.shape];
  const { x = 32, y, gap = 7.5, scale = 1 } = eyes;
  const eyeScale = EYE_SCALE * scale;
  const palette = PALETTE[props.color];
  const glass = props.color === "clear" ? GLASS[colorScheme === "dark" ? "dark" : "light"] : null;
  // Black and white faces melt into the surface of the same tone, so they get a thin outline there.
  const edge =
    props.color === "black" && colorScheme === "dark"
      ? "rgba(255,255,255,0.3)"
      : props.color === "white" && colorScheme !== "dark"
        ? "rgba(24,24,27,0.2)"
        : null;
  const dot = Math.max(8, Math.round(props.size * 0.28));
  return (
    <View style={{ width: props.size, height: props.size }}>
      <Svg width={props.size} height={props.size} viewBox="0 0 64 64">
        {glass ? (
          <GlassBody id={id} d={d} size={props.size} scheme={glass} />
        ) : (
          <>
            <Path d={d} fill={palette.fill} />
            {edge ? <Path d={d} fill="none" stroke={edge} strokeWidth={1.5} /> : null}
          </>
        )}
        <G fill={glass ? glass.eyes : palette.darkEyes ? DARK_EYES : WHITE}>
          <Path
            d={BLADE_EYE}
            transform={`translate(${x - gap} ${y}) scale(${eyeScale} ${eyeScale})`}
          />
          <Path
            d={BLADE_EYE}
            transform={`translate(${x + gap} ${y}) scale(${-eyeScale} ${eyeScale})`}
          />
        </G>
      </Svg>
      {props.working ? (
        <View
          style={{
            position: "absolute",
            right: -1,
            bottom: -1,
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            borderWidth: 2,
            borderColor: colors["--color-screen"],
            backgroundColor: WORKING_DOT,
          }}
        />
      ) : null}
    </View>
  );
}
