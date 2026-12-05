import { AlphaType, BlendMode, ColorType, FilterMode, MipmapMode, TileMode, VertexMode, type SkCanvas, type SkPicture, type SkRuntimeEffect, type Skia as SkiaApi } from '@shopify/react-native-skia';
import { blend, contour, curtainMesh, gridOf, DATA_W, type Blend, type Contours, type CurtainPose, type Grid } from './aurora-curtain';
import { CEN, R, arcAt, fit, limb, place, sphere, toScreen, type ArcPt, type Cam, type V3 } from './camera';
import { HILLS, fieldData, type Triple } from './field';
import { CURTAIN_SKSL, SKY_SKSL, SPRITE_SKSL } from './shaders';
import { REST_PHASE } from './motion';
import { hexRgb, tones, type HeroColors } from './tones';

/**
 * The Aurora hero, drawn with Skia: one runtime shader for the globe, sky and limb gauge; the isobar curtains as one triangle
 * strip with their own shader (aurora-curtain.ts); and the lit points of met goals. Each day's curtains are drawn once at rest
 * into a picture (recordDay). A day change (Shift) draws the blend of two days' maps frame by frame (recordShift), from the same
 * grids, so its first and last frames are those pictures; the opening build also draws its curtains frame by frame. The sky and the lit points are worked out here as shader uniforms and drawn by the canvas. Everything here is plain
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
/** A lit point: where its 70 pt box sits and its shader's uniforms. */
export interface SpriteDraw { x: number; y: number; u: number[] }
export const SPRITE_BOX = 70;
/** Days' grids and isolines kept for reuse: the week and a few more, so going back to a day never rebuilds them. */
const KEEP = 10;
/** Two days blended (`e`, 0 is `a`); either may still be turning from the day it replaced (`was`, `bWas`, at `t`). */
export interface ShiftPair { a: Triple; b: Triple; e: number; was?: { values: Triple; t: number }; bWas?: { values: Triple; t: number } }

export class AuroraScene {
  readonly w: number; readonly h = HERO_H; dpr: number; mode: 'dark' | 'light';
  cam!: Cam; arc: ArcPt[] = []; camD = 3; camTy = 0;
  levels: number; glow: number;
  private sky: SkRuntimeEffect | null; private sprite: SkRuntimeEffect | null; private curtainFx: SkRuntimeEffect | null;
  private col: HeroColors; private cur: Triple | null = null;
  private grids = new Map<string, Grid>(); private lines = new Map<string, Contours>();
  private seeds: Triple = [1, 1, 1]; private peaks: Triple = [0, 0, 0];
  private shiftG: Blend | null = null;

