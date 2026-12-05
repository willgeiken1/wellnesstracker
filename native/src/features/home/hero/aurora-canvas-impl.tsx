import { Canvas, Picture, Skia, createPicture, type SkPicture, type SkRuntimeEffect } from '@shopify/react-native-skia';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import { runOnJS, runOnUI, useAnimatedReaction, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { AuroraScene, SPRITE_BOX, type SpriteDraw } from './aurora-scene';
import { HERO_H } from './camera';
import { put, pagerRest, pagerVisit, shiftPose, type Pager, type ShiftPose } from './day-pager';
import type { Triple } from './field';
import { lookOf, mixLook, shiftLook, type HeroMotion } from './motion';
import { nearestFirst } from './ridge-range';

/**
 * The Aurora artwork, drawn on the UI thread. Each day's curtains are drawn once into a picture (done ahead for the days either
 * side and then the rest of the week while nothing moves), so a day at rest costs nothing per frame. A day change (Shift) turns
 * the map from one day into the next: as the day pager (day-pager.ts) moves on the UI thread, the JS thread draws the blend of the
 * two days' maps for where the strip stands (a few milliseconds a frame, always the latest position, so a slow frame never queues
 * up), and the UI thread shows it, or the nearer day's picture until the first blend is ready. The sky's shader and the lit points
 * take their uniforms from the clock (motion.ts), which runs while the opening build, a day change, a glint or the focus dim moves;
 * the limb's arcs and lights follow the same blend as the map. A tap on the sky hands back to the readout. Loaded on its own so the
 * rest of Home never needs Skia.
 */
export interface AuroraCanvasProps {
  motion: HeroMotion; width: number; dpr: number; mode: 'dark' | 'light'; colors: Record<string, string>;
  levels: number; glow: number; values: Triple; rest: boolean; sel: number;
  /** Each day's values (0 oldest .. 6 today), so the days either side can be drawn ahead. */
  week: readonly Triple[];
  animate: boolean; calm: boolean; focus: number; paused: boolean; reduceMotion: boolean;
  /** The day pager the hero's swipe drives; `onRest` hears the day it settles on. */
  pager: Pager; onRest: (day: number) => void;
  onTapSky: () => void; onTouch: () => void;
  /** The device can't run the hero's shaders: Home shows another map style. */
  onFail: () => void;
}

/** What the UI thread draws with that only changes with the scene: its shaders, size and theme. */
interface Env { sky: SkRuntimeEffect; sprite: SkRuntimeEffect; w: number; h: number }
/** The blend of two days' maps as last drawn: the pair (ShiftPose.k), where it stood and its picture. */
interface ShiftPic { k: string; e: number; pic: SkPicture }

export function AuroraCanvas(p: AuroraCanvasProps) {
  const { motion, width, dpr, mode, colors, levels, glow, paused, pager } = p;
  const scene = useRef<AuroraScene | null>(null);
  const lastSel = useRef(p.sel), lastKey = useRef(p.values.join());
  const raf = useRef(0);
  // `owed`: a frame was asked for (or cut short) while paused, so the return to Home draws one; otherwise the last frame stands.
  const live = useRef({ paused, dead: false, owed: false, rising: false });
  const drawRef = useRef<() => void>(() => {});
  const failed = useRef(false);
  // Anything that throws while the map draws hands Home to another style once, instead of stopping the app.
  const onFailRef = useRef(p.onFail);
  useEffect(() => { onFailRef.current = p.onFail; });
  const [fail] = useState(() => () => {
    if (failed.current) return;
    failed.current = true; live.current.dead = true;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = 0;
    onFailRef.current();
  });

  // What the UI thread draws: the scene's shaders, the sky's uniforms, the lit points, the opening build's curtains and each day's.
  const env = useSharedValue<Env | null>(null);
  const sky = useSharedValue<number[] | null>(null);
  const sprites = useSharedValue<SpriteDraw[]>([]);
  const rise = useSharedValue<SkPicture | null>(null);
  const pics = useSharedValue<(SkPicture | null)[]>([null, null, null, null, null, null, null]);
  const shift = useSharedValue<ShiftPic | null>(null);
  const picture = useDerivedValue(() => {
    const e = env.value;
    if (!e) return createPicture(() => {}, Skia.XYWHRect(0, 0, 1, 1));
    const box = Skia.XYWHRect(0, 0, e.w, e.h);
    try { return createPicture(c => {
      const u = sky.value;
      if (u) { const paint = Skia.Paint(); paint.setShader(e.sky.makeShader(u)); c.drawRect(box, paint); }
      const r = rise.value;
      if (r) c.drawPicture(r);
      else {
        // The day the map stands on, or the blend between two days (Shift). Until the JS thread has drawn the blend for this pair
        // near where the strip stands, the nearer day's own picture shows, so a new move never flashes another blend.
        const P = shiftPose(pager.strip.value, pager.vc.value, pager.swap.value), ps = pics.value;
        const sp = shift.value, pic = P.draw >= 0 ? ps[P.draw] : sp && sp.k === P.k && Math.abs(sp.e - P.e) < 0.25 ? sp.pic : ps[P.near];
        if (pic) c.drawPicture(pic);
      }
      for (const sp of sprites.value) {
        const paint = Skia.Paint(); paint.setShader(e.sprite.makeShader(sp.u));
        c.save(); c.translate(sp.x, sp.y); c.drawRect(Skia.XYWHRect(0, 0, SPRITE_BOX, SPRITE_BOX), paint); c.restore();
      }
    }, box); } catch {
      runOnJS(fail)();
      return createPicture(() => {}, Skia.XYWHRect(0, 0, 1, 1));
    }
  });

  // The days' pictures, keyed by their values: a day whose data changed is drawn again, the others are kept.
  const drawn = useRef(new Map<string, SkPicture>());
  const queue = useRef({ timer: 0 as ReturnType<typeof setTimeout> | 0, order: [] as number[] });
  const weekRef = useRef(p.week);
  useLayoutEffect(() => { weekRef.current = p.week; }, [p.week]);
  const picFor = (day: number) => {
    const sc = scene.current, v = weekRef.current[day];
    if (!sc || !v) return null;
    const key = v.join();
    let pic = drawn.current.get(key);
    if (!pic) { pic = sc.recordDay(v); drawn.current.set(key, pic); }
    return pic;
  };
  const publish = () => {
    const week = weekRef.current, keys = new Set(week.map(v => v.join()));
    for (const k of [...drawn.current.keys()]) if (!keys.has(k)) drawn.current.delete(k);
    put(pics, week.map(v => drawn.current.get(v.join()) ?? null));
  };
  // Draws the shown day now and the rest one at a time, nearest first, while nothing moves on the JS thread.
  const prepare = (sel: number) => {
    if (!scene.current || failed.current) return;
    try { picFor(sel); publish(); } catch { fail(); return; }
    const q = queue.current;
    q.order = nearestFirst(sel, 7).slice(1);
    const step = () => {
      q.timer = 0;
      if (live.current.dead || !scene.current) return;
      if (live.current.paused || live.current.rising) { q.timer = setTimeout(step, 250); return; }
      const week = weekRef.current;
      try {
        while (q.order.length) {
          const d = q.order.shift()!, v = week[d];
          if (v && !drawn.current.has(v.join())) { picFor(d); publish(); break; }
        }
      } catch { fail(); return; }
      if (q.order.length) q.timer = setTimeout(step, 100);
    };
    if (q.timer) clearTimeout(q.timer);
    q.timer = setTimeout(step, 32);
  };

  // Where the strip stands (Shift), handed over from the UI thread; the next frame draws the blend for the latest one only.
  const pose = useRef<{ p: ShiftPose | null; dirty: boolean }>({ p: null, dirty: false });
  const kickRef = useRef(() => {});
  const [onPose] = useState(() => (P: ShiftPose) => {
    const o = pose.current.p;
    if (o && o.k === P.k && o.e === P.e && o.at === P.at && o.bt === P.bt && o.active === P.active) return;
    pose.current.p = P; pose.current.dirty = true; kickRef.current();
  });
  useAnimatedReaction(() => shiftPose(pager.strip.value, pager.vc.value, pager.swap.value), (P, prev) => {
    if (prev && P.k === prev.k && P.e === prev.e && P.at === prev.at && P.bt === prev.bt) return;
    runOnJS(onPose)(P);
  });
  /** The map and limb between two days for the latest pose: the blend's picture, the summits and sky seeds, and the arcs. */
  const applyPose = (sc: AuroraScene, P: ShiftPose) => {
    const week = weekRef.current, va = week[P.a], vb = week[P.b], wa = P.aw >= 0 ? week[P.aw] : null, wb = P.bw >= 0 ? week[P.bw] : null;
    if (!P.active || !va || !vb || (P.aw >= 0 && !wa) || (P.bw >= 0 && !wb)) {
      motion.setShift(null); sc.setPose(sc.shown, sc.shown, 0); put(shift, null); return;
    }
    const la = wa ? mixLook(lookOf(wa), lookOf(va), P.at) : lookOf(va), lb = wb ? mixLook(lookOf(wb), lookOf(vb), P.bt) : lookOf(vb);
    motion.setShift(shiftLook(la, lb, P.e, P.near));
    sc.setPose(la.values, lb.values, P.e);
    if (P.draw >= 0) return;
    const pic = sc.recordShift({ a: va, b: vb, e: P.e, was: wa ? { values: wa, t: P.at } : undefined, bWas: wb ? { values: wb, t: P.bt } : undefined });
    put(shift, { k: P.k, e: P.e, pic });
  };

  const invalidate = () => {
    if (live.current.paused) { live.current.owed = true; return; }
    if (!raf.current && !live.current.dead) raf.current = requestAnimationFrame(() => drawRef.current());
  };
  // Kept current at commit, before the effects below run and before any frame can fire.
  useLayoutEffect(() => {
    live.current.paused = paused;
    kickRef.current = invalidate;
    drawRef.current = () => {
      raf.current = 0;
      const sc = scene.current;
      if (!sc || live.current.paused || live.current.dead) return;
      try {
        if (pose.current.dirty && pose.current.p && !live.current.rising) { pose.current.dirty = false; applyPose(sc, pose.current.p); }
        const { f, busy } = motion.frame(performance.now());
        put(sky, sc.skyUniforms(f));
        put(sprites, sc.sprites(f));
        if (f.entering) { live.current.rising = true; put(rise, sc.recordRise(f)); }
        else if (live.current.rising) { live.current.rising = false; prepare(lastSel.current); put(rise, null); }
        if (busy) invalidate(); else motion.rest();
      } catch { fail(); }
    };
  });

  // The scene follows the width, theme and detail; a new scene draws the current day without its build.
  const firstDay = useRef(true);
  useEffect(() => {
    if (failed.current) return;
    let sc: AuroraScene | null = null;
    try { sc = new AuroraScene(Skia, { w: width, dpr, mode, colors, levels, glow }); } catch { sc = null; }
    if (!sc || !sc.ok) { fail(); return; }
    try { sc.setData(p.values); } catch { fail(); return; }
    scene.current = sc;
    drawn.current.clear();
    put(env, { sky: sc.skyEffect!, sprite: sc.spriteEffect!, w: sc.w, h: sc.h });
    put(shift, null); pose.current.dirty = !!pose.current.p;
    motion.setKick(invalidate);
    motion.setWidth(width);
    if (firstDay.current) { firstDay.current = false; motion.start({ values: p.values, rest: p.rest }, performance.now(), p.calm, p.sel); }
    try {
      if (motion.entering) { live.current.rising = true; publish(); } else { live.current.rising = false; put(rise, null); prepare(p.sel); }
    } catch { fail(); return; }
    invalidate();
    return () => { if (scene.current === sc) scene.current = null; };
  }, [width, dpr, mode, colors, levels, glow]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new day: the strip moves to it on the UI thread (unless a swipe already moved it) and the map, arcs and lights turn into it
  // with the strip (Shift). New data for the shown day eases the arcs and numbers; Reduce Motion and the opening build swap at once.
  useEffect(() => {
    const key = p.values.join();
    if (key === lastKey.current && p.sel === lastSel.current) return;
    const dir = Math.sign(p.sel - lastSel.current), sel = p.sel;
    lastKey.current = key; lastSel.current = sel;
    const sc = scene.current;
    if (!sc || failed.current) return;
    const slide = p.animate && !p.reduceMotion && !motion.entering && dir !== 0;
    try {
      sc.setData(p.values);
      motion.setDay({ values: p.values, rest: p.rest }, p.animate, performance.now(), sel, slide);
      if (!motion.entering) { picFor(sel); publish(); }
    } catch { fail(); return; }
    const onRest = p.onRest;
    if (slide) runOnUI(pagerVisit)(pager, sel, dir, onRest); else runOnUI(pagerRest)(pager, sel);
    if (!motion.entering) prepare(sel);
    invalidate();
  }, [p.values, p.sel, p.rest, p.animate]); // eslint-disable-line react-hooks/exhaustive-deps
  // New data for another day of the week is drawn again in the background.
  useEffect(() => { if (scene.current && !motion.entering) prepare(lastSel.current); }, [p.week]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { motion.focus(p.focus); invalidate(); }, [p.focus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { motion.setReduceMotion(p.reduceMotion); invalidate(); }, [p.reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  // Paused while Home isn't in front: no frames at all; on return the last frame time is forgotten so nothing jumps. Coming
  // back only draws when a movement was cut short or something changed meanwhile: a still map keeps its last picture.
  useEffect(() => {
    if (paused) {
      if (raf.current) { cancelAnimationFrame(raf.current); live.current.owed = true; }
      raf.current = 0; motion.rest();
    } else if (live.current.owed) { live.current.owed = false; invalidate(); }
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    live.current.dead = true; if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0;
    if (queue.current.timer) clearTimeout(queue.current.timer);
  }, []);

  const begin = () => { p.onTouch(); motion.finishEntrance(); invalidate(); };
  const onTapSky = p.onTapSky;
  const tap = useTapGesture({ maxDistance: 6, onBegin: () => { 'worklet'; runOnJS(begin)(); }, onActivate: () => { 'worklet'; runOnJS(onTapSky)(); } });

  return <GestureDetector gesture={tap}>
    <Canvas style={{ position: 'absolute', left: 0, top: 0, width, height: HERO_H }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Picture picture={picture} />
    </Canvas>
  </GestureDetector>;
}
export default AuroraCanvas;
