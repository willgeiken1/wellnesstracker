import { pk, RIDGE_LEVELS, ridgeGeom, ridgeLayer, type RidgeColors, waveOf } from './ridge-scene';

/**
 * Ridgeline's week as one mountain range (mockup v26, mapstyles.js "Walk the range"): each day is one hero's width of it with its
 * three peaks, later days to the right, and past the first day and today it runs out into a low plain. A walk between days only
 * moves the range, so it is worked out here once per week's data, as the outlines the phone's canvas turns into paths:
 *
 * - the front ridge, in world space (day d spans d*W..(d+1)*W), shifted by the walk's position on the UI thread;
 * - each far range in its own space (it slides at its parallax pf), once with no day's echo and once with each day's. A far range
 *   only ever carries the echo of the two days either side of the walk, faded by how near each is, which is exactly the blend of
 *   those two outlines, so the UI thread interpolates them (Skia's Path.Interpolate) instead of working out any point;
 * - every summit's height, for the goal ticks and lit summits.
 *
 * At rest on a day the same outlines cover only that day's view (`liveRange`), so a change within the day (the opening build, a
 * quick log) can ease frame by frame and land on exactly the range a walk then moves.
 */
export interface DayShape { v: readonly number[]; met: readonly number[]; rest: readonly boolean[] }
/** An outline: y at x0, x0 + 2, x0 + 4 ... */
export interface Outline { x0: number; ys: Float64Array }
export interface FarRange { kk: number; pf: number; col: string; sw: number; x0: number; x1: number; base: Outline;
  /** With no day's echo, and with each day's (null until added), all on the same x steps so any two can be blended. */
  line: string; days: (string | null)[] }
export interface RangeShape { front: string; fx0: number; fx1: number; far: FarRange[]; summits: number[][] }

const STEP = 2;
/** How far past either end of the week a walk can be pulled (30% give on a drag up to a whole width, and a spring that never overshoots). */
const GIVE = 0.4;

const r2 = (n: number) => Math.round(n * 100) / 100;
/** An outline as SVG path data (Skia reads it in one call). */
export function pathData(o: Outline) {
  const { x0, ys } = o;
  let d = 'M' + r2(x0) + ' ' + r2(ys[0]);
  for (let i = 1; i < ys.length; i++) d += 'L' + r2(x0 + i * STEP) + ' ' + r2(ys[i]);
  return d;
}

/** The first step at or before x on a grid that starts at x0. */
const snap = (x: number, x0: number) => x0 + Math.floor((x - x0) / STEP) * STEP;

/** How far a peak's spread still moves an outline by a hundredth of a point (pk falls below 1e-5 past 6 spreads). */
const REACH = 6;
function frontOutline(x0: number, n: number, W: number, H: number, vOf: (d: number) => readonly number[] | null): Outline {
  const { yb, hg, sp, xs } = ridgeGeom(W, H), ys = new Float64Array(n);
  // Each peak adds its height only where it reaches.
  const d0 = Math.floor(x0 / W) - 1, d1 = Math.floor((x0 + (n - 1) * STEP) / W) + 1;
  for (let d = d0; d <= d1; d++) {
    const v = vOf(d);
    if (v) for (let j = 0; j < 3; j++) {
      if (!v[j]) continue;
      const c = d * W + xs[j], a = Math.max(0, Math.ceil((c - REACH * sp - x0) / STEP)), b = Math.min(n - 1, Math.floor((c + REACH * sp - x0) / STEP));
      for (let i = a; i <= b; i++) ys[i] += v[j] * hg * pk((x0 + i * STEP - c) / sp);
    }
  }
  const w1 = waveOf(3, 3), w2 = waveOf(1, 3);
  for (let i = 0; i < n; i++) { const h = ys[i], wx = (x0 + i * STEP) / W; ys[i] = yb - 1.5 - h - h * 0.05 * w1(wx * 30) - 2.4 * w2(wx * 7); }
  return { x0, ys };
}
/** The front ridge's height at world x, over every day's peaks near it (vOf gives day d's three values). */
export function frontAt(X: number, W: number, H: number, vOf: (d: number) => readonly number[] | null) {
  return frontOutline(X, 1, W, H, vOf).ys[0];
}
/** A far range kk in its own space with no echo. */
function farBase(kk: number, L: number, x0: number, n: number, W: number, H: number, K: RidgeColors): Outline {
  const { base, amp } = ridgeLayer(kk, L, ridgeGeom(W, H).yb, K), ys = new Float64Array(n), fq = (3.1 + kk * 0.45) / W, w = waveOf(10 + kk, 4);
  for (let i = 0; i < n; i++) ys[i] = base - amp * (0.5 + 0.5 * w((x0 + i * STEP) * fq));
  return { x0, ys };
}
/** The same range with day d's echo (v) taken out of it. */
function withEcho(o: Outline, kk: number, L: number, W: number, H: number, K: RidgeColors, d: number, v: readonly number[]): Outline {
  const { yb, hg, sp, xs } = ridgeGeom(W, H), { ech, sh, pf } = ridgeLayer(kk, L, yb, K), ys = new Float64Array(o.ys), n = ys.length, s = sp * 1.75;
  for (let j = 0; j < 3; j++) {
    if (!v[j]) continue;
    const c = pf * d * W + xs[j] + sh, a = Math.max(0, Math.ceil((c - REACH * s - o.x0) / STEP)), b = Math.min(n - 1, Math.floor((c + REACH * s - o.x0) / STEP));
    for (let i = a; i <= b; i++) ys[i] -= ech * v[j] * hg * pk((o.x0 + i * STEP - c) / s);
  }
  return { x0: o.x0, ys };
}

