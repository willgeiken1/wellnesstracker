import { useEffect } from "react";
import Animated, { type SharedValue, Easing, cancelAnimation, interpolate, useAnimatedProps, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { Circle, G, Path } from "react-native-svg";
import type { Intensity, Motion, RingLook } from "@/design/looks";
import { useSweep, useSweepValue } from "./use-sweep";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const BREATH = { duration: 900, easing: Easing.inOut(Easing.sin) };
/** The drop at the end of a liquid ring. It breathes only when motion is lively, on the UI thread: a loop that never ends
 * would otherwise ask JavaScript for every frame for as long as the ring is on screen. */
function Drop({ cx, cy, r, color, pulse }: { cx: number; cy: number; r: number; color: string; pulse: number }) {
  const beat = useSharedValue(0);
  useEffect(() => {
    if (!pulse) return;
    beat.value = withRepeat(withSequence(withTiming(1, BREATH), withTiming(0, BREATH)), -1);
    return () => { cancelAnimation(beat); beat.value = 0; };
  }, [beat, pulse]);
  const small = r * (1 - 0.06 * pulse), large = r * (1 + 0.08 * pulse);
  const breathing = useAnimatedProps(() => ({ r: interpolate(beat.value, [0, 1], [small, large]) }));
  if (!pulse) return <Circle testID="ring-drop" cx={cx} cy={cy} r={r} fill={color} />;
  return <AnimatedCircle testID="ring-drop-pulsing" cx={cx} cy={cy} r={small} animatedProps={breathing} fill={color} />;
}

const TOP = -Math.PI / 2;
const point = (cx: number, cy: number, r: number, angle: number) => { "worklet"; return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const; };
/** Clockwise arc from 12 o'clock covering `progress` (0 to 1) of the circle. */
export function arcPath(cx: number, cy: number, r: number, progress: number) {
  "worklet";
  const v = Math.min(Math.max(progress, 0), 0.9999);
  const [x, y] = point(cx, cy, r, TOP + v * Math.PI * 2);
  return `M${cx.toFixed(2)} ${(cy - r).toFixed(2)} A${r} ${r} 0 ${v > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
}

type Props = {
  look: RingLook; cx: number; cy: number; r: number; width: number;
  /** 0 to 1. */ progress: number;
  color: string; track: string;
  /** Text colour of the theme; glass uses it for the tube. */ ink: string;
  dark: boolean;
  /** Estimated values draw dashed in every look, so an estimate never reads as measured. */ dashed?: boolean;
  /** Contour's two echo lines sit inside the ring. Turn them off when other rings are nested there. */ echoes?: boolean;
  /** What plays, after Reduce Motion is applied. Off unless the caller passes the theme's `ringMotion`. */ motion?: Motion;
  /** 1 subtle, 2 medium, 3 full: scales the liquid swell, the glass glow and the lively bounce. */ intensity?: Intensity;
  testID?: string;
};
const STRENGTH = { 1: 0.6, 2: 1, 3: 1.45 } as const;

/** Where a swept arc reads its shape on the UI thread: hidden while it has nothing to show, so a ring that appears starts empty. */
export function sweptArcProps(cx: number, cy: number, r: number, swept: number, scale = 1) {
  "worklet";
  const part = Math.min(Math.max(swept, 0), 1) * scale;
  return { d: arcPath(cx, cy, r, Math.max(part, 0)), opacity: part > 0 ? 1 : 0 };
}

type ArcProps = { sweep: SharedValue<number>; cx: number; cy: number; r: number; scale: number; color: string; strokeWidth: number;
  cap: "butt" | "round"; dash?: string; extra: object };
/** One arc of a sweeping ring. Its shape follows the sweep on the UI thread, so React draws it once, not once a frame. */
function SweptArc({ sweep, cx, cy, r, scale, color, strokeWidth, cap, dash, extra }: ArcProps) {
  const shape = useAnimatedProps(() => sweptArcProps(cx, cy, r, sweep.value, scale));
  return <AnimatedPath testID="ring-arc-swept" animatedProps={shape} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap={cap}
    strokeDasharray={dash} {...extra} />;
}

/**
 * One progress ring, drawn inside an <Svg>. Three looks share the geometry:
 * contour (flat arc with two faint echo lines), liquid (a swelling arc with a sheen and a drop at its end)
 * and glass (a clear tube with rim lights and a thinner glowing arc). With motion on, the arc sweeps to its value
 * and, when lively, runs a little past it and the liquid drop breathes. Contour and glass sweep on the UI thread; the
 * liquid look's swells change in number as it fills, so it sweeps in React.
 */
export function RingArc(props: Props) {
  return props.look === "liquid" ? <LiquidRing {...props} /> : <SweptRing {...props} />;
}

function SweptRing({ look, cx, cy, r, width, progress, color, track, ink, dark, dashed = false, echoes = true, motion = "basic", intensity = 2, testID }: Props) {
  const target = Math.min(Math.max(progress, 0), 1);
  const sweep = useSweepValue(target, motion, intensity);
  const k = STRENGTH[intensity];
  const wide = width >= 10;
  const roomy = r >= 40;
  const cap = dashed ? "butt" : "round";
  const dash = dashed ? "4 5" : undefined;
  const arc = (radius: number, strokeWidth: number, scale = 1, extra: object = {}) => motion !== "basic"
    ? <SweptArc sweep={sweep} cx={cx} cy={cy} r={radius} scale={scale} color={color} strokeWidth={strokeWidth} cap={cap} dash={dash} extra={extra} />
    : target * scale > 0
      ? <Path d={arcPath(cx, cy, radius, target * scale)} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap={cap} strokeDasharray={dash} {...extra} />
      : null;
  if (look === "glass") {
    return <G testID={testID} id="ring-look-glass">
      <Circle cx={cx} cy={cy} r={r} fill="none" stroke={ink} strokeOpacity={dark ? 0.08 : 0.06} strokeWidth={width + (wide ? 7 : 3)} />
      {wide && <Circle cx={cx} cy={cy} r={r + width / 2 + 3.5} fill="none" stroke="#FFFFFF" strokeOpacity={dark ? 0.28 : 0.7} strokeWidth={1} />}
      {wide && <Circle cx={cx} cy={cy} r={r - width / 2 - 3.5} fill="none" stroke="#FFFFFF" strokeOpacity={dark ? 0.16 : 0.55} strokeWidth={1} />}
      {arc(r, width * 1.25, 1, { strokeOpacity: Math.min(0.22 * k, 0.4) })}
      {arc(r, width * 0.62)}
      {wide && <Path d={arcPath(cx, cy, r + width * 0.5, 0.32)} fill="none" stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={1.6}
        strokeLinecap="round" transform={`rotate(-40 ${cx} ${cy})`} />}
    </G>;
  }
  return <G testID={testID} id="ring-look-contour">
    <Circle cx={cx} cy={cy} r={r} fill="none" stroke={track} strokeWidth={width} />
    {arc(r, width)}
    {wide && roomy && echoes && !dashed && arc(r - width * 1.15, 1.2, 1, { strokeOpacity: 0.35 })}
    {wide && roomy && echoes && !dashed && arc(r - width * 1.75, 1, 0.85, { strokeOpacity: 0.18 })}
  </G>;
}

function LiquidRing({ cx, cy, r, width, progress, color, track, dashed = false, motion = "basic", intensity = 2, testID }: Props) {
  const swept = useSweep(Math.min(Math.max(progress, 0), 1), motion, intensity);
  const v = Math.min(Math.max(swept, 0), 1);
  const k = STRENGTH[intensity];
  const wide = width >= 10;
  const cap = dashed ? "butt" : "round";
  const dash = dashed ? "4 5" : undefined;
  const arc = (radius: number, strokeWidth: number) => v > 0
    ? <Path d={arcPath(cx, cy, radius, v)} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap={cap} strokeDasharray={dash} />
    : null;
  // Swells along the arc stand in for the prototype's displacement filter, which react-native-svg cannot draw.
  const swells = wide && !dashed && v > 0.03
    ? Array.from({ length: Math.floor(v * 90) }, (_, i) => {
      const [x, y] = point(cx, cy, r + Math.sin(i * 0.47) * width * 0.06 * k, TOP + ((i + 0.5) / 90) * Math.PI * 2);
      return <Circle key={i} cx={x} cy={y} r={(width / 2) * (1.04 + 0.12 * k * Math.sin(i * 0.31 + 1))} fill={color} />;
    })
    : null;
  const [ex, ey] = point(cx, cy, r, TOP + Math.min(v, 0.9999) * Math.PI * 2);
  return <G testID={testID} id="ring-look-liquid">
    <Circle cx={cx} cy={cy} r={r} fill="none" stroke={track} strokeOpacity={0.7} strokeWidth={width} />
    {arc(r, width * 1.05)}
    {swells}
    {wide && !dashed && v > 0 && <Path d={arcPath(cx, cy, r - width * 0.18, v * 0.92)} fill="none" stroke="#FFFFFF" strokeOpacity={0.28}
      strokeWidth={width * 0.22} strokeLinecap="round" />}
    {!dashed && v > 0.03 && <Drop cx={ex} cy={ey} r={width * 0.62} color={color} pulse={motion === "lively" ? intensity : 0} />}
  </G>;
}
