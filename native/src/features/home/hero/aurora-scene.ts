import { BlendMode, VertexMode, type SkCanvas, type SkPicture, type SkRuntimeEffect, type Skia as SkiaApi } from '@shopify/react-native-skia';
import { CEN, CH, R, arcAt, fit, limb, place, sphere, toScreen, type ArcPt, type Cam, type V3 } from './camera';
import { HILLS, c01, field, fieldData, isolines, levelValue, pillarH, type Triple } from './field';
import { SKY_SKSL, SPRITE_SKSL } from './shaders';
import { REST_PHASE } from './motion';
import { hexRgb, tones, type HeroColors } from './tones';

/**
 * The Aurora hero, drawn with Skia: one runtime shader for the globe, sky and limb gauge; the isobar curtains as one mesh of
 * coloured triangles; and the lit points of met goals. Each day's curtains are drawn once at rest into a picture (recordDay),
 * which the canvas moves and fades on the UI thread for a day change (day-pager.ts); only the opening build draws them frame by
 * frame. The sky and the lit points are worked out here as shader uniforms and drawn by the canvas. Everything here is plain
 * state and drawing, so the same code renders on a phone, on the web and in a check with CanvasKit.
 */
export type Sk = typeof SkiaApi;
/** Gauge arcs in screen order (Training, Sleep, Food), as fractions of the hero's width; SLOT maps each arc to its pillar. */
export const SLOT = [0, 2, 1] as const;
export const SEG: readonly (readonly [number, number])[] = [[0.07, 0.335], [0.37, 0.63], [0.665, 0.93]];
export const HERO_H = 352;
const AIR_K: V3 = [0.95, 0.3, 0.1];

export interface SceneFrame {
  /** Globe surfacing 0..1, rim reveal 0..1, gauge 0..1, field grow 0..1. */
  globe: number; rim: number; gauge: number; grow: number;
  /** The opening build's curtains: their rise (0..2, 1.05 is fully up). */
  curT: number;
  phase: number; yaw: number;
  /** Per pillar (Training, Food, Sleep): arc fill 0..1, met light 0..1, ignition 0..1, rest. Focus dim per screen arc. */
  fill: Triple; lit: Triple; ign: Triple; rest: Triple; dim: Triple;
  /** Values the globe's colour wash and seeds follow (they spring between days). */
  values: Triple;
  /** The all met join: front of the light in points (-100 none, 1e4 done) and its glint. */
  join: number; joinGlint: number;
}
interface Curtain {
  n: number; pos: Float32Array; up: Float32Array; side: Float32Array; s: Float32Array; k: Float32Array; w: Float32Array; lines: { start: number; n: number; closed: boolean }[];
  tint?: { key: string; r: Float64Array; g: Float64Array; b: Float64Array; lv: Float64Array; top: Float64Array };
}