/** The whole week's range, without the far ranges' day echoes (addDay adds those, one day at a time). */
export function buildRange(W: number, H: number, days: readonly DayShape[], K: RidgeColors, detail: 0 | 1 | 2): RangeShape {
  const n = days.length, vOf = (d: number) => d >= 0 && d < n ? days[d].v : null;
  const fx0 = -4 - Math.ceil(GIVE * W / STEP) * STEP, fx1 = snap((n - 1 + GIVE) * W + W + 4, fx0) + STEP;
  const { xs, yb } = ridgeGeom(W, H), L = RIDGE_LEVELS[detail], out: FarRange[] = [];
  for (let kk = L; kk >= 1; kk--) {
    const { pf, col, sw } = ridgeLayer(kk, L, yb, K);
    const x0 = -4 - Math.ceil(GIVE * W * pf / STEP) * STEP, x1 = snap((n - 1 + GIVE) * W * pf + W + 4, x0) + STEP;
    const base = farBase(kk, L, x0, Math.round((x1 - x0) / STEP) + 1, W, H, K);
    out.push({ kk, pf, col, sw, x0, x1, base, line: pathData(base), days: days.map(() => null) });
  }
  return {
    front: pathData(frontOutline(fx0, Math.round((fx1 - fx0) / STEP) + 1, W, H, vOf)), fx0, fx1, far: out,
    summits: days.map((_, d) => xs.map(x => frontAt(d * W + x, W, H, vOf))),
  };
}
/** Adds day d's echo to every far range (a few milliseconds a day, so they are added nearest day first, apart). */
export function addDay(r: RangeShape, W: number, H: number, days: readonly DayShape[], K: RidgeColors, d: number) {
  const L = r.far.length;
  for (const f of r.far) if (!f.days[d]) f.days[d] = pathData(withEcho(f.base, f.kk, L, W, H, K, d, days[d].v));
}

/**
 * The range as day `sel` shows it at rest, with that day's values `v` (on their way to the day's own while they ease): the front
 * ridge and each far range over just the view, on the same steps as buildRange's, so where `v` is the day's own the two agree.
 */
export function liveRange(W: number, H: number, days: readonly DayShape[], sel: number, v: readonly number[], K: RidgeColors, detail: 0 | 1 | 2) {
  const n = days.length, vOf = (d: number) => d === sel ? v : d >= 0 && d < n ? days[d].v : null;
  const fx0 = -4 - Math.ceil(GIVE * W / STEP) * STEP, a = snap(sel * W - 4, fx0), b = snap(sel * W + W + 4, fx0) + STEP;
  const { xs } = ridgeGeom(W, H), L = RIDGE_LEVELS[detail], farOut: { line: string; x0: number; x1: number }[] = [];
  for (let kk = L; kk >= 1; kk--) {
    const { pf } = ridgeLayer(kk, L, ridgeGeom(W, H).yb, K), g0 = -4 - Math.ceil(GIVE * W * pf / STEP) * STEP;
    const x0 = snap(sel * W * pf - 4, g0), x1 = snap(sel * W * pf + W + 4, g0) + STEP;
    farOut.push({ line: pathData(withEcho(farBase(kk, L, x0, Math.round((x1 - x0) / STEP) + 1, W, H, K), kk, L, W, H, K, sel, v)), x0, x1 });
  }
  return { front: pathData(frontOutline(a, Math.round((b - a) / STEP) + 1, W, H, vOf)), fx0: a, fx1: b, far: farOut, summits: xs.map(x => frontAt(sel * W + x, W, H, vOf)) };
}
export type LiveRange = ReturnType<typeof liveRange>;

/** Every day of the week once, nearest to day s first (the earlier of two equally near days first), so building the rest of the
 *  range in this order reaches each day whichever day is selected. */
export function nearestFirst(s: number, n: number): number[] {
  return Array.from({ length: n }, (_, d) => d).sort((a, b) => Math.abs(a - s) - Math.abs(b - s) || a - b);
}
