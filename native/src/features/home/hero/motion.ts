import { c01, type Triple } from './field';
import { isRest } from './model';

/**
 * The Aurora hero's clock, as plain state: the opening build, a day change's arcs and numbers, a met goal's glint, the all met
 * light along the limb and the focus dim on the arcs. `frame(now)` gives the scene's values for a moment and whether anything
 * still moves, so frames only run while something does. A day change (Shift) moves the map on the UI thread (day-pager.ts) and
 * the arcs, numbers and met lights follow the same blend (setShift); the globe stays still. Reduce Motion (and calm motion) start
 * at the end.
 */
export const ENT = { globe: [0, 480], rim: [100, 760], gauge: [260, 700], fill: [420, 1240], grow: [240, 1080], flare: 1240, end: 1960 } as const;
/** A day change: the arc fills and numbers ease to the new day in 620 ms (mockup v24). */
export const CHANGE = 620, SWEEP = 1100, GLINT = 760;
/** The curtains' shimmer stands still at rest, where the opening build leaves it; each day's picture is drawn at it. */
export const REST_PHASE = ENT.end * 0.0021;
/** Screen order of the arcs (Training, Sleep, Food) as pillar indexes, and each arc's span as fractions of the width. */
export const SLOT = [0, 2, 1] as const;
export const SEG: readonly (readonly [number, number])[] = [[0.07, 0.335], [0.37, 0.63], [0.665, 0.93]];

export const outCubic = (x: number) => 1 - Math.pow(1 - c01(x), 3);
export const inOutCubic = (x: number) => { const t = c01(x); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
/** What a day shows on the limb: its values, arc fills, which goals are met (1) and whether Training rests. */
export interface DayLook { values: T3; fill: T3; met: T3; rest: T3 }
export function lookOf(v: Triple): DayLook {
  const r = isRest(v);
  return { values: [v[0], v[1], v[2]], fill: [r ? 0 : Math.min(1, v[0]), Math.min(1, v[1]), Math.min(1, v[2])], met: [v[0] >= 1 ? 1 : 0, v[1] >= 1 ? 1 : 0, v[2] >= 1 ? 1 : 0], rest: [r ? 1 : 0, 0, 0] };
}
/** Two looks mixed at `t` (0 is `a`). */
export function mixLook(a: DayLook, b: DayLook, t: number): DayLook {
  const m = (x: T3, y: T3) => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t] as T3;
  return { values: m(a.values, b.values), fill: m(a.fill, b.fill), met: m(a.met, b.met), rest: m(a.rest, b.rest) };
}
/** The limb between two days at blend `e` (Shift, mockup v27 morphPose): values and fills mix, and each day's met lights fade
 *  out over the first 65% of the way and the next day's fade in over the last 65%. */
export interface ShiftLook { values: T3; fill: T3; lit: T3; rest: T3; day: number }
export function shiftLook(a: DayLook, b: DayLook, e: number, day: number): ShiftLook {
  const f = 1 - e, s = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); }, la = s((f - 0.35) / 0.65), lb = s((e - 0.35) / 0.65);
  const m = mixLook(a, b, e);
  return { values: m.values, fill: m.fill, rest: m.rest, lit: [a.met[0] * la + b.met[0] * lb, a.met[1] * la + b.met[1] * lb, a.met[2] * la + b.met[2] * lb], day };
}
const span = (T: number, a: readonly [number, number]) => c01((T - a[0]) / (a[1] - a[0]));
type T3 = [number, number, number];

export interface DayState {
  /** Each pillar's progress (0 to 1.05); rest days leave Training at 0. */
  values: Triple; rest: boolean;
}
export interface MotionFrame {
  globe: number; rim: number; gauge: number; grow: number;
  /** The opening build's curtains: their rise (1.05 is fully up) while `entering`. */
  curT: number; entering: boolean;
  phase: number; yaw: number;
  fill: Triple; lit: Triple; ign: Triple; rest: Triple; dim: Triple; values: Triple;
  join: number; joinGlint: number;
}

export class HeroMotion {
  private rm: boolean;
  private ent = { on: false, t0: 0, flared: true };
  // A day change: when it began (-1 none) and whether its glints wait for the strip to settle.
  private chg = { t0: -1, hold: false };
  private gf = { cur: [0, 0, 0] as T3, to: [0, 0, 0] as T3, from: [0, 0, 0] as T3, rest: [0, 0, 0] as T3 };
  private vt = { from: [0, 0, 0] as T3, to: [0, 0, 0] as T3, p: 1 };
  private lit: T3 = [0, 0, 0]; private glint: T3 = [-1, -1, -1]; private met = [false, false, false];
  private join = { t0: -1, done: false };
  private foc = { cur: [1, 1, 1] as T3, to: [1, 1, 1] as T3 };
  private last = 0; private phase = REST_PHASE;
  // The map between two days (Shift): the limb shows this instead of its own state until the map comes to rest on a day.
  private sh: ShiftLook | null = null;
  /** The day shown (0 oldest .. 6 today), so a strip settling on another day lights nothing. */
  day = -1;

