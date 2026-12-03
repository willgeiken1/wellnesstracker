import { useMemo } from 'react';
import { Easing, runOnJS, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';

/**
 * The day pager (mockup v24, s9.js "day pager", Slide). Each day's curtains sit on a strip of days; the globe and sky stay still
 * while the days' curtains move across them like pages, a day sitting 62% of the hero's width to the side and fading as it goes
 * (later days to the right). The strip follows the finger 1:1, and a critically damped spring (no overshoot) carries it on from
 * the finger's speed when you let go, so a swipe, a tap on the week and a quick run of taps are one continuous motion.
 *
 * The strip's places are virtual: a day change always moves it one place toward the side the day went, whichever day it lands
 * on, so a jump across the week is one page, not several. Three layers at most: the day, and the days either side. Everything
 * here runs on the UI thread; the canvas draws each day's curtains once into a picture and only moves and fades it.
 */
export const PAGER = { side: 0.62, omega: 15, words: 0.6, wordsMin: 0.3, glide: 1.6, swap: 260 } as const;

/**
 * A day on the strip. `was` is the day that sat on this place while it was still in view when a new day took it (a quick tap back
 * the other way, before the strip settles): the two cross-fade there over `PAGER.swap` ms instead of the curtains changing at once.
 */
export interface StripLayer { v: number; day: number; was?: number }
/** `vsel` is the selected day's place on the strip and `day` the day that sits there. */
export interface Strip { vsel: number; day: number; layers: StripLayer[] }
export interface Pager {
  /** The strip's position, continuous: the selected day is in the middle when it equals `strip.vsel`. */
  vc: SharedValue<number>;
  strip: SharedValue<Strip>;
  /** Where the strip stood against the selected day when a drag began (a drag can catch it mid spring). */
  off: SharedValue<number>;
  /** How far the latest cross-fade on the strip has gone, 0 to 1 (see `StripLayer.was`). */
  swap: SharedValue<number>;
}

/** A spring with no bounce: omega 15, as the mockup's exact step. It settles when it is within about 0.0015 of a place. */
const SPRING = { mass: 1, stiffness: PAGER.omega * PAGER.omega, damping: 2 * PAGER.omega, energyThreshold: 2e-6 } as const;

/** Writes a shared value (the compiler lint can't see that these are meant to be written). */
export function put<T>(sv: SharedValue<T>, v: T) { 'worklet'; sv.value = v; }

const c01 = (x: number) => { 'worklet'; return x < 0 ? 0 : x > 1 ? 1 : x; };

/** A day `d` places from the middle (Slide): its opacity. */
export function pagerFade(d: number) {
  'worklet';
  return Math.pow(c01(1 - Math.abs(d)), 1.25);
}

/** The words during a drag (Slide): they move 60% of the way with the finger and fade to 30% at most. */
export function slideLean(ex: number) {
  'worklet';
  return { x: ex * PAGER.words, opacity: Math.max(PAGER.wordsMin, 1 - Math.abs(ex) / 180) };
}

/** The strip at rest on `day`. */
export const restStrip = (day: number): Strip => ({ vsel: 0, day, layers: [{ v: 0, day }] });

/**
 * The strip with `day` sitting at place `v`: a free layer if there is one, else the one farthest from where the strip stands
 * (`at`). A day that takes a place still in view keeps the one it replaces as `was`, to cross-fade from; `t` is how far the last
 * cross-fade has gone, so a place taken again mid-fade fades from whichever day showed more, and older fades end where they are.
 */
export function layerFor(s: Strip, at: number, v: number, day: number, t = 1): Strip {
  'worklet';
  let i = -1;
  for (let k = 0; k < s.layers.length; k++) if (s.layers[k].v === v) i = k;
  if (i >= 0 && s.layers[i].day === day) return s;
  const layers = s.layers.slice();
  if (i < 0 && layers.length < 3) layers.push({ v, day });
  else {
    if (i < 0) { i = 0; for (let k = 1; k < layers.length; k++) if (Math.abs(layers[k].v - at) > Math.abs(layers[i].v - at)) i = k; }
    const old = layers[i];
    if (Math.abs(old.v - at) < 1 && old.v === v) {
      const was = old.was !== undefined && t < 0.5 ? old.was : old.day;
      for (let k = 0; k < layers.length; k++) if (k !== i && layers[k].was !== undefined) layers[k] = { v: layers[k].v, day: layers[k].day };
      layers[i] = { v, day, was };
    } else layers[i] = { v, day };
  }
  return { vsel: s.vsel, day: s.day, layers };
}

/** Starts the cross-fade when `n` (from `layerFor` on `s`) put a new day on a place in view. */
function swapIn(p: Pager, s: Strip, n: Strip) {
  'worklet';
  if (n === s) return;
  for (const l of n.layers) if (l.was !== undefined && !s.layers.includes(l)) {
    p.swap.value = 0;
    p.swap.value = withTiming(1, { duration: PAGER.swap, easing: Easing.inOut(Easing.cubic) });
    return;
  }
}

/** Puts the strip at rest on `day` at once (Reduce Motion, a change within the day, the opening build). */
export function pagerRest(p: Pager, day: number) {
  'worklet';
  const s = p.strip.value;
  p.strip.value = { vsel: s.vsel, day, layers: [{ v: s.vsel, day }] };
  p.vc.value = s.vsel;
}

/** A drag: `ex` is the drag in points as the hero shows it (already held to 30% past either end of the week). */
export function pagerDrag(p: Pager, ex: number, side: number) {
  'worklet';
  const s = p.strip.value, at = s.vsel + p.off.value - ex / side;
  p.vc.value = at;
  const dir = at > s.vsel ? 1 : -1, day = s.day + dir;
  if (day >= 0 && day <= 6) { const n = layerFor(s, at, s.vsel + dir, day, p.swap.value); if (n !== s) { swapIn(p, s, n); p.strip.value = n; } }
}

/**
 * The strip moves one place toward `dir` and `day` takes it. Taps that come faster than the strip can follow would leave it more
 * than a place and a half to travel, through places whose days have been let go, and the curtains would fade out on the way;
 * then the day takes the place one beyond where the strip stands instead, and places past it are let go, so the strip never
 * has more than a place and a half to go and every place it crosses still holds a day.
 */
export function pagerTo(p: Pager, dir: number, day: number) {
  'worklet';
  const s = p.strip.value, at = p.vc.value;
  let v = s.vsel + dir, from = s;
  if (Math.abs(v - at) > 1.5) {
    v = Math.round(at) + dir;
    from = { vsel: s.vsel, day: s.day, layers: s.layers.filter(l => (l.v - v) * dir <= 0) };
  }
  const n = layerFor(from, at, v, day, p.swap.value);
  swapIn(p, from, n);
  p.strip.value = { vsel: v, day, layers: n.layers };
}

/**
 * Let go (or a tap): the strip springs to the selected day, carrying on at `vel` (places per second, from the finger). Once it
 * settles only the selected day's layer stays, and `onRest` hears which day it settled on.
 */
export function pagerGo(p: Pager, vel: number, onRest: (day: number) => void) {
  'worklet';
  p.vc.value = withSpring(p.strip.value.vsel, { ...SPRING, velocity: vel }, done => {
    if (!done) return;
    const s = p.strip.value;
    p.strip.value = { vsel: s.vsel, day: s.day, layers: [{ v: s.vsel, day: s.day }] };
    runOnJS(onRest)(s.day);
  });
}

/** A day picked on the week (or by a change Home made): moves the strip there unless a swipe already did. */
export function pagerVisit(p: Pager, day: number, dir: number, onRest: (day: number) => void) {
  'worklet';
  if (p.strip.value.day === day) return;
  pagerTo(p, dir, day);
  pagerGo(p, 0, onRest);
}

/** The pager's shared values, starting at rest on `day`. */
export function usePager(day: number): Pager {
  const vc = useSharedValue(0), strip = useSharedValue(restStrip(day)), off = useSharedValue(0), swap = useSharedValue(1);
  return useMemo(() => ({ vc, strip, off, swap }), [vc, strip, off, swap]);
}
