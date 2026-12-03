import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { View } from 'react-native';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { SvgXml } from 'react-native-svg';
import { Tappable } from '@/components/tappable';
import { t } from '@/i18n/en';
import { HERO_H } from './camera';
import { GLIDE, SWIPE, swipeDrag, swipeTarget } from './day-swipe';
import type { HeroView } from './model';
import type { RidgeCanvasProps, RidgeLive } from './ridge-canvas-impl';
import type { DayShape } from './ridge-range';
import {
  amountOf, captionSvg, kindOf, outCubic, readoutBox, readoutSvg, ridgeColors, ridgeGeom, ridgeScene, SCORE_BOX, scoreSvg, smooth,
  staticRidgeState, tokens, walkPct, type Kind, type RidgeColors, type RidgeState,
} from './ridge-scene';

/**
 * Ridgeline on Home (mockup v26, "Walk the range"). The week is one mountain range, each day one width of it with its three
 * peaks, later days to the right. A swipe walks along it with the finger: the front ridge, its peaks, goal ticks, summits and
 * readouts move 1:1, the far ranges slide slower the farther they are and carry a faint echo of the day you walk into, the score
 * counts across, the day's name rolls up and the next comes in under it, and a met goal's summit lights as its day reaches the
 * middle. Let go past the commit (or flick) and it walks on to that day at the finger's speed; otherwise it walks back. A day
 * picked in the week walks there from wherever the range stands. The range is drawn on the UI thread (ridge-canvas-impl.tsx)
 * and the walk is a shared value, so no frame of a walk touches the JS thread.
 *
 * Within a day every moving number is a critically damped spring, so a quick log picks up from wherever the last change was:
 * the peaks, the real amounts, the day score and each readout's focus. The opening draws the ranges in while the peaks rise;
 * calm motion settles sooner; Reduce Motion shows the final frame with a short fade and changes day at once.
 */
type Group = 'v' | 'a' | 'p' | 'f';
interface Springs { x: Record<Group, number[]>; vel: Record<Group, number[]>; tg: Record<Group, number[]> }
const z3 = () => [0, 0, 0];

/** One step of the springs by dt seconds (om: stiffness of values; focus is stiffer). True while anything still moves. */
export function stepSprings(s: Springs, dt: number, om: number, now: number, start: number[]) {
  let moving = false;
  for (const g of ['v', 'a', 'p', 'f'] as Group[]) for (let i = 0; i < s.x[g].length; i++) {
    if ((g === 'v' || g === 'a') && now < start[i]) { moving = true; continue; }
    const o2 = g === 'f' ? 14 : om;
    let rem = dt;
    while (rem > 1e-6) { const h = Math.min(0.004, rem); rem -= h; const acc = -o2 * o2 * (s.x[g][i] - s.tg[g][i]) - 2 * o2 * s.vel[g][i]; s.vel[g][i] += acc * h; s.x[g][i] += s.vel[g][i] * h; }
    if (settled(s, g, i)) { s.x[g][i] = s.tg[g][i]; s.vel[g][i] = 0; } else moving = true;
  }
  return moving;
}
function settled(s: Springs, g: Group, i: number) {
  const e = g === 'a' ? Math.max(0.4, Math.abs(s.tg.a[i]) * 0.0002) : g === 'p' ? 0.3 : 0.0008;
  return Math.abs(s.x[g][i] - s.tg[g][i]) < e && Math.abs(s.vel[g][i]) < e * 6;
}

