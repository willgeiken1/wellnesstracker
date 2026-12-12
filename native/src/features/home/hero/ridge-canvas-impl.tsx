import { BlendMode, BlurStyle, Canvas, PaintStyle, Picture, Skia, StrokeCap, StrokeJoin, TileMode, createPicture, vec, type SkColor, type SkMaskFilter, type SkPath, type SkPathEffect, type SkShader } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef, useState } from 'react';
import { runOnJS, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { addDay, buildRange, liveRange, nearestFirst, type DayShape } from './ridge-range';
import { ridgeGeom, ridgeStops, type RidgeColors } from './ridge-scene';

/**
 * Ridgeline's range, drawn on the UI thread (mockup v26, "Walk the range"). The week's range is worked out once per week's data
 * (ridge-range.ts) into paths; a walk between days only moves them: the front ridge with the finger, each far range by its
 * parallax, its echo blended between the two days either side, and every summit's goal tick and light faded by how near its day
 * is. So a swipe, its glide and a day picked in the week cost the JS thread nothing per frame. While the day's own values ease
 * (the opening build, a quick log) the view's outlines are worked out each frame instead (`live`), on the same steps.
 * Loaded on its own so the rest of Home never needs Skia. Anything that goes wrong while the range is worked out or drawn is
 * caught here and reported (`onFail`), so Home can show the still picture instead of stopping the app (walk-guard.ts).
 */
export interface RidgeLive { v: number[]; met: number[]; r: number }
export interface RidgeCanvasProps {
  width: number; height: number; K: RidgeColors; detail: 0 | 1 | 2; glow: number;
  /** Each day of the week's peaks, a week ago (0) to today (6). */
  days: readonly DayShape[]; sel: number;
  /** Where the view stands along the week, in days (fractional mid walk); `f` each pillar's focus, `ta` the words' reveal. */
  cam: SharedValue<number>; f: SharedValue<number[]>; ta: SharedValue<number>;
  /** The day's values while they ease to its own, and the opening build's reveal; null at rest. */
  live: RidgeLive | null;
  /** Told when the range can't be worked out or drawn. */
  onFail?: () => void;
}

interface FarPaths { pf: number; col: SkColor; sw: number; x0: number; x1: number;
  /** [no day, day 0 .. 6]: the range's outline and its fill down to the foot; a day not yet worked out is null. */ line: (SkPath | null)[]; fill: (SkPath | null)[] }
interface Peak { v: number; met: number; rest: boolean }
interface Geo {
  W: number; H: number; yb: number; gy: number; xs: number[]; gl: number;
  bg: SkColor; muted: number[]; c: number[][];
  front: SkPath; frontFill: SkPath; far: FarPaths[]; peaks: Peak[][]; summits: number[][];
  line: SkShader; fill: SkShader; blur4: SkMaskFilter; blur3: SkMaskFilter; dots: SkPathEffect;
}
interface Live { sel: number; front: SkPath; frontFill: SkPath; far: { line: SkPath; fill: SkPath }[]; met: number[]; summits: number[]; r: number }

const rgb = (h: string) => { const c = Skia.Color(h); return [c[0], c[1], c[2]]; };
/** An outline's fill: down to the foot of the scene at both ends. */
function fillOf(line: SkPath, x0: number, x1: number, H: number) {
  'worklet';
  return Skia.PathBuilder.MakeFromPath(line).lineTo(x1, H).lineTo(x0, H).close().build();
}
/** An outline's path; an outline Skia can't read is an error, so it never reaches a path's builder as nothing. */
const path = (d: string) => {
  const p = Skia.Path.MakeFromSVGString(d);
  if (!p) throw new Error('Ridgeline outline could not be read');
  return p;
};

export function RidgeCanvas(p: RidgeCanvasProps) {
  const { width: W, height: H, K, detail, glow, days, sel, cam, f, ta, live } = p;
  const failRef = useRef(p.onFail);
  useEffect(() => { failRef.current = p.onFail; });
  // Stable, so the UI thread can report through it; reports once.
  const [fail] = useState(() => { let told = false; return () => { if (!told) { told = true; failRef.current?.(); } }; });
  const geo = useSharedValue<Geo | null>(null);
  const liveSV = useSharedValue<Live | null>(null);
  const daysKey = days.map(d => d.v.join() + d.met.join() + d.rest.join()).join('|');
  const selRef = useRef(sel);
  useEffect(() => { selRef.current = sel; }, [sel]);

  // The week's range: the front ridge and every far range now, each day's echo nearest day first, a day at a time.
  const shared = useMemo(() => {
    const G = ridgeGeom(W, H), S = ridgeStops(K);
    const line = Skia.Shader.MakeLinearGradient(vec(0, 0), vec(W, 0), S.colors.map(c => Skia.Color(c)), S.pos, TileMode.Repeat);
    const veil = Skia.Shader.MakeLinearGradient(vec(0, G.top - 6), vec(0, G.yb + 46), [Skia.Color(`rgba(255,255,255,${K.dk ? 0.2 : 0.14})`), Skia.Color('rgba(255,255,255,0)')], null, TileMode.Clamp);
    return { G, line, fill: Skia.Shader.MakeBlend(BlendMode.DstIn, line, veil), blur4: Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 4, true),
      blur3: Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 3, true), dots: Skia.PathEffect.MakeDash([0.01, 3.2], 0) };
  }, [W, H, K]);
  const buildWeek = () => {
    const r = buildRange(W, H, days, K, detail), { G } = shared;
    const far: FarPaths[] = r.far.map(l => {
      const base = path(l.line);
      return { pf: l.pf, col: Skia.Color(l.col), sw: l.sw, x0: l.x0, x1: l.x1, line: [base, ...days.map(() => null)], fill: [fillOf(base, l.x0, l.x1, H), ...days.map(() => null)] };
    });
    const front = path(r.front);
    const g: Geo = { W, H, yb: G.yb, gy: G.gy, xs: G.xs, gl: glow * (K.dk ? 1 : 0.55), bg: Skia.Color(K.bg), muted: rgb(K.muted), c: K.c.map(rgb),
      front, frontFill: fillOf(front, r.fx0, r.fx1, H), far, summits: r.summits,
      peaks: days.map(D => [0, 1, 2].map(j => ({ v: D.v[j], met: D.met[j], rest: D.rest[j] }))),
      line: shared.line, fill: shared.fill, blur4: shared.blur4, blur3: shared.blur3, dots: shared.dots };
    const add = (d: number) => {
      if (d < 0 || d >= days.length || far[0]?.line[d + 1]) return false;
      addDay(r, W, H, days, K, d);
      r.far.forEach((l, i) => { const ln = path(l.days[d]!); far[i].line[d + 1] = ln; far[i].fill[d + 1] = fillOf(ln, l.x0, l.x1, H); });
      return true;
    };
    const s0 = selRef.current;
    [s0, s0 - 1, s0 + 1].forEach(add);
    geo.value = { ...g, far: far.map(l => ({ ...l, line: l.line.slice(), fill: l.fill.slice() })) };
    // The rest of the week, nearest first, while the phone has a moment between them.
    let timer: ReturnType<typeof setTimeout> | 0 = 0, dead = false;
    const step = () => {
      timer = 0;
      if (dead) return;
      const d = nearestFirst(selRef.current, days.length).find(x => !far[0]?.line[x + 1]);
      if (d === undefined) return;
      try { add(d); } catch { fail(); return; }
      geo.value = { ...g, far: far.map(l => ({ ...l, line: l.line.slice(), fill: l.fill.slice() })) };
      timer = setTimeout(step, 60);
    };
    timer = setTimeout(step, 120);
    return () => { dead = true; if (timer) clearTimeout(timer); };
  };
  useEffect(() => {
    try { return buildWeek(); } catch { fail(); return undefined; }
  }, [W, H, K, detail, glow, daysKey, shared]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the day's values ease, the view's outlines follow them; the same values reuse the last outlines.
  const lastLive = useRef<{ key: string; paths: Omit<Live, 'r' | 'met'> } | null>(null);
  useEffect(() => {
    if (!live) { liveSV.value = null; lastLive.current = null; return; }
    const key = `${W}|${H}|${detail}|${daysKey}|${sel}|${live.v.join()}`;
    if (lastLive.current?.key !== key) {
      try {
        const r = liveRange(W, H, days, sel, live.v, K, detail), front = path(r.front);
        lastLive.current = { key, paths: { sel, front, frontFill: fillOf(front, r.fx0, r.fx1, H), summits: r.summits,
          far: r.far.map(l => { const ln = path(l.line); return { line: ln, fill: fillOf(ln, l.x0, l.x1, H) }; }) } };
      } catch { liveSV.value = null; lastLive.current = null; fail(); return; }
    }
    liveSV.value = { ...lastLive.current.paths, met: live.met.slice(), r: live.r };
  }, [live, W, H, K, detail, daysKey, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const picture = useDerivedValue(() => {
    // A frame that can't be drawn shows nothing and reports it, so Home can show the still picture instead.
    try {
      const g = geo.value, lv = liveSV.value;
      if (!g) return createPicture(() => {}, Skia.XYWHRect(0, 0, 1, 1));
      const box = Skia.XYWHRect(0, 0, g.W, g.H), at = lv ? lv.sel : cam.value, camPx = at * g.W, fo = f.value, tr = ta.value;
      return createPicture(c => {
        const c01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;
        const smooth = (a: number, b: number, x: number) => { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
        const color = (k: number[], a: number) => Float32Array.of(k[0], k[1], k[2], a);
        const fillPaint = Skia.Paint(); fillPaint.setAntiAlias(true); fillPaint.setColor(g.bg);
        const stroke = (w: number) => { const s = Skia.Paint(); s.setAntiAlias(true); s.setStyle(PaintStyle.Stroke); s.setStrokeWidth(w); s.setStrokeJoin(StrokeJoin.Round); return s; };
        const L = g.far.length, rr = lv ? lv.r : 1;
        // Far ranges, back to front: each slides at its parallax and carries the echo of the days either side, by how near each is.
        for (let i = 0; i < L; i++) {
          const l = g.far[i];
          let line: SkPath | null, fill: SkPath | null;
          if (lv) { line = lv.far[i].line; fill = lv.far[i].fill; }
          else {
            const a = Math.floor(at), t = at - a, ia = a < 0 || a > 6 ? 0 : a + 1, ib = a + 1 < 0 || a + 1 > 6 ? 0 : a + 2;
            const la = l.line[ia] ?? l.line[0]!, lb = l.line[ib] ?? l.line[0]!;
            if (t < 1e-4 || la === lb) { line = la; fill = l.fill[ia] && l.line[ia] ? l.fill[ia] : l.fill[0]; }
            else { line = Skia.Path.Interpolate(la, lb, 1 - t); fill = line ? fillOf(line, l.x0, l.x1, g.H) : null; }
          }
          if (!line || !fill) continue;
          c.save(); c.translate(-camPx * l.pf, 0);
          c.drawPath(fill, fillPaint);
          const s = stroke(l.sw); s.setColor(l.col);
          const k = L - i, show = c01(rr * 1.5 - (L - k) * 0.06);
          if (show >= 0.999) c.drawPath(line, s);
          else if (show > 0.001) { const tl = Skia.Path.Trim(line, 0, show, false); if (tl) c.drawPath(tl, s); }
          c.restore();
        }
        // The front ridge, its colour repeating every day's width.
        const fr = c01(rr * 1.25 - 0.08), front = lv ? lv.front : g.front;
        c.save(); c.translate(-camPx, 0);
        c.drawPath(lv ? lv.frontFill : g.frontFill, fillPaint);
        if (fr > 0.001) { const fp = Skia.Paint(); fp.setAntiAlias(true); fp.setShader(g.fill); fp.setAlphaf(fr); c.drawPath(lv ? lv.frontFill : g.frontFill, fp); }
        const drawn = fr >= 0.999 ? front : fr > 0.001 ? Skia.Path.Trim(front, 0, fr, false) : null;
        if (drawn) {
          if (g.gl > 0.01) { const gp = stroke(2.5); gp.setShader(g.line); gp.setAlphaf(g.gl * 0.55); gp.setMaskFilter(g.blur4); c.drawPath(drawn, gp); }
          const sp = stroke(1.5); sp.setShader(g.line); sp.setStrokeCap(StrokeCap.Round); c.drawPath(drawn, sp);
        }
        // Goal ticks, plumb lines and summits: every day near the view, faded by how near it is; a met goal lights as its day arrives.
        for (let d = Math.floor(at) - 1; d <= Math.ceil(at) + 1; d++) {
          if (d < 0 || d >= g.peaks.length) continue;
          const near = c01(1 - Math.abs(d - at));
          for (let j = 0; j < 3; j++) {
            const P = g.peaks[d][j];
            if (P.rest) continue;
            const X = d * g.W + g.xs[j], sx = X - camPx;
            if (sx < -30 || sx > g.W + 30) continue;
            const mine = lv && d === lv.sel, py = mine ? lv.summits[j] : g.summits[d][j];
            const m = mine ? lv.met[j] : P.met * smooth(0.3, 0.9, near), a = tr * (0.3 + 0.7 * near) * fo[j], k = g.c[j];
            if (a < 0.002) continue;
            const layer = a < 0.999;
            if (layer) { const lp = Skia.Paint(); lp.setAlphaf(a); c.saveLayer(lp); }
            const tick = stroke(1); tick.setStrokeCap(StrokeCap.Round);
            tick.setColor(color([g.muted[0] + (k[0] - g.muted[0]) * m, g.muted[1] + (k[1] - g.muted[1]) * m, g.muted[2] + (k[2] - g.muted[2]) * m], 0.75 + 0.25 * m));
            c.drawLine(X - 9, g.gy, X + 9, g.gy, tick);
            if (py - g.gy > 5 && m < 0.99) {
              const pl = stroke(1); pl.setStrokeCap(StrokeCap.Round); pl.setPathEffect(g.dots); pl.setColor(color(k, 0.7 * (1 - m)));
              c.drawLine(X, g.gy + 4, X, py - 5, pl);
            }
            const dot = Skia.Paint(); dot.setAntiAlias(true);
            if (m > 0.01) {
              if (g.gl > 0.01) { const gp = Skia.Paint(); gp.setAntiAlias(true); gp.setColor(color(k, g.gl * 0.7 * m)); gp.setMaskFilter(g.blur3); c.drawCircle(X, py, 6, gp); }
              const ring = stroke(0.75); ring.setColor(color(k, 0.45)); c.drawCircle(X, py, 6.5 * m, ring);
              dot.setColor(color(k, 1)); c.drawCircle(X, py, 2.8 * m, dot);
            } else { dot.setColor(color(k, 1)); c.drawCircle(X, py, 1.6, dot); }
            if (layer) c.restore();
          }
        }
        c.restore();
      }, box);
    } catch {
      runOnJS(fail)();
      return createPicture(() => {}, Skia.XYWHRect(0, 0, 1, 1));
    }
  });

  return <Canvas style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Picture picture={picture} />
  </Canvas>;
}
export default RidgeCanvas;