  constructor(private width: number, o: { reduceMotion: boolean }) { this.rm = o.reduceMotion; }

  get entering() { return this.ent.on; }
  setWidth(w: number) { this.width = w; }

  private stats(d: DayState) {
    const v = d.values;
    this.met = [v[0] >= 1, v[1] >= 1, v[2] >= 1];
    this.vt.to = [v[0], v[1], v[2]];
    this.gf.to = [d.rest ? 0 : Math.min(1, v[0]), Math.min(1, v[1]), Math.min(1, v[2])];
    this.gf.rest = [d.rest ? 1 : 0, 0, 0];
  }
  private get allMet() { return this.met[0] && this.met[1] && this.met[2]; }
  private joinNow() { this.join.t0 = -1; this.join.done = this.allMet; }
  private litNow() { this.lit = this.met.map(m => m ? 1 : 0) as T3; this.glint = [-1, -1, -1]; this.joinNow(); }
  private igniteMet(now: number) {
    for (let i = 0; i < 3; i++) if (this.met[i] && this.lit[i] < 1) { if (this.rm) this.lit[i] = 1; else this.glint[i] = now; }
    if (this.allMet && !this.join.done && this.join.t0 < 0) { if (this.rm) this.join.done = true; else this.join.t0 = now + 320; }
  }

  /** The first day, with the opening build unless Reduce Motion is on or `calm` skips it. */
  start(d: DayState, now: number, calm = false, day = 6) {
    this.day = day; this.stats(d); this.vt.from = this.vt.to.slice() as T3; this.vt.p = 1; this.chg.t0 = -1;
    if (this.rm || calm) { this.ent.on = false; this.gf.cur = this.gf.to.slice() as T3; this.litNow(); return; }
    this.ent = { on: true, t0: now, flared: false }; this.lit = [0, 0, 0]; this.glint = [-1, -1, -1]; this.join = { t0: -1, done: false };
    this.gf.cur = [0, 0, 0]; this.phase = 0;
  }
  /** Ends the opening build at once (a touch, a scroll). */
  finishEntrance() {
    if (!this.ent.on) return;
    this.ent.on = false; this.gf.cur = this.gf.to.slice() as T3; this.phase = REST_PHASE;
    if (!this.ent.flared) { this.ent.flared = true; this.litNow(); }
  }
  /**
   * A new day (or new data for the shown one). With `animate`, a new day the strip moves to (`shift`, Shift) snaps the numbers and
   * lets the map's blend drive the arcs and met lights (setShift) until the strip settles (settle); new data for the shown day eases
   * the arc fills and numbers to it from where they are in 620 ms, with the met arcs dark until it lands. Without it everything
   * swaps at once.
   */
  setDay(d: DayState, animate: boolean, now: number, day = this.day, shift = false) {
    this.day = day;
    if (!animate || this.rm || this.ent.on) {
      this.chg.t0 = -1; this.sh = null; this.stats(d); this.vt.from = this.vt.to.slice() as T3; this.vt.p = 1;
      if (this.ent.on && !this.rm) { this.gf.from = this.gf.cur.slice() as T3; return; }
      this.gf.cur = this.gf.to.slice() as T3; this.litNow(); return;
    }
    if (shift) {
      // Until the map moves, the limb holds what it shows now (mid change, the blend it was at), so nothing jumps to the new day.
      if (!this.sh) { const vp = outCubic(this.vt.p);
        this.sh = { values: this.vt.from.map((v, i) => v + (this.vt.to[i] - v) * vp) as T3, fill: this.gf.cur.slice() as T3, lit: this.lit.slice() as T3, rest: this.gf.rest.slice() as T3, day: -1 }; }
      this.chg = { t0: -1, hold: true }; this.stats(d); this.vt.from = this.vt.to.slice() as T3; this.vt.p = 1;
      this.lit = [0, 0, 0]; this.glint = [-1, -1, -1]; this.join = { t0: -1, done: false };
      return;
    }
    const vp0 = outCubic(this.vt.p);
    this.vt.from = this.vt.from.map((v, i) => v + (this.vt.to[i] - v) * vp0) as T3; this.vt.p = 0;
    this.gf.from = this.gf.cur.slice() as T3; this.stats(d);
    this.lit = [0, 0, 0]; this.glint = [-1, -1, -1]; this.join = { t0: -1, done: false };
    this.chg = { t0: now, hold: false };
  }
  /**
   * The map between two days (Shift), or null when it stands on one. Ending it on the shown day lands the arcs on that day's own
   * fills, whichever blend was drawn last (a busy JS thread can skip the final one), and keeps its met lights as they were until the
   * strip's settle lights the day; ending it anywhere else (a change that swapped at once) leaves the day's own state.
   */
  setShift(s: ShiftLook | null) {
    const was = this.sh;
    this.sh = s;
    if (!s && was && was.day === this.day && this.chg.t0 < 0) {
      this.gf.cur = this.gf.to.slice() as T3;
      for (let i = 0; i < 3; i++) if (this.glint[i] < 0) this.lit[i] = !this.met[i] ? 0 : this.chg.hold ? was.lit[i] : 1;
    }
  }
  /** The strip came to rest on `day` (a Shift, or a drag let go): the arcs land on it and its met lights stay on. */
  settle(day: number, now: number) {
    if (day !== this.day) return;
    this.chg.hold = false;
    if (this.ent.on && !this.ent.flared) return;
    if (this.chg.t0 < 0) this.gf.cur = this.gf.to.slice() as T3;
    for (let i = 0; i < 3; i++) if (this.met[i]) { this.lit[i] = 1; this.glint[i] = -1; }
    this.igniteMet(now);
  }
  private kicker: () => void = () => {};
  /** Asks the canvas for frames (it hands its own in with setKick). */
  kick() { this.kicker(); }
  setKick(fn: () => void) { this.kicker = fn; }
  /** One pillar's full readout: the other arcs dim to 38%. -1 shows them all. */
  focus(pi: number) {
    for (let j = 0; j < 3; j++) { this.foc.to[j] = pi < 0 || SLOT[j] === pi ? 1 : 0.38; if (this.rm) this.foc.cur[j] = this.foc.to[j]; }
  }
  setReduceMotion(on: boolean) {
    this.rm = on;
    if (on) {
      this.finishEntrance();
      if (this.chg.t0 >= 0) { this.chg.t0 = -1; this.gf.cur = this.gf.to.slice() as T3; this.vt.p = 1; }
      this.foc.cur = this.foc.to.slice() as T3; this.litNow();
    }
  }
  /** Forget the frame time, so the next frame after a pause doesn't jump. */
  rest() { this.last = 0; }

