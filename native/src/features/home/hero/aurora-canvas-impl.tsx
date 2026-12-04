import { BlendMode, Canvas, Picture, Skia, createPicture, type SkPicture, type SkRuntimeEffect } from '@shopify/react-native-skia';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';
import { runOnJS, runOnUI, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { AuroraScene, SPRITE_BOX, type SpriteDraw } from './aurora-scene';
import { HERO_H } from './camera';
import { PAGER, pagerFade, put, pagerRest, pagerVisit, type Pager } from './day-pager';
import type { Triple } from './field';
import type { HeroMotion } from './motion';

/**
 * The Aurora artwork, drawn on the UI thread. Each day's curtains are drawn once into a picture (the slow part, a few tens of
 * milliseconds a day, done ahead for the days either side and then the rest of the week while nothing moves) and the day pager
 * (day-pager.ts) only moves and fades those pictures over the still globe, so a swipe or a day change costs the JS thread nothing
 * per frame. The sky's shader and the lit points take their uniforms from the clock (motion.ts), which only runs while the opening
 * build, the arcs' easing to a new day, a glint or the focus dim moves; only the opening build draws curtains frame by frame. A tap
 * on the sky hands back to the readout. Loaded on its own so the rest of Home never needs Skia.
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
interface Env { sky: SkRuntimeEffect; sprite: SkRuntimeEffect; w: number; h: number; dark: boolean; side: number }

export function AuroraCanvas(p: AuroraCanvasProps) {
  const { motion, width, dpr, mode, colors, levels, glow, paused, pager } = p;
  const scene = useRef<AuroraScene | null>(null);
  const lastSel = useRef(p.sel), lastKey = useRef(p.values.join());
  const raf = useRef(0);
  // `owed`: a frame was asked for (or cut short) while paused, so the return to Home draws one; otherwise the last frame stands.
  const live = useRef({ paused, dead: false, owed: false, rising: false });
  const drawRef = useRef<() => void>(() => {});
  const failed = useRef(false);

  // What the UI thread draws: the scene's shaders, the sky's uniforms, the lit points, the opening build's curtains and each day's.
  const env = useSharedValue<Env | null>(null);
  const sky = useSharedValue<number[] | null>(null);
  const sprites = useSharedValue<SpriteDraw[]>([]);
  const rise = useSharedValue<SkPicture | null>(null);
  const pics = useSharedValue<(SkPicture | null)[]>([null, null, null, null, null, null, null]);
  const picture = useDerivedValue(() => {
    const e = env.value;
    if (!e) return createPicture(() => {}, Skia.XYWHRect(0, 0, 1, 1));
    const box = Skia.XYWHRect(0, 0, e.w, e.h);
    return createPicture(c => {
      const u = sky.value;
      if (u) { const paint = Skia.Paint(); paint.setShader(e.sky.makeShader(u)); c.drawRect(box, paint); }
      const r = rise.value;
      if (r) c.drawPicture(r);
      else {
        // Each day on the strip, moved and faded as a whole. In the dark the curtains add light to the sky, so the faded copy does too.
        const s = pager.strip.value, at = pager.vc.value, ps = pics.value;
        // A place a new day took while it was in view cross-fades from the day it replaced (day-pager.ts, `was`).
        const t = pager.swap.value;
        const drawDay = (pic: SkPicture | null, d: number, f: number) => {
          if (!pic || f < 0.002) return;
          const x = d * e.side;
          if (f > 0.998 && Math.abs(x) < 0.01) { c.drawPicture(pic); return; }
          const lp = Skia.Paint(); lp.setAlphaf(f); lp.setBlendMode(e.dark ? BlendMode.Plus : BlendMode.SrcOver);
          c.save(); c.translate(x, 0); c.saveLayer(lp); c.drawPicture(pic); c.restore(); c.restore();
        };
        for (const L of s.layers) {
          const d = L.v - at, f = pagerFade(d);
          if (L.was !== undefined && t < 1) { drawDay(ps[L.was], d, f * (1 - t)); drawDay(ps[L.day], d, f * t); }
          else drawDay(ps[L.day], d, f);
        }
      }
      for (const sp of sprites.value) {
        const paint = Skia.Paint(); paint.setShader(e.sprite.makeShader(sp.u));
        c.save(); c.translate(sp.x, sp.y); c.drawRect(Skia.XYWHRect(0, 0, SPRITE_BOX, SPRITE_BOX), paint); c.restore();
      }
    }, box);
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
    if (!scene.current) return;
    picFor(sel); publish();
    const q = queue.current;
    q.order = [sel - 1, sel + 1, sel - 2, sel + 2, sel - 3, sel + 3, sel - 4, sel + 4, sel - 5, sel - 6].filter(d => d >= 0 && d <= 6);
    const step = () => {
      q.timer = 0;
      if (live.current.dead || !scene.current) return;
      if (live.current.paused || live.current.rising) { q.timer = setTimeout(step, 250); return; }
      const week = weekRef.current;
      while (q.order.length) {
        const d = q.order.shift()!, v = week[d];
        if (v && !drawn.current.has(v.join())) { picFor(d); publish(); break; }
      }
      if (q.order.length) q.timer = setTimeout(step, 100);
    };
    if (q.timer) clearTimeout(q.timer);
    q.timer = setTimeout(step, 32);
  };

  const invalidate = () => {
    if (live.current.paused) { live.current.owed = true; return; }
    if (!raf.current && !live.current.dead) raf.current = requestAnimationFrame(() => drawRef.current());
  };
  // Kept current at commit, before the effects below run and before any frame can fire.
  useLayoutEffect(() => {
    live.current.paused = paused;
    drawRef.current = () => {
      raf.current = 0;
      const sc = scene.current;
      if (!sc || live.current.paused || live.current.dead) return;
      const { f, busy } = motion.frame(performance.now());
      put(sky, sc.skyUniforms(f));
      put(sprites, sc.sprites(f));
      if (f.entering) { live.current.rising = true; put(rise, sc.recordRise(f)); }
      else if (live.current.rising) { live.current.rising = false; prepare(lastSel.current); put(rise, null); }
      if (busy) invalidate(); else motion.rest();
    };
  });

  // The scene follows the width, theme and detail; a new scene draws the current day without its build.
  const firstDay = useRef(true);
  useEffect(() => {
    let sc: AuroraScene | null = null;
    try { sc = new AuroraScene(Skia, { w: width, dpr, mode, colors, levels, glow }); } catch { sc = null; }
    if (!sc || !sc.ok) { if (!failed.current) { failed.current = true; p.onFail(); } return; }
    sc.setData(p.values);
    scene.current = sc;
    drawn.current.clear();
    put(env, { sky: sc.skyEffect!, sprite: sc.spriteEffect!, w: sc.w, h: sc.h, dark: mode === 'dark', side: width * PAGER.side });
    motion.setKick(invalidate);
    motion.setWidth(width);
    if (firstDay.current) { firstDay.current = false; motion.start({ values: p.values, rest: p.rest }, performance.now(), p.calm, p.sel); }
    if (motion.entering) { live.current.rising = true; publish(); } else { live.current.rising = false; put(rise, null); prepare(p.sel); }
    invalidate();
    return () => { if (scene.current === sc) scene.current = null; };
  }, [width, dpr, mode, colors, levels, glow]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new day: the strip moves to it on the UI thread (unless a swipe already moved it) while the arcs and numbers ease to it.
  // A change within the day, Reduce Motion and the opening build swap at once.
  useEffect(() => {
    const key = p.values.join();
    if (key === lastKey.current && p.sel === lastSel.current) return;
    const dir = Math.sign(p.sel - lastSel.current), sel = p.sel;
    lastKey.current = key; lastSel.current = sel;
    const sc = scene.current;
    if (!sc) return;
    sc.setData(p.values);
    const slide = p.animate && !p.reduceMotion && !motion.entering && dir !== 0;
    motion.setDay({ values: p.values, rest: p.rest }, p.animate, performance.now(), sel, slide);
    if (!motion.entering) { picFor(sel); publish(); }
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
