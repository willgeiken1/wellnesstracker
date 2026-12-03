import { useMemo } from 'react';
import { runOnJS, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';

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
export const PAGER = { side: 0.62, omega: 15, words: 0.6, wordsMin: 0.3, glide: 1.6 } as const;

export interface StripLayer { v: number; day: number }
/** `vsel` is the selected day's place on the strip and `day` the day that sits there. */
export interface Strip { vsel: number; day: number; layers: StripLayer[] }
export interface Pager {
  /** The strip's position, continuous: the selected day is in the middle when it equals `strip.vsel`. */
  vc: SharedValue<number>;
  strip: SharedValue<Strip>;
  /** Where the strip stood against the selected day when a drag began (a drag can catch it mid spring). */
  off: SharedValue<number>;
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

/** The strip with `day` sitting at place `v`: a free layer if there is one, else the one farthest from where the strip stands. */
export function layerFor(s: Strip, at: number, v: number, day: number): Strip {
  'worklet';
  let i = -1;
  for (let k = 0; k < s.layers.length; k++) if (s.layers[k].v === v) i = k;
  if (i >= 0 && s.layers[i].day === day) return s;
  const layers = s.layers.slice();
  if (i < 0 && layers.length < 3) layers.push({ v, day });
  else {
    if (i < 0) { i = 0; for (let k = 1; k < layers.length; k++) if (Math.abs(layers[k].v - at) > Math.abs(layers[i].v - at)) i = k; }
    layers[i] = { v, day };
  }
  return { vsel: s.vsel, day: s.day, layers };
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
  if (day >= 0 && day <= 6) { const n = layerFor(s, at, s.vsel + dir, day); if (n !== s) p.strip.value = n; }
}

/** The strip moves one place toward `dir` and `day` takes it. */
export function pagerTo(p: Pager, dir: number, day: number) {
  'worklet';
  const s = p.strip.value, v = s.vsel + dir, n = layerFor(s, p.vc.value, v, day);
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
    p.strip.value = { vsel: s.vsel, day: s.day, layers: s.layers.filter(l => l.v === s.vsel) };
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
  const vc = useSharedValue(0), strip = useSharedValue(restStrip(day)), off = useSharedValue(0);
  return useMemo(() => ({ vc, strip, off }), [vc, strip, off]);
}