  /** The scene's values at `now`, and whether another frame is needed. */
  frame(now: number): { f: MotionFrame; busy: boolean } {
    const dt = Math.min(64, now - (this.last || now)); this.last = now;
    let busy = false, globe = 1, rim = 1, gauge = 1, grow = 1, curT = 2;
    if (this.ent.on) {
      const T = now - this.ent.t0;
      if (T >= ENT.end) this.finishEntrance();
      else {
        busy = true;
        globe = outCubic(span(T, ENT.globe)); rim = inOutCubic(span(T, ENT.rim)); gauge = outCubic(span(T, ENT.gauge));
        grow = outCubic(span(T, ENT.grow)); curT = grow * 1.05; this.phase = T * 0.0021;
        const gq = outCubic(span(T, ENT.fill));
        for (let i = 0; i < 3; i++) this.gf.cur[i] = this.gf.to[i] * gq;
        if (!this.ent.flared && T >= ENT.flare) { this.ent.flared = true; this.igniteMet(now); }
      }
    }
    if (this.chg.t0 >= 0) {
      const q = c01((now - this.chg.t0) / CHANGE), e = outCubic(q);
      for (let i = 0; i < 3; i++) this.gf.cur[i] = this.gf.from[i] + (this.gf.to[i] - this.gf.from[i]) * e;
      this.vt.p = q;
      if (q >= 1) { this.chg.t0 = -1; this.gf.cur = this.gf.to.slice() as T3; if (!this.chg.hold) this.igniteMet(now); } else busy = true;
    }
    const ign: T3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) if (this.glint[i] >= 0) {
      const gp = c01((now - this.glint[i]) / GLINT);
      this.lit[i] = Math.max(this.lit[i], c01(gp / 0.2)); ign[i] = gp < 0.2 ? gp / 0.2 : Math.pow(1 - (gp - 0.2) / 0.8, 1.6);
      if (now - this.glint[i] >= GLINT) { this.glint[i] = -1; this.lit[i] = 1; ign[i] = 0; } else busy = true;
    }
    let join = this.join.done ? 1e4 : -100, joinGlint = 0;
    if (this.join.t0 >= 0) {
      const jp = (now - this.join.t0) / SWEEP;
      if (jp >= 1) { this.join.t0 = -1; this.join.done = true; join = 1e4; }
      else { busy = true; if (jp > 0) { join = (SEG[0][0] + (SEG[2][1] - SEG[0][0]) * inOutCubic(jp)) * this.width; joinGlint = Math.sin(Math.PI * jp); } }
    }
    for (let i = 0; i < 3; i++) {
      const fd = this.foc.to[i] - this.foc.cur[i];
      if (Math.abs(fd) > 0.004) { this.foc.cur[i] += fd * (1 - Math.exp(-dt / 75)); busy = true; } else this.foc.cur[i] = this.foc.to[i];
    }
    const vp = outCubic(this.vt.p), sh = this.sh;
    const values = sh ? sh.values.slice() as T3 : this.vt.from.map((v, i) => v + (this.vt.to[i] - v) * vp) as T3;
    return {
      busy,
      f: {
        globe, rim, gauge, grow, curT, entering: this.ent.on, phase: this.phase, yaw: 0,
        fill: (sh ? sh.fill : this.gf.cur).slice() as T3, lit: (sh ? sh.lit : this.lit).slice() as T3, ign, rest: (sh ? sh.rest : this.gf.rest).slice() as T3,
        dim: this.foc.cur.slice() as T3, values,
        join, joinGlint,
      },
    };
  }
}