/** The row under a curtain's base in the dark: black, opaque. One shared colour, as Skia only reads it. */
const BLACK = Float32Array.of(0, 0, 0, 1);
const smooth = (a: number, b: number, x: number) => { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const outCubic = (x: number) => 1 - Math.pow(1 - c01(x), 3);
/** A lit point: where its 70 pt box sits and its shader's uniforms. */
export interface SpriteDraw { x: number; y: number; u: number[] }
export const SPRITE_BOX = 70;
/** Built curtains kept for reuse: the week and a few more, so going back to a day never rebuilds its isobars. */
const KEEP = 10;

export class AuroraScene {
  readonly w: number; readonly h = HERO_H; dpr: number; mode: 'dark' | 'light';
  cam!: Cam; arc: ArcPt[] = []; camD = 3; camTy = 0;
  levels: number; glow: number;
  private sky: SkRuntimeEffect | null; private sprite: SkRuntimeEffect | null;
  private col: HeroColors; private cur: Curtain | null = null;
  private built = new Map<string, Curtain>();
  private seeds: Triple = [1, 1, 1]; private peaks: Triple = [0, 0, 0];

  constructor(private Sk: Sk, o: { w: number; dpr: number; mode: 'dark' | 'light'; colors: Record<string, string>; levels?: number; glow?: number }) {
    this.w = o.w; this.dpr = Math.min(3, o.dpr || 1); this.mode = o.mode; this.levels = o.levels ?? 9; this.glow = o.glow ?? 1;
    this.col = tones(o.colors, o.mode);
    this.sky = Sk.RuntimeEffect.Make(SKY_SKSL); this.sprite = Sk.RuntimeEffect.Make(SPRITE_SKSL);
    const f = fit(this.w, this.h); this.camD = f.camD; this.camTy = f.camTy;
    this.cam = place(this.camD, this.camTy, 0, this.w, this.h); this.arc = limb(this.cam);
  }
  /** True when the device can run the hero's shaders. */
  get ok() { return !!this.sky && !!this.sprite; }
  /** The sky's and the lit points' shaders, for the canvas to draw with on the UI thread. */
  get skyEffect() { return this.sky; }
  get spriteEffect() { return this.sprite; }
  /** The shown day's data: its curtains (for the opening build), the sky's seeds and the summits' heights. */
  setData(values: Triple) {
    const data = fieldData(values);
    this.cur = this.curtain(values, data);
    this.seeds = [values[0] > 0 ? 0 : 1, values[1] > 0 ? 0 : 1, values[2] > 0 ? 0 : 1];
    this.peaks = [0, 1, 2].map(i => data.pillars[i].value > 0 ? data.pillars[i].value + 0.07 : 0) as unknown as Triple;
  }
  /** A day's curtains, built once and kept. */
  private curtain(values: Triple, data = fieldData(values)) {
    const key = values.join();
    let c = this.built.get(key);
    if (c) { this.built.delete(key); this.built.set(key, c); return c; }
    c = this.buildCurtains(data);
    this.built.set(key, c);
    if (this.built.size > KEEP) this.built.delete(this.built.keys().next().value as string);
    return c;
  }
  /** One day's curtains fully up and still, as a picture in hero points. */
  recordDay(values: Triple): SkPicture {
    return this.record(c => this.drawCurtain(c, this.curtain(values), place(this.camD, this.camTy, 0, this.w, this.h), 2, 1, REST_PHASE));
  }
  /** The opening build's curtains at one frame. */
  recordRise(f: SceneFrame): SkPicture | null {
    const cur = this.cur;
    if (!cur) return null;
    return this.record(c => this.drawCurtain(c, cur, place(this.camD, this.camTy, f.yaw, this.w, this.h), f.curT, 1, f.phase));
  }
  private record(draw: (c: SkCanvas) => void) {
    const rec = this.Sk.PictureRecorder(), c = rec.beginRecording(this.Sk.XYWHRect(0, 0, this.w, this.h));
    draw(c);
    return rec.finishRecordingAsPicture();
  }
  /** The limb at a hero x, for text and targets. */
  arcAt(x: number) { return arcAt(this.arc, x); }

  private buildCurtains(data: ReturnType<typeof fieldData>): Curtain {
    const iso = isolines({ L: this.levels, nx: 120, ny: 60, smooth: 1, fn: (x, y) => field(x, y, data) });
    const pos: number[] = [], up: number[] = [], side: number[] = [], ss: number[] = [], kk: number[] = [], ww: number[] = [], lines: Curtain['lines'] = [];
    for (const lv of iso) for (const ln of lv.lines) {
      const p = ln.pts, n = p.length / 2;
      if (n < 3) continue;
      lines.push({ start: ss.length, n, closed: ln.closed });
      let s = 0;
      for (let i = 0; i < n; i++) {
        const x = p[i * 2], y = p[i * 2 + 1];
        const ia = ln.closed ? (i - 1 + n) % n : Math.max(0, i - 1), ib = ln.closed ? (i + 1) % n : Math.min(n - 1, i + 1);
        if (i > 0) { const dx = (x - p[i * 2 - 2]) * 2, dy = y - p[i * 2 - 1]; s += Math.sqrt(dx * dx + dy * dy); }
        const sp = sphere(x, y, lv.level);
        let tx = (p[ib * 2] - p[ia * 2]) * 2, tz = p[ib * 2 + 1] - p[ia * 2 + 1];
        const tl = Math.sqrt(tx * tx + tz * tz) || 1; tx /= tl; tz /= tl;
        const u = sp.n;
        let wa = pillarH(data.pillars[0], 0, x, y), wb = pillarH(data.pillars[1], 1, x, y), wc = pillarH(data.pillars[2], 2, x, y);
        wa *= wa; wb *= wb; wc *= wc; const sum = wa + wb + wc || 1;
        pos.push(...sp.p); up.push(...u); side.push(u[1] * tz, u[2] * tx - u[0] * tz, -u[1] * tx); ss.push(s); kk.push(lv.k); ww.push(wa / sum, wb / sum, wc / sum);
      }
    }
    return { n: ss.length, pos: new Float32Array(pos), up: new Float32Array(up), side: new Float32Array(side), s: new Float32Array(ss), k: new Float32Array(kk), w: new Float32Array(ww), lines };
  }

  /** The sky's shader uniforms at one frame (the globe, the limb gauge and its fills). */
  skyUniforms(f: SceneFrame): number[] {
    const cam = place(this.camD, this.camTy, f.yaw, this.w, this.h); this.cam = cam;
    return this.uniforms(cam, f);
  }

  private uniforms(cam: Cam, f: SceneFrame): number[] {
    const c = this.col, dk = this.mode === 'dark', P = (h: string) => hexRgb(h);
    const gc = SLOT.map(i => P(c.pillar[i]));
    const bySlot = (t: Triple) => SLOT.map(i => t[i]);
    return [
      this.w, this.h, this.dpr,
      ...cam.pos, ...cam.right, ...cam.up, ...cam.fwd, cam.tanY * cam.aspect, cam.tanY,
      ...CEN, R,
      dk ? 1 : 0, f.rim, f.globe, f.grow,
      ...P(c.pillar[0]), ...P(c.pillar[1]), ...P(c.pillar[2]),
      ...f.values, ...this.seeds,
      ...P(c.base), ...P(c.limb), ...P(c.air), ...P(c.air2), ...P(c.grid),
      SEG[0][0], SEG[1][0], SEG[2][0], SEG[0][1], SEG[1][1], SEG[2][1],
      ...bySlot(f.fill), ...bySlot(f.lit), ...bySlot(f.rest),
      ...gc[0], ...gc[1], ...gc[2],
      f.gauge, this.w, ...f.dim, f.join, f.joinGlint,
      ...AIR_K, this.glow,
    ];
  }

  /** One curtain mesh: each isobar rises as a ribbon, its base a bright line with a short glow, its face a soft falloff. */
  private drawCurtain(canvas: SkCanvas, c: Curtain, cam: Cam, uT: number, fade: number, phase: number) {
    const Sk = this.Sk, dk = this.mode === 'dark', dpr = this.dpr, col = this.col;
    const pc = [hexRgb(col.pillar[0]), hexRgb(col.pillar[1]), hexRgb(col.pillar[2])], hi = hexRgb(col.hi), ink = hexRgb(col.ink);
    // Rows up each column: the line and its glow at fixed distances in points, then the face at fractions of its height.
    // A row just under the base fades the line out below it, so the line is anti-aliased on both sides.
    const GLOW = [0, 0.5, 1.1, 2.2, 4.5, 9], FACE = [0.22, 0.45, 0.7, 1], UNDER = 0.7;
    const ROWS = 1 + GLOW.length + FACE.length;
    const bx = new Float32Array(c.n), by = new Float32Array(c.n), tx = new Float32Array(c.n), ty = new Float32Array(c.n), g = new Float32Array(c.n);
    for (let i = 0; i < c.n; i++) {
      const k = c.k[i], s = c.s[i], top = k >= 8.5 ? 1 : 0;
      let gi = c01((uT - (k - 1) * 0.07) / 0.44); gi = 1 - Math.pow(1 - gi, 3); g[i] = gi;
      const hm = 0.74 + 0.16 * Math.sin(s * 9 + phase + k * 1.7) + 0.10 * Math.sin(s * 23 - phase * 1.6 + k);
      const ch = CH * (0.42 + 0.58 * k / 9) * hm * (1 + 0.35 * top) * (0.35 + 0.65 * fade);
      const wob = gi * 0.016 * Math.sin(s * 6 + phase * 0.8 + k * 2.1), o = i * 3;
      const P: V3 = [c.pos[o], c.pos[o + 1], c.pos[o + 2]];
      const T: V3 = [P[0] + c.up[o] * ch * gi + c.side[o] * wob, P[1] + c.up[o + 1] * ch * gi + c.side[o + 1] * wob, P[2] + c.up[o + 2] * ch * gi + c.side[o + 2] * wob];
      const b = toScreen(cam, P), t = toScreen(cam, T);
      bx[i] = b.x; by[i] = b.y; tx[i] = t.x; ty[i] = t.y;
    }
    let positions: { x: number; y: number }[] = [], colors: Float32Array[] = [], indices: number[] = [];
    const paint = Sk.Paint();
    paint.setBlendMode(dk ? BlendMode.Plus : BlendMode.SrcOver);
    // Skia indexes vertices with 16 bits, so the mesh goes out in batches.
    const flush = () => {
      if (positions.length) canvas.drawVertices(Sk.MakeVertices(VertexMode.Triangles, positions, null, colors, indices, true), BlendMode.Dst, paint);
      positions = []; colors = []; indices = [];
    };
    // Per point, what does not move from frame to frame: the pillar colour mix, the level and whether it is the top line.
    const tint = this.tints(c, pc);
    // The row heights in order: the one under the base, the glow rows (which crowd towards the base as the curtain grows)
    // merged with the face rows. Reused for every point instead of a new sorted list each time.
    const vs = new Float64Array(ROWS);
    for (const ln of c.lines) {
      if (positions.length + ln.n * ROWS > 60000) flush();
      const base = positions.length;
      for (let j = 0; j < ln.n; j++) {
        const i = ln.start + j, top = tint.top[i], lv = tint.lv[i], vG = g[i] * fade;
        const hx = tx[i] - bx[i], hy = ty[i] - by[i], hl = Math.hypot(hx, hy);
        // seen edge on, a ribbon is thinner than a pixel and would sparkle: fade it as its length along the line crowds
        const ia = ln.start + (ln.closed ? (j - 1 + ln.n) % ln.n : Math.max(0, j - 1)), ib = ln.start + (ln.closed ? (j + 1) % ln.n : Math.min(ln.n - 1, j + 1));
        let dsv = c.s[ib] - c.s[ia];
        if (dsv <= 0) dsv = 2 * Math.abs(j > 0 ? c.s[i] - c.s[i - 1] : c.s[ib] - c.s[i]) || 1e-6;
        const Bx = (bx[ib] - bx[ia]) / dsv, By = (by[ib] - by[ia]) / dsv;
        const pxPerS = hl > 0.05 ? Math.abs(Bx * hy - By * hx) / hl : Math.hypot(Bx, By);
        const eo = smooth(5, 22, pxPerS);
        const cr = tint.r[i], cg = tint.g[i], cb = tint.b[i];
        const tall = hl > 0.01;
        vs[0] = tall ? -UNDER / hl : 0;
        for (let a = 0, b = 0, o = 1; o < ROWS; o++) {
          const gv = a < GLOW.length ? (tall ? Math.min(1, GLOW[a] / hl) : 0) : Infinity;
          if (b >= FACE.length || gv <= FACE[b]) { vs[o] = gv; a++; } else { vs[o] = FACE[b]; b++; }
        }
        // The first row is the smallest: below the base, or 0 for a curtain flat on the globe.
        const m = vG * eo, cw = (0.5 + 0.5 * top) * dpr, glowD = (2.6 + 2 * top) * dpr;
        const ht = 0.35 + 0.25 * lv + 0.15 * top, li = (0.75 + 0.4 * lv) * (1 + 1.2 * top), q = (0.28 + 0.14 * lv) * (1 + 0.25 * top);
        const it = 0.18 - 0.18 * top, ir = cr + (ink[0] - cr) * it, ig = cg + (ink[1] - cg) * it, ib2 = cb + (ink[2] - cb) * it;
        for (let o = 0; o < ROWS; o++) {
          const v = vs[o];
          positions.push({ x: bx[i] + hx * v, y: by[i] + hy * v });
          // In the dark the row under the base is always black and opaque: nothing to work out.
          if (dk && v < 0) { colors.push(BLACK); continue; }
          const under = v < 0 ? 0 : 1;
          const dpx = Math.max(0, v) * hl * dpr;
          const core = 1 - smooth(cw, cw + 1.2, dpx), glowL = Math.exp(-dpx / glowD);
          const fall = Math.pow(Math.max(0, 1 - v), 1.9) * smooth(0, 0.05, v + 0.02), lower = Math.exp(-v * 9), cur = fall * 0.62 + lower * 0.5;
          const hiT = smooth(0.25, 0.95, v) * 0.55, ccr = cr + (hi[0] - cr) * hiT, ccg = cg + (hi[1] - cg) * hiT, ccb = cb + (hi[2] - cb) * hiT;
          let r: number, gg: number, bb: number, a: number;
          if (dk) {
            r = ((cr + (1 - cr) * ht) * core * 1.15 + cr * glowL * 0.42) * li + ccr * cur * q;
            gg = ((cg + (1 - cg) * ht) * core * 1.15 + cg * glowL * 0.42) * li + ccg * cur * q;
            bb = ((cb + (1 - cb) * ht) * core * 1.15 + cb * glowL * 0.42) * li + ccb * cur * q;
            const mu = m * under; r *= mu; gg *= mu; bb *= mu; a = 1;
          } else {
            const la = c01(core * (0.78 + 0.22 * lv + 0.3 * top)), ca = c01(cur * (0.17 + 0.07 * lv) * (1 + 0.35 * top) + glowL * (0.08 + 0.12 * top));
            a = (la + ca * (1 - la)) * vG * eo * under;
            const pr = ir * la + ccr * ca * (1 - la), pg = ig * la + ccg * ca * (1 - la), pb = ib2 * la + ccb * ca * (1 - la);
            const al = la + ca * (1 - la) || 1;
            r = pr / al; gg = pg / al; bb = pb / al;
          }
          colors.push(Float32Array.of(c01(r), c01(gg), c01(bb), c01(a)));
        }
      }
      const cols = ln.closed ? ln.n : ln.n - 1;
      for (let j = 0; j < cols; j++) {
        const a0 = base + j * ROWS, b0 = base + ((j + 1) % ln.n) * ROWS;
        for (let r = 0; r < ROWS - 1; r++) indices.push(a0 + r, b0 + r, a0 + r + 1, a0 + r + 1, b0 + r, b0 + r + 1);
      }
    }
    flush();
  }

  /** Each point's pillar colour mix, level and top-line mark, worked out once per curtain and colours. */
  private tints(c: Curtain, pc: [number, number, number][]) {
    const key = pc.join();
    if (c.tint?.key === key) return c.tint;
    const r = new Float64Array(c.n), g = new Float64Array(c.n), b = new Float64Array(c.n), lv = new Float64Array(c.n), top = new Float64Array(c.n);
    for (let i = 0; i < c.n; i++) {
      const k = c.k[i];
      top[i] = k >= 8.5 ? 1 : 0; lv[i] = k / 9;
      const w0 = c.w[i * 3], w1 = c.w[i * 3 + 1], w2 = c.w[i * 3 + 2], ws = w0 + w1 + w2 || 1;
      r[i] = (pc[0][0] * w0 + pc[1][0] * w1 + pc[2][0] * w2) / ws; g[i] = (pc[0][1] * w0 + pc[1][1] * w1 + pc[2][1] * w2) / ws; b[i] = (pc[0][2] * w0 + pc[1][2] * w1 + pc[2][2] * w2) / ws;
    }
    c.tint = { key, r, g, b, lv, top };
    return c.tint;
  }

  /** Lit points: each met arc's end cap and its hill's summit, with a star flare while they ignite. */
  sprites(f: SceneFrame): SpriteDraw[] {
    const dk = this.mode === 'dark', out: SpriteDraw[] = [], box = SPRITE_BOX;
    const cam = place(this.camD, this.camTy, f.yaw, this.w, this.h);
    for (let i = 0; i < 3; i++) {
      if (f.lit[i] < 0.003 && f.ign[i] < 0.003) continue;
      const j = (SLOT as readonly number[]).indexOf(i), rgb = hexRgb(this.col.pillar[i]);
      const sp = sphere(HILLS[i][0], HILLS[i][1], this.peaks[i]), hp: V3 = [sp.p[0] + sp.n[0] * 0.004, sp.p[1] + sp.n[1] * 0.004, sp.p[2] + sp.n[2] * 0.004];
      const at = [{ p: toScreen(cam, hp), lit: f.lit[i], ign: f.ign[i] * 0.7 }];
      const cp = arcAt(this.arc, SEG[j][1] * this.w);
      if (cp) at.push({ p: { ...toScreen(cam, cp.P) }, lit: 0, ign: f.ign[i] });
      for (const s of at) {
        if (s.lit < 0.003 && s.ign < 0.003) continue;
        out.push({ x: s.p.x - box / 2, y: s.p.y - box / 2, u: [box, dk ? 1 : 0, this.glow, s.lit, s.ign, ...rgb] });
      }
    }
    return out;
  }
}
export { levelValue, outCubic };