/** The scene at `now`: the springs' current values over the day's fixed parts. */
function ridgeFrame(view: HeroView, kinds: Kind[], s: Springs, a: { r0: number; rDur: number }, now: number): RidgeState {
  const rr = a.r0 < 0 ? 1 : outCubic((now - a.r0) / a.rDur);
  const base = staticRidgeState(view, t('homeHeroOf'), t('homeHeroRecovery'));
  return {
    ...base,
    v: s.x.v.map(v => Math.max(0, Math.min(1.08, v))),
    met: s.x.v.map((v, i) => view.pillars[i].met && !view.pillars[i].rest ? smooth(0.955, 0.998, v) : 0),
    tok: view.pillars.map((p, i) => p.rest ? [[t('homeHeroRest'), 'v', 0]] : settled(s, 'a', i) || kinds[i] === 'mask' ? p.arc : tokens(kinds[i], s.x.a[i])),
    pct: view.empty ? '' : String(Math.round(Math.max(0, s.x.p[0]))), r: rr, ta: a.r0 < 0 ? 1 : outCubic(((now - a.r0) / a.rDur - 0.12) / 0.55), f: s.x.f.slice(),
  };
}
/** A day as the range and its words show it at rest. */
function dayState(view: HeroView): RidgeState {
  const S = staticRidgeState(view, t('homeHeroOf'), t('homeHeroRecovery'));
  return { ...S, tok: view.pillars.map(p => p.rest ? [[t('homeHeroRest'), 'v', 0]] : p.arc) };
}
const shapeOf = (S: RidgeState): DayShape => ({ v: S.v, met: S.met, rest: S.rest });

// The canvas needs Skia; where it can't load (a check without a phone) the range is drawn as a still picture of the day.
let canvasModule: { RidgeCanvas: ComponentType<RidgeCanvasProps> } | null | undefined;
export function loadRidgeCanvas() {
  if (canvasModule === undefined) { try { canvasModule = require('./ridge-canvas'); } catch { canvasModule = null; } }
  return canvasModule?.RidgeCanvas ?? null;
}

/** The walk's spring: critically damped, omega 15 (mockup wk.OM), carrying on from the finger's speed. */
const WALK = { mass: 1, stiffness: 225, damping: 30, energyThreshold: 2e-6 } as const;
const GLIDE_BACK = { duration: GLIDE.backMs, easing: Easing.bezier(0.3, 1.25, 0.5, 1) };
const FADE = { duration: 180, easing: Easing.linear };
const c01 = (x: number) => { 'worklet'; return x < 0 ? 0 : x > 1 ? 1 : x; };
/** Writes a shared value handed down as a prop (Home owns the swipe). */
const put = (sv: SharedValue<number>, v: number) => { 'worklet'; sv.value = v; };
const FILL = { position: 'absolute', left: 0, top: 0 } as const;

export interface RidgeProps {
  view: HeroView; width: number; colors: Record<string, string>; mode: 'dark' | 'light'; reduceMotion: boolean; calm: boolean; labels: boolean; glow: number; detail?: 0 | 1 | 2;
  /** Every day of the week as the hero shows it, a week ago (0) to today (6); the shown day is `view.sel`. */
  days?: readonly HeroView[];
  /** The swipe as the hero shows it, in points (Home shares it with the week's glow and clears it when the day changes). */
  swipe?: SharedValue<number>;
  /** A swipe let go past the commit: the day it walks to. */
  onSwipeDay?: (sel: number) => void;
  /** Told which peak was tapped (Hide numbers shows the numbers on a tap of the hidden food peak). */ onPeak?: (i: number) => void;
}