  constructor(private Sk: Sk, o: { w: number; dpr: number; mode: 'dark' | 'light'; colors: Record<string, string>; levels?: number; glow?: number }) {
    this.w = o.w; this.dpr = Math.min(3, o.dpr || 1); this.mode = o.mode; this.levels = o.levels ?? 9; this.glow = o.glow ?? 1;
    this.col = tones(o.colors, o.mode);
    this.sky = Sk.RuntimeEffect.Make(SKY_SKSL); this.sprite = Sk.RuntimeEffect.Make(SPRITE_SKSL); this.curtainFx = Sk.RuntimeEffect.Make(CURTAIN_SKSL);
    const f = fit(this.w, this.h); this.camD = f.camD; this.camTy = f.camTy;
    this.cam = place(this.camD, this.camTy, 0, this.w, this.h); this.arc = limb(this.cam);
  }
  /** True when the device can run the hero's shaders. */
  get ok() { return !!this.sky && !!this.sprite && !!this.curtainFx; }
  /** The sky's and the lit points' shaders, for the canvas to draw with on the UI thread. */
  get skyEffect() { return this.sky; }
  get spriteEffect() { return this.sprite; }
  /** The shown day's values. */
  get shown(): Triple { return this.cur ?? [0, 0, 0]; }
  /** The shown day's data: its curtains (for the opening build), the sky's seeds and the summits' heights. */
  setData(values: Triple) {
    this.cur = values;
    this.setPose(values, values, 0);
  }
  /**
   * The sky's seeds and the summits' heights for two days blended at `e` (Shift moves them with the map); setData puts them
   * back to the shown day.
   */
  setPose(a: Triple, b: Triple, e: number) {
    const da = fieldData(a).pillars, db = fieldData(b).pillars, f = 1 - e;
    const peak = (v: number) => v > 0 ? v + 0.07 : 0, seed = (v: number) => v > 0 ? 0 : 1;
    this.seeds = [0, 1, 2].map(i => seed(a[i]) * f + seed(b[i]) * e) as unknown as Triple;
    this.peaks = [0, 1, 2].map(i => peak(da[i].value) * f + peak(db[i].value) * e) as unknown as Triple;
  }
  /** A day's grids, built once and kept. */
  private grid(values: Triple) {
    return keep(this.grids, values.join(), () => gridOf(values));
  }
  /** A day's isolines, traced once and kept. */
  private contours(values: Triple) {
    return keep(this.lines, values.join(), () => contour(this.grid(values), this.levels));
  }
  /** One day's curtains fully up and still, as a picture in hero points. */
  recordDay(values: Triple): SkPicture {
    const cam = place(this.camD, this.camTy, 0, this.w, this.h);
    return this.record(c => this.drawCurtain(c, this.grid(values), this.contours(values), cam, { uT: 2, phase: REST_PHASE, fade: 1, sprout: 0 }));
  }
  /** The opening build's curtains at one frame. */
  recordRise(f: SceneFrame): SkPicture | null {
    const v = this.cur;
    if (!v) return null;
    const cam = place(this.camD, this.camTy, f.yaw, this.w, this.h);
    return this.record(c => this.drawCurtain(c, this.grid(v), this.contours(v), cam, { uT: f.curT, phase: f.phase, fade: 1, sprout: 0 }));
  }
  /**
   * Shift: two days' maps blended at `e`, contoured afresh, so hills grow and settle into the next day's and new rings sprout out of
   * a rising summit. `was` is a day the first one is still cross-fading from (a quick change of mind mid move): its grid is blended
   * in first, so the shape turns instead of jumping.
   */
  recordShift(p: ShiftPair): SkPicture {
    const A = this.turned(p.a, p.was), B = this.turned(p.b, p.bWas), G = blend(A, B, p.e, this.shiftG ?? undefined);
    this.shiftG = G;
    const C = contour(G, this.levels), cam = place(this.camD, this.camTy, 0, this.w, this.h);
    return this.record(c => this.drawCurtain(c, G, C, cam, { uT: 2, phase: REST_PHASE, fade: 1, sprout: 4 * p.e * (1 - p.e) }));
  }
  /** A day's grid, or its blend from the day it replaced at `t`. */
  private turned(v: Triple, was?: { values: Triple; t: number }): Grid {
    const A = this.grid(v);
    if (!was || was.t >= 1) return A;
    const W = this.grid(was.values), t = was.t, g = new Float32Array(A.g.length), w = new Float32Array(A.w.length);
    for (let i = 0; i < g.length; i++) g[i] = W.g[i] + (A.g[i] - W.g[i]) * t;
    for (let i = 0; i < w.length; i++) w[i] = W.w[i] + (A.w[i] - W.w[i]) * t;
    return { g, w };
  }
  private record(draw: (c: SkCanvas) => void) {
    const rec = this.Sk.PictureRecorder(), c = rec.beginRecording(this.Sk.XYWHRect(0, 0, this.w, this.h));
    draw(c);
    return rec.finishRecordingAsPicture();
  }
  /** The limb at a hero x, for text and targets. */
  arcAt(x: number) { return arcAt(this.arc, x); }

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

  /** The curtains of a grid's isolines: one triangle strip and its data image, shaded per pixel (shaders.ts, CURTAIN_SKSL). */
  private drawCurtain(canvas: SkCanvas, G: Grid | Blend, C: Contours, cam: Cam, pose: CurtainPose) {
    const Sk = this.Sk, fx = this.curtainFx;
    if (!fx || !C.lines) return;
    const M = curtainMesh(G, C, cam, pose);
    if (M.nv < 3) return;
    const pos: { x: number; y: number }[] = new Array(M.nv), tex: { x: number; y: number }[] = new Array(M.nv);
    for (let i = 0; i < M.nv; i++) { pos[i] = { x: M.pos[i * 2], y: M.pos[i * 2 + 1] }; tex[i] = { x: M.tex[i * 2], y: M.tex[i * 2 + 1] }; }
    const img = Sk.Image.MakeImage({ width: M.dataW, height: M.dataH, colorType: ColorType.Alpha_8, alphaType: AlphaType.Premul }, Sk.Data.fromBytes(M.data), M.dataW);
    if (!img) return;
    const dk = this.mode === 'dark', col = this.col, P = (h: string) => hexRgb(h);
    const u = [dk ? 1 : 0, this.dpr, DATA_W, ...P(col.pillar[0]), ...P(col.pillar[1]), ...P(col.pillar[2]), ...P(col.hi), ...P(col.ink)];
    const paint = Sk.Paint();
    paint.setShader(fx.makeShaderWithChildren(u, [img.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Linear, MipmapMode.None)]));
    paint.setBlendMode(dk ? BlendMode.Plus : BlendMode.SrcOver);
    canvas.drawVertices(Sk.MakeVertices(VertexMode.TriangleStrip, pos, tex, undefined, null, true), BlendMode.Modulate, paint);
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

/** A cache that keeps the `KEEP` most recently used entries. */
function keep<T>(m: Map<string, T>, key: string, make: () => T): T {
  let v = m.get(key);
  if (v !== undefined) { m.delete(key); m.set(key, v); return v; }
  v = make(); m.set(key, v);
  if (m.size > KEEP) m.delete(m.keys().next().value as string);
  return v;
}
