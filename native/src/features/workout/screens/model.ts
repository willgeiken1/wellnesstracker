import type { Unit, WorkingSet } from '@/core/workout/rules';
import type { Row } from '@/data/rows';
import type { Limb, Side } from '@/core/workout/sides';
import { exLabel, limbFor } from '../logger/model';
import { epley, liftNames, muscleGroup, type MuscleGroup, type TrainingData } from '../training-data';
import { entryVolume, setVolume } from '../volume';

/** A unilateral set also has each logged side, left then right, in the display unit. */
export interface ResultSet { w: number; r: number; pr: boolean; sides?: { side: Side; w: number; r: number }[] }
/** `volume` counts both sides of a one-sided lift, as the logger and Training history do; `sets` keep the weaker side for best-set comparisons.
 * `limb` names a unilateral exercise's sides ("Left arm"). */
export interface ResultExercise { name: string; sets: ResultSet[]; warm: number; top: { w: number; r: number }; volume: number; limb: Limb }
export interface ResultPr { name: string; w: number; r: number; was: { w: number; r: number } }
/** One finished workout as the summary and the past workout screens show it. Weights are in the display unit. */
export interface SessionResult {
  id: string; name: string; day: string; routineId: string | null; startedAt: number; finishedAt: number;
  min: number; sets: number; volume: number; unit: Unit; notes: string;
  exercises: ResultExercise[]; prs: ResultPr[]; muscles: { m: MuscleGroup; sets: number }[]; also: MuscleGroup[];
  /** Training minutes on that day, before this workout and with it. */ before: number; after: number; goal: number;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Sunday, November 22". */
export const fullDate = (day: string) => { const d = new Date(`${day}T12:00:00`); return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };

const doneWorking = (sets: WorkingSet[]) => sets.filter(s => !s.warmup && s.reps > 0);
const best = <T extends { w: number; r: number }>(list: T[]) => list.reduce<T | null>((p, x) => !p || epley(x.w, x.r) > epley(p.w, p.r) ? x : p, null);

/** In the sessions before this one, an exercise's best working set by estimated 1RM and its heaviest, in the display unit. */
function priorBests(data: TrainingData, name: string, session: Row) {
  const started = Number(session.data.started_at), key = name.toLowerCase();
  let out: { w: number; r: number } | null = null, heavy: { w: number; r: number } | null = null;
  for (const s of data.history()) {
    if (s.id === session.id || Number(s.data.started_at) >= started) continue;
    for (const e of data.workout.entries(s.id)) if (String(e.data.exercise).toLowerCase() === key) {
      const sets = doneWorking(data.workout.working(e)).map(x => ({ w: data.kg(x.weight), r: x.reps }));
      const b = best(sets), h = heaviest(sets);
      if (b && (!out || epley(b.w, b.r) > epley(out.w, out.r))) out = b;
      if (h && (!heavy || h.w > heavy.w || (h.w === heavy.w && h.r > heavy.r))) heavy = h;
    }
  }
  return { best: out, heavy };
}
const heaviest = <T extends { w: number; r: number }>(list: T[]) => list.reduce<T | null>((p, x) => !p || x.w > p.w || (x.w === p.w && x.r > p.r) ? x : p, null);

/** Everything about a finished workout: its numbers, records beaten, muscles worked and each exercise. Null if it is gone or still going. */
export function sessionResult(data: TrainingData, id: string): SessionResult | null {
  const s = data.repo.get('sessions', id);
  if (!s || s.deleted_at !== null || s.data.finished_at == null) return null;
  const w = data.workout, prefs = w.preferences();
  const exercises: ResultExercise[] = [], prs: ResultPr[] = [], mus = new Map<MuscleGroup, number>(), also = new Set<MuscleGroup>();
  for (const e of w.entries(id)) {
    const name = String(e.data.exercise), all = w.working(e), rows = w.sets(e.id);
    // Each side of a unilateral set, from its row (working() follows the rows' order).
    const sidesOf = (row: Row | undefined) => {
      if (!row || (row.data.left_reps == null && row.data.right_reps == null)) return undefined;
      return (['left', 'right'] as const).filter(side => row.data[`${side}_reps`] != null)
        .map(side => ({ side, w: data.kg(Number(row.data[`${side}_weight_kg`])), r: Number(row.data[`${side}_reps`]) }));
    };
    const sets: ResultSet[] = all.map((x, i) => ({ x, row: rows[i] })).filter(({ x }) => !x.warmup && x.reps > 0)
      .map(({ x, row }) => { const sides = sidesOf(row); return { w: data.kg(x.weight), r: x.reps, pr: false, ...(sides ? { sides } : {}) }; });
    if (!sets.length) continue;
    const top = best(sets)!, heavy = heaviest(sets)!, before = priorBests(data, name, s), was = before.best;
    // A record is a better estimated 1RM or a heavier weight than any working set before, as the logger's record check counts it.
    if (was && epley(was.w, was.r) > 0 && epley(top.w, top.r) > epley(was.w, was.r) + 0.5) { top.pr = true; prs.push({ name: exLabel(name), w: top.w, r: top.r, was }); }
    else if (before.heavy && heavy.w > before.heavy.w + 1e-7) { heavy.pr = true; prs.push({ name: exLabel(name), w: heavy.w, r: heavy.r, was: before.heavy }); }
    exercises.push({ name, sets, warm: all.filter(x => x.warmup).length, top: { w: top.w, r: top.r }, volume: entryVolume(w, e, kg => data.kg(kg)), limb: limbFor(w, name) });
    const ex = prefs.exercise(name), main = muscleGroup(ex.main);
    if (main) mus.set(main, (mus.get(main) ?? 0) + sets.length);
    for (const h of ex.helpers) { const g = muscleGroup(h); if (g) also.add(g); }
  }
  const muscles = [...mus].map(([m, n]) => ({ m, sets: n })).sort((a, b) => b.sets - a.sets);
  const day = String(s.data.day), min = data.minutes(s), after = data.minutesByDay().get(day) ?? min;
  return {
    id, name: String(s.data.name ?? '') || data.fallbackName, day, routineId: s.data.routine_id ? String(s.data.routine_id) : null,
    startedAt: Number(s.data.started_at), finishedAt: Number(s.data.finished_at), min,
    sets: exercises.reduce((n, e) => n + e.sets.length, 0), volume: exercises.reduce((n, e) => n + e.volume, 0), unit: data.unit,
    notes: String(s.data.notes ?? ''), exercises, prs, muscles, also: [...also].filter(m => !mus.has(m)),
    before: Math.max(0, after - min), after, goal: data.goalMin(),
  };
}

/** "Also worked: Glutes, hamstrings" (sentence case, as the mockup writes it). */
export function alsoText(also: MuscleGroup[]) {
  const s = also.join(', ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Each set keeps the weaker side's weight and reps for the top set, and `v`, its volume with both sides counted. */
export interface LiftSession { id: string; day: string; sets: { w: number; r: number; v: number }[]; top: { w: number; r: number }; best: { w: number; r: number }; est: number; volume: number }
/** One exercise's working sets in each finished workout, oldest first: the heaviest set, the set with the best estimated 1RM, and the volume. */
export function exerciseHistory(data: TrainingData, name: string): LiftSession[] {
  const names = liftNames(name), out: LiftSession[] = [];
  for (const s of data.history().slice().reverse()) {
    const entries = data.workout.entries(s.id).filter(e => names.includes(String(e.data.exercise).toLowerCase()));
    const sets = entries.flatMap(e => { const rows = data.workout.sets(e.id);
      return data.workout.working(e).flatMap((x, i) => !x.warmup && x.reps > 0 ? [{ w: data.kg(x.weight), r: x.reps, v: setVolume(rows[i], kg => data.kg(kg)) }] : []); });
    if (!sets.length) continue;
    const t = sets.reduce((p, x) => x.w > p.w || (x.w === p.w && x.r > p.r) ? x : p), b = best(sets)!, top = { w: t.w, r: t.r };
    out.push({ id: s.id, day: String(s.data.day), sets, top, best: { w: b.w, r: b.r }, est: epley(b.w, b.r), volume: entries.reduce((n, e) => n + entryVolume(data.workout, e, kg => data.kg(kg)), 0) });
  }
  return out;
}

/** The chart's scale (`chart()` in the mockup): padded range and a round gridline step in the display unit. */
export function chartScale(values: number[], fromZero: boolean) {
  let lo = Math.min(...values), hi = Math.max(...values), sp = (hi - lo) || 1;
  if (fromZero) { lo = 0; hi = hi * 1.16; } else { lo -= sp * 0.16; hi += sp * 0.16; }
  sp = (hi - lo) || 1;
  const step = [5, 10, 20, 25, 50, 100, 250, 500, 1000, 2000, 2500, 5000].find(k => sp / k <= 4) ?? 5000;
  const lines: number[] = [];
  for (let g = Math.ceil(lo / step) * step; g <= hi; g += step) lines.push(g);
  return { lo, hi, sp, step, lines };
}
/** A gridline label: 250, or 1k and up in thousands. */
export const axisLabel = (g: number) => g >= 1000 ? `${Math.round(g / 100) / 10}k` : String(Math.round(g));