/** One pillar's readout under its peak on day d: it rides with the range and fades as its day leaves the middle. */
function Readout({ xml, i, x, yb, f, ta }: { xml: string; i: number; x: number; yb: number; f: SharedValue<number[]>; ta: SharedValue<number> }) {
  const b = readoutBox(x, yb);
  const style = useAnimatedStyle(() => ({ opacity: f.value[i] * ta.value, transform: [{ translateY: (1 - ta.value) * 6 }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h }, style]}>
    <SvgXml xml={xml} width={b.w} height={b.h} />
  </Animated.View>;
}
function DayWords({ d, W, H, xmls, xs, yb, cam, f, ta }: { d: number; W: number; H: number; xmls: string[]; xs: number[]; yb: number; cam: SharedValue<number>; f: SharedValue<number[]>; ta: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const dd = d - cam.value, o = c01(1 - Math.abs(dd) * 1.6);
    return { opacity: o, transform: [{ translateX: dd * W }] };
  });
  return <Animated.View pointerEvents="none" style={[FILL, { width: W, height: H }, style]}>
    {xmls.map((xml, i) => <Readout key={i} xml={xml} i={i} x={xs[i]} yb={yb} f={f} ta={ta} />)}
  </Animated.View>;
}
/** Day d's name above the score: it rolls up as the walk leaves its day and the next one comes in under it. */
function Caption({ d, W, xml, cam }: { d: number; W: number; xml: string; cam: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const c = cam.value, a = Math.min(6, Math.max(0, Math.floor(c))), b = Math.min(6, a + 1), fr = c01(c - a);
    let o = 0, y = 0;
    if (d === a && (a === b || fr < 0.5)) { o = c01(1 - fr * 2); y = -6 * c01(fr * 2); }
    else if (d === b && a !== b && fr > 0.5) { o = c01(fr * 2 - 1); y = 6 * c01(2 - fr * 2); }
    return { opacity: o, transform: [{ translateY: y }] };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: SCORE_BOX.y, width: W, height: SCORE_BOX.h }, style]}>
    <SvgXml xml={xml} width={W} height={SCORE_BOX.h} />
  </Animated.View>;
}

export function RidgeHero({ view, width: W, colors, mode, reduceMotion, calm, labels, glow, detail = 1, days, swipe: swipeProp, onSwipeDay, onPeak }: RidgeProps) {
  const H = HERO_H, K: RidgeColors = useMemo(() => ridgeColors(colors, mode), [colors, mode]);
  const G = useMemo(() => ridgeGeom(W, H), [W, H]);
  const sel = view.sel;
  const [focus, setFocus] = useState(-1);
  const sp = useRef<Springs>({ x: { v: z3(), a: z3(), p: [0], f: [1, 1, 1] }, vel: { v: z3(), a: z3(), p: [0], f: z3() }, tg: { v: z3(), a: z3(), p: [0], f: [1, 1, 1] } });
  const anim = useRef({ raf: 0, last: 0, r0: -1, rDur: 1000, start: z3(), entered: false, dead: false, sel });
  const [, setFrame] = useState(0);
  const kinds = useMemo(() => view.pillars.map((p, i) => { const k = kindOf(p.arc, p.rest); return k === 'rest' ? (['min', 'kcal', 'sleep'] as Kind[])[i] : k; }), [view]);
  const [Canvas] = useState(loadRidgeCanvas);

  // Every day of the week at rest: the range's peaks, and the words that ride under them.
  const week = useMemo(() => (days ?? []).map(dayState), [days]);
  const shapes = useMemo(() => week.map(shapeOf), [week]);
  const pcts = useMemo(() => (days ?? []).map(d => d.empty ? null : d.pct), [days]);

  // The walk: where the view stands along the week (in days), the day it heads for, and the words' focus and reveal.
  const cam = useSharedValue(sel), selUI = useSharedValue(sel), off = useSharedValue(0), dragging = useSharedValue(0);
  const fSV = useSharedValue<number[]>([1, 1, 1]), taSV = useSharedValue(1), fade = useSharedValue(1);
  const ownSwipe = useSharedValue(0), swipe = swipeProp ?? ownSwipe;

  const snap = () => { const s = sp.current; for (const g of ['v', 'a', 'p', 'f'] as Group[]) for (let i = 0; i < s.x[g].length; i++) { s.x[g][i] = s.tg[g][i]; s.vel[g][i] = 0; } anim.current.r0 = -1; };
  const kick = () => {
    const a = anim.current;
    if (a.raf || a.dead) return;
    a.last = performance.now();
    const tick = () => {
      a.raf = 0;
      const now = performance.now(), dt = Math.min(0.25, Math.max(0, (now - a.last) / 1000)); a.last = now;
      let moving = stepSprings(sp.current, dt, calm ? 11.5 : 8.4, now, a.start);
      if (a.r0 >= 0 && now - a.r0 < a.rDur) moving = true;
      setFrame(n => n + 1);
      if (moving && !a.dead) a.raf = requestAnimationFrame(tick);
    };
    a.raf = requestAnimationFrame(tick);
  };
  const fadeIn = (from: number) => { fade.value = from; fade.value = withTiming(1, FADE); };

  useEffect(() => {
    const s = sp.current, a = anim.current, newDay = a.sel !== view.sel;
    a.sel = view.sel;
    s.tg.v = view.pillars.map(p => p.rest ? 0 : Math.max(0, Math.min(1.06, p.value)));
    s.tg.a = view.pillars.map(p => amountOf(p.arc, p.rest)); s.tg.p = [view.pct];
    if (!a.entered) {
      a.entered = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reduce Motion snaps the springs held in refs; this one redraw shows the final frame at once.
      if (reduceMotion) { snap(); setFrame(n => n + 1); fadeIn(0); return; }
      a.rDur = calm ? 720 : 1000; a.r0 = performance.now(); a.start = [0, 1, 2].map(i => a.r0 + 140 + i * 80);
      kick(); return;
    }
    // A new day arrives by the walk, so its numbers are there at once; a change within the day eases.
    if (reduceMotion || newDay) { snap(); setFrame(n => n + 1); return; }
    kick();
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    sp.current.tg.f = [0, 1, 2].map(j => focus < 0 || j === focus ? 1 : 0.38);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reduce Motion snaps the springs held in refs; this one redraw shows the final frame at once.
    if (reduceMotion) { snap(); setFrame(n => n + 1); } else kick();
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { anim.current.dead = true; if (anim.current.raf) cancelAnimationFrame(anim.current.raf); }, []);

  // A day picked in the week (or the date turning over) walks there from wherever the range stands; Reduce Motion changes at once.
  useLayoutEffect(() => {
    if (selUI.value === sel) return;
    selUI.value = sel;
    if (reduceMotion) { cancelAnimation(cam); cam.value = sel; fadeIn(0.35); }
    else cam.value = withSpring(sel, WALK);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  // eslint-disable-next-line react-hooks/refs, react-hooks/purity -- by design: the springs live in refs, each frame's setFrame redraws, and the picture is read from them at render time.
  const state = ridgeFrame(view, kinds, sp.current, anim.current, performance.now());
  useEffect(() => { fSV.value = state.f; taSV.value = state.ta; });
  const easing = state.r < 0.999 || state.v.some((v, i) => Math.abs(v - (shapes[sel]?.v[i] ?? v)) > 1e-4);
  const liveKey = easing ? state.v.join() + '|' + state.r.toFixed(4) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- liveKey carries everything the live range reads.
  const live: RidgeLive | null = useMemo(() => easing ? { v: state.v, met: state.met, r: state.r } : null, [liveKey]);

  // The finger takes the range from wherever it is, even mid walk; only its start and a committed day reach the JS thread.
  const grab = () => {
    const s = sp.current; s.tg.f = [1, 1, 1]; snap();
    setFocus(-1); setFrame(n => n + 1);
  };
  const commit = (to: number) => { onSwipeDay?.(to); };
  const rm = reduceMotion, canSwipe = !!onSwipeDay && week.length === 7;
  const pan = usePanGesture({
    activeOffsetX: [-SWIPE.start, SWIPE.start], failOffsetY: [-SWIPE.cancel, SWIPE.cancel],
    onActivate: () => { 'worklet'; cancelAnimation(cam); put(off, cam.value - selUI.value); put(dragging, 1); runOnJS(grab)(); },
    onUpdate: e => { 'worklet'; if (rm || !canSwipe) return; const ex = swipeDrag(e.translationX, selUI.value); put(swipe, ex); put(cam, selUI.value + off.value - ex / W); },
    onDeactivate: e => {
      'worklet';
      put(dragging, 0);
      const to = e.canceled || !canSwipe ? null : swipeTarget(e.translationX, e.velocityX, selUI.value), velocity = -e.velocityX / W;
      if (to != null) {
        put(selUI, to);
        put(cam, rm ? to : withSpring(to, { ...WALK, velocity }));
        runOnJS(commit)(to);
        return;
      }
      if (rm) return;
      put(cam, withSpring(selUI.value, { ...WALK, velocity }));
      put(swipe, withTiming(0, GLIDE_BACK));
    },
  });

  // The score counts across a walk; at rest it is the day's own (counting with its springs).
  const [walk, setWalk] = useState({ on: false, text: '' });
  useAnimatedReaction(() => {
    const on = dragging.value > 0 || Math.abs(cam.value - selUI.value) > 1e-4;
    return on ? 'w' + walkPct(pcts, cam.value) : '';
  }, (now, prev) => { if (now !== prev) runOnJS(setWalk)({ on: now !== '', text: now.slice(1) }); }, [pcts]);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const scoreStyle = useAnimatedStyle(() => ({ opacity: taSV.value }));
  const words = useMemo(() => week.map(S => [0, 1, 2].map(i => readoutSvg(S, K, i, G.xs[i], G.yb))), [week, K, G]);
  const tokKey = state.tok.map(x => x.map(y => y[0]).join()).join() + state.label.join() + state.of.join();
  const selWords = useMemo(() => [0, 1, 2].map(i => readoutSvg(state, K, i, G.xs[i], G.yb)), [tokKey, K, G]); // eslint-disable-line react-hooks/exhaustive-deps
  const captions = useMemo(() => (days ?? []).map(d => captionSvg(d.caption, K, W)), [days, K, W]);
  const score = scoreSvg(walk.on ? walk.text : state.pct, K, W);

  return <GestureDetector gesture={pan}>
    <Animated.View style={[{ height: H, marginTop: 2, marginHorizontal: -16, marginBottom: -12 }, fadeStyle]} testID="home-hero-ridge">
      <View accessible accessibilityRole="summary" accessibilityLabel={view.label} accessibilityHint={canSwipe ? t('homeHeroSwipeHint') : undefined}
        style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }} />
      {Canvas && shapes.length === 7
        ? <Canvas width={W} height={H} K={K} detail={detail} glow={glow} days={shapes} sel={sel} cam={cam} f={fSV} ta={taSV} live={live} />
        : <View pointerEvents="none" style={[FILL, { width: W, height: H }]}>
          <SvgXml xml={`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${ridgeScene(W, H, state, K, { uid: 'rg', detail, labels, glow, text: false })}</svg>`} width={W} height={H} />
        </View>}
      {labels ? (week.length === 7 ? week.map((_, d) => <DayWords key={d} d={d} W={W} H={H} xmls={d === sel && !walk.on ? selWords : words[d]} xs={G.xs} yb={G.yb} cam={cam} f={fSV} ta={taSV} />)
        : <DayWords d={sel} W={W} H={H} xmls={selWords} xs={G.xs} yb={G.yb} cam={cam} f={fSV} ta={taSV} />) : null}
      <Animated.View pointerEvents="none" style={[FILL, { width: W, height: H }, scoreStyle]}>
        {week.length === 7 ? captions.map((xml, d) => <Caption key={d} d={d} W={W} xml={xml} cam={cam} />)
          : <View style={{ position: 'absolute', left: 0, top: SCORE_BOX.y }}><SvgXml xml={captionSvg(view.caption, K, W)} width={W} height={SCORE_BOX.h} /></View>}
        <View style={{ position: 'absolute', left: 0, top: SCORE_BOX.y }} testID="home-hero-score"><SvgXml xml={score} width={W} height={SCORE_BOX.h} /></View>
      </Animated.View>
      {/* The peak itself shows the tap: the chosen pillar lights up and the others fade. */}
      {labels ? G.xs.map((x, i) => <Tappable dim="none" key={i} onPress={() => { onPeak?.(i); setFocus(f => f === i ? -1 : i); }} accessibilityRole="button"
        accessibilityLabel={view.pillars[i].spoken} accessibilityState={{ selected: focus === i }} testID={`home-hero-peak-${view.pillars[i].key}`}
        style={{ position: 'absolute', left: x - 64, top: G.yb + 20, width: 128, height: 62 }} />) : null}
    </Animated.View>
  </GestureDetector>;
}
