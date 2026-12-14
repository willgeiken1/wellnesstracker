import { exerciseFor, exerciseLibrary } from '@/core/workout/library';
import { displayWeight, fromKg, plates, step, toKg, validateSet, type Unit } from '@/core/workout/rules';
import { limbOf, sideKey, type Limb, type Side } from '@/core/workout/sides';
import type { Row } from '@/data/rows';
import { WorkoutOptions } from '@/data/workout/options';
import { setComplete, sideDone, workoutRpeKey as rpeKey, type Draft, type WorkoutStore } from '@/data/workout/store';
import { loadSettingsPrefs } from '@/features/settings/prefs-model';
import { muscleLabel } from '@/i18n/en';
import { clock, epley, muscleGroup } from '../training-data';
import { tr, trCount } from '../tr';
import { warmRamp } from '../warmups';

/** The effort scale the logger offers, as on the mockup. */
export const RPE = [6, 7, 8, 9, 10] as const;
/** RPE stays on this phone for now: the synced sets table has no column for it. */
export { rpeKey };
/** An exercise's note field is shown once the person asks for it, even while it is still empty. */
export const noteOpenKey = (entryId: string) => `noteOpen:${entryId}`;

const LIBRARY = new Set(exerciseLibrary.map(e => e.name.toLowerCase()));
/** Library names read in sentence case ("Romanian deadlift"); a person's own names stay as typed. Short capitals (EZ, DB) stay. */
export function exLabel(name: string) {
  if (!LIBRARY.has(name.trim().toLowerCase())) return name;
  return name.split(' ').map((w, i) => i === 0 || /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase()).join(' ');
}
/** The limb a unilateral exercise works, from its main muscle (a custom exercise's own, else the library's). */
export function limbFor(store: Pick<WorkoutStore, 'preferences'>, name: string): Limb {
  return limbOf(store.preferences().exercise(name).main);
}
/** A side's name: "Left arm", "Right leg", or plain "Left" / "Right" when the limb is unclear. */
export const sideName = (side: Side, limb: Limb) => tr(sideKey(side, limb));
/** "Quads, glutes": the exercise's main muscle group and the first helper group, in a sentence. */
export function exMuscles(name: string) {
  const ex = exerciseFor(name);
  const groups = [...new Set([ex.main, ...ex.helpers].map(m => muscleGroup(m)).filter((g): g is NonNullable<typeof g> => !!g))].slice(0, 2);
  return groups.map((g, i) => i ? g.toLowerCase() : g).join(', ');
}
/** The bar chosen in Settings › Workout › Plates for this unit, used when the exercise has no bar of its own. */
export function settingsBar(repo: Parameters<typeof loadSettingsPrefs>[0], unit: Unit): number | undefined {
  const w = loadSettingsPrefs(repo).work, v = Number(unit === 'kg' ? w.barKg : w.bar);
  return Number.isFinite(v) && v > 0 ? v : undefined;
}
/** The bar for an exercise: its own bar from its machine setup, or the one chosen in Settings. */
export function barFor(store: Pick<WorkoutStore, 'preferences' | 'repo'>, name: string, unit: Unit): number | undefined {
  return store.preferences().machine(name).bar_weight ?? settingsBar(store.repo, unit);
}
/** "45 + 10 each side, 45 lb bar" for the weight on a barbell. */
export function plateText(weight: number, unit: Unit, bar?: number, available?: number[]) {
  const result = plates(weight, unit, bar, available);
  const num = (n: number) => String(Math.round(n * 100) / 100);
  const barText = `${num(result.bar)} ${unit} bar`;
  if (!result.plates.length) return tr('trainingJustTheBar', { bar: barText });
  const groups: string[] = [];
  for (let i = 0; i < result.plates.length;) {
    let j = i;
    while (j < result.plates.length && result.plates[j] === result.plates[i]) j++;
    groups.push(`${j - i > 1 ? `${j - i} × ` : ''}${num(result.plates[i])}`);
    i = j;
  }
  return `${groups.join(' + ')} ${tr('trainingEachSide')}, ${barText}`;
}

/** The fields of a set the logger edits: weight and reps, and for a unilateral exercise the right side's too. */
export type SetField = 'weight' | 'reps' | 'rightWeight' | 'rightReps';
export const SET_FIELDS: readonly SetField[] = ['weight', 'reps', 'rightWeight', 'rightReps'];
export interface SetView {
  index: number; draft: Draft; done: boolean; warm: boolean; failure: boolean;
  /** The working set's number (1, 2, 3); warm-ups have none. */ num: number;
  weightHint: string; repsHint: string; rpe: number | null; lastRpe: number | null; pr: boolean;
  /** What this set was last time (kind by kind, as the hints line up), in this exercise's unit; null when it is new. */
  lastW: number | null; lastR: number | null;
  /** Unilateral: whether each side is logged (both follow `done` otherwise), the side to log next, and the right side's
   * hints and last time (last time's own right side, else what the left side holds). */
  left: boolean; right: boolean; side: Side | null;
  rightWeightHint: string; rightRepsHint: string; lastRW: number | null; lastRR: number | null;
}
export interface ExerciseView {
  entry: Row; name: string; label: string; unit: Unit; sets: SetView[];
  /** Unilateral: each set is logged per side, with the right side's own weight and reps. */ unilateral: boolean;
  /** The limb its sides are named by ("Left arm", "Left leg"), or null for plain Left and Right. */ limb: Limb;
  /** Working sets, and how many of them are checked off. */ total: number; done: number;
  all: boolean; best: { w: number; r: number; rpe: number | null } | null; prev: { w: number; r: number } | null;
  rest: number; note: string | null; barbell: boolean;
  /** The other exercises in its superset, by label; empty when it is in none. */ superset: string[];
  /** Today's working volume of this exercise, in its own unit (each logged side of a unilateral set). */ volume: number;
}
export interface LoggerView {
  exercises: ExerciseView[]; current: { entryId: string; index: number } | null;
  done: number; total: number; volume: number; unit: Unit;
}

const warmOf = (d: Draft) => d.tag === 'warmup' || !!d.warmup;

/** The best estimated one rep max of this exercise's working sets before this session, in the display unit. */
function priorBest(store: WorkoutStore, name: string, session: Row, unit: Unit) {
  const started = Number(session.data.started_at);
  let best = 0;
  for (const s of store.history()) {
    if (s.id === session.id || Number(s.data.started_at) >= started) continue;
    // Warm-ups never set the bar, as the finished summary's comparison leaves them out too.
    for (const e of store.entries(s.id)) if (e.data.exercise === name) for (const set of store.working(e)) {
      if (!set.warmup) best = Math.max(best, epley(displayWeight(set.weight, unit), set.reps));
    }
  }
  return best;
}

/** Everything the logger draws for one session, read from the workout store. */
export function loggerView(store: WorkoutStore, session: Row): LoggerView {
  const entries = store.entries(session.id).filter(e => !store.skipped(e.id));
  const next = store.pastMode(session.id) ? null : store.nextSet(session.id) ?? null;
  let done = 0, total = 0, volume = 0;
  const totalUnit = store.unit();
  const exercises = entries.map((entry): ExerciseView => {
    const name = String(entry.data.exercise), unit = store.unit(entry.id), drafts = store.drafts(entry.id);
    const previous = store.previous(entry), suggestion = store.suggestion(entry), range = store.repRange(entry);
    // Last time's sets line up kind by kind, warm-up with warm-up and working set with working set, so warm-ups added
    // in front this time never shift every working set's hint along by one.
    const prevWarm = (r: Row) => store.setTag(String(r.data.entry_id), r) === 'warmup';
    const prevKinds = { warm: previous.filter(prevWarm), work: previous.filter(r => !prevWarm(r)) };
    const ordinal = drafts.map((d, i) => drafts.slice(0, i).filter(x => warmOf(x) === warmOf(d)).length);
    const prevAt = (i: number) => (warmOf(drafts[i]) ? prevKinds.warm : prevKinds.work)[ordinal[i]];
    let n = 0;
    const one = store.isUnilateral(entry.id);
    const sets = drafts.map((draft, index): SetView => {
      const warm = warmOf(draft), p = prevAt(index);
      const preceding = drafts.slice(0, index).reverse().find(d => d.weight !== '' && warmOf(d) === warm);
      // A unilateral set's left side starts from last time's left side, the right from its right.
      const pLeft = p && one && p.data.left_reps != null ? { w: Number(p.data.left_weight_kg), r: Number(p.data.left_reps) } : p ? { w: Number(p.data.weight_kg), r: Number(p.data.reps) } : null;
      const pRight = p && one && p.data.right_reps != null ? { w: Number(p.data.right_weight_kg), r: Number(p.data.right_reps) } : null;
      const weightHint = suggestion.jump && suggestion.weight !== null ? String(suggestion.weight)
        : pLeft ? String(displayWeight(pLeft.w, unit))
          : preceding?.weight ?? (suggestion.weight === null ? '' : String(suggestion.weight));
      const target = range ? suggestion.target : store.repo.localGet<number>(`target:${entry.id}`) ?? (pLeft ? pLeft.r : null);
      const repsHint = target == null ? '' : String(target);
      const lastRpe = p ? store.repo.localGet<number>(rpeKey(String(p.data.entry_id), Number(p.data.position))) ?? null : null;
      const lastRW = pRight ? displayWeight(pRight.w, unit) : null, lastRR = pRight ? pRight.r : null;
      const left = one ? sideDone(draft, 'left') : !!draft.setId, right = one ? sideDone(draft, 'right') : !!draft.setId;
      return { index, draft, done: one ? setComplete(draft) : !!draft.setId, warm, failure: draft.tag === 'failure', num: warm ? 0 : ++n,
        weightHint, repsHint, rpe: store.repo.localGet<number>(rpeKey(entry.id, index)) ?? null, lastRpe, pr: false,
        lastW: pLeft ? displayWeight(pLeft.w, unit) : null, lastR: pLeft ? pLeft.r : null,
        left, right, side: !one || (left && right) ? null : left ? 'right' : 'left',
        rightWeightHint: lastRW != null && !(suggestion.jump && suggestion.weight !== null) ? String(lastRW) : draft.weight || weightHint,
        rightRepsHint: lastRR != null && !range ? String(lastRR) : draft.reps || repsHint, lastRW, lastRR };
    });
    // Warm-ups ramp toward the first working set's weight (Settings › Workout › Warm-up sets), as on the mockup.
    const warmSets = sets.filter(s => s.warm), top = Number(sets.find(s => !s.warm)?.weightHint);
    if (warmSets.length && top > 0) {
      const ramp = warmRamp(warmSets.length, top, unit, store.preferences().exercise(name).equipment === 'barbell' ? barFor(store, name, unit) : undefined);
      // A unilateral warm-up ramps both sides alike; the right side still follows what was typed on the left.
      warmSets.forEach((s, i) => {
        const r = ramp[Math.min(i, ramp.length - 1)];
        s.weightHint = String(r.weight); s.repsHint = String(r.reps);
        if (one) { s.rightWeightHint = s.draft.weight || s.weightHint; s.rightRepsHint = s.draft.reps || s.repsHint; }
      });
    }
    const work = sets.filter(s => !s.warm), checked = work.filter(s => s.done);
    // A one-side set is judged by its weaker side, as it is saved and as earlier sessions' records were, so an unchanged set is never a record.
    const result = (s: SetView) => {
      const l = { w: +s.draft.weight, r: +s.draft.reps };
      if (!one) return l;
      const rt = { w: +(s.draft.rightWeight || s.draft.weight), r: +(s.draft.rightReps || s.draft.reps) };
      return epley(rt.w, rt.r) < epley(l.w, l.r) ? rt : l;
    };
    let best: SetView | null = null;
    for (const s of checked) if (!best || epley(result(s).w, result(s).r) > epley(result(best).w, result(best).r)) best = s;
    const before = checked.length ? priorBest(store, name, session, unit) : 0;
    if (best && before > 0 && epley(result(best).w, result(best).r) > before + 0.5) best.pr = true;
    let prev: ExerciseView['prev'] = null;
    for (const p of previous) {
      const w = displayWeight(Number(p.data.weight_kg), unit), r = Number(p.data.reps);
      if (!prev || epley(w, r) > epley(prev.w, prev.r)) prev = { w, r };
    }
    done += checked.length; total += work.length;
    // Drafts are in this exercise's unit; the total is in the workout's, so convert before adding.
    const toTotal = (w: number) => unit === totalUnit ? w : fromKg(toKg(w, unit), totalUnit);
    // A unilateral set counts each side that is logged, as Progress and the workout summary do; a lone side counts too.
    const sideVol = (s: SetView, conv: (w: number) => number) => (s.left ? conv(+s.draft.weight || 0) * (+s.draft.reps || 0) : 0)
      + (one && s.right ? conv(+(s.draft.rightWeight || s.draft.weight) || 0) * (+(s.draft.rightReps || s.draft.reps) || 0) : 0);
    const logged = work.filter(s => s.left || s.right);
    const own = logged.reduce((v, s) => v + sideVol(s, w => w), 0);
    volume += logged.reduce((v, s) => v + sideVol(s, toTotal), 0);
    const opened = store.repo.localGet<boolean>(noteOpenKey(entry.id)) === true;
    return { entry, name, label: exLabel(name), unit, sets, unilateral: one, limb: limbFor(store, name), total: work.length, done: checked.length,
      all: sets.length > 0 && sets.every(s => s.done),
      best: best ? { ...result(best), rpe: best.rpe } : null, prev,
      rest: store.rest(name).seconds, note: entry.data.notes != null ? String(entry.data.notes) : opened ? '' : null,
      barbell: store.preferences().exercise(name).equipment === 'barbell', superset: [], volume: own };
  });
  const groups = exercises.map(x => store.supersetGroup(x.entry));
  exercises.forEach((x, i) => { if (groups[i]) x.superset = exercises.filter((y, j) => j !== i && groups[j] === groups[i]).map(y => y.label); });
  return { exercises, current: next ? { entryId: next.entryId, index: next.index } : null, done, total, volume, unit: totalUnit };
}

/** The exercise's quiet line when closed ("Best 245 lb × 5 · RPE 8") and when open ("Quads, glutes · rest 1:30"). */
export function exerciseLines(e: ExerciseView) {
  const set = (w: number, r: number) => `${w} ${e.unit} × ${r}`;
  const s1 = e.best ? (e.best.rpe != null ? tr('trainingBestRpe', { set: set(e.best.w, e.best.r), rpe: e.best.rpe }) : tr('trainingBest', { set: set(e.best.w, e.best.r) }))
    : e.prev ? tr('trainingLastTime', { set: set(e.prev.w, e.prev.r) }) : trCount('trainingSetCount', e.total);
  const muscles = exMuscles(e.name), rest = tr('trainingRestShort', { time: clock(e.rest * 1000) });
  // In a superset the open line names its partners in place of the muscles.
  const lead = e.superset.length ? tr('trainingSupersetNames', { names: e.superset.join(` ${tr('trainingAnd')} `) }) : muscles;
  return { s1, s2: lead ? `${lead} · ${rest}` : rest.replace(/^./, c => c.toUpperCase()) };
}

export type CheckResult = 'done' | 'undone' | 'invalid';
/** Check a set off (filling blank fields from last time) or uncheck it. A checked set keeps last time's RPE unless one was picked.
 * `now` is when it was checked off: the Lock Screen's Log button can be saved a moment after it was pressed. */
export function checkSet(store: WorkoutStore, e: ExerciseView, s: SetView, now = Date.now()): CheckResult {
  const entryId = e.entry.id;
  if (s.done) { store.toggleDone(entryId, s.index); return 'undone'; }
  const weight = s.draft.weight || s.weightHint, reps = s.draft.reps || s.repsHint;
  if (!validateSet(weight, reps, e.unit).valid) return 'invalid';
  const patch: Partial<Draft> = {};
  if (weight !== s.draft.weight) patch.weight = weight;
  if (reps !== s.draft.reps) patch.reps = reps;
  if (store.isUnilateral(entryId)) {
    patch.rightWeight = s.draft.rightWeight || (s.lastRW != null ? s.rightWeightHint : weight);
    patch.rightReps = s.draft.rightReps || (s.lastRR != null ? s.rightRepsHint : reps);
  }
  if (Object.keys(patch).length) store.editDraft(entryId, s.index, patch);
  if (s.rpe == null && s.lastRpe != null) store.repo.localSave(rpeKey(entryId, s.index), s.lastRpe);
  return store.toggleDone(entryId, s.index, now) ? 'done' : 'undone';
}

/** Log or unlog one side of a unilateral set, filling that side's blank fields from its hints first, as a set is. */
export function checkSide(store: WorkoutStore, e: ExerciseView, s: SetView, side: Side, now = Date.now()): CheckResult {
  const entryId = e.entry.id;
  if (side === 'left' ? s.left : s.right) { store.toggleSide(entryId, s.index, side, now); return 'undone'; }
  const [wf, rf, wh, rh] = side === 'left' ? ['weight', 'reps', s.weightHint, s.repsHint] as const : ['rightWeight', 'rightReps', s.rightWeightHint, s.rightRepsHint] as const;
  const weight = s.draft[wf] || wh, reps = s.draft[rf] || rh;
  if (!validateSet(weight ?? '', reps ?? '', e.unit).valid) return 'invalid';
  const patch: Partial<Draft> = {};
  if (weight !== s.draft[wf]) patch[wf] = weight;
  if (reps !== s.draft[rf]) patch[rf] = reps;
  if (Object.keys(patch).length) store.editDraft(entryId, s.index, patch);
  if (s.rpe == null && s.lastRpe != null) store.repo.localSave(rpeKey(entryId, s.index), s.lastRpe);
  return store.toggleSide(entryId, s.index, side, now) ? 'done' : 'undone';
}

/** Put warm-ups ahead of the working sets, moving each set's RPE along with it so a rating stays on its own set. */
export function addWarmups(store: WorkoutStore, entryId: string, count: number) {
  const repo = store.repo, before = store.drafts(entryId).length;
  const rpes = Array.from({ length: before }, (_, i) => repo.localGet<number>(rpeKey(entryId, i)) ?? null);
  repo.atomic(() => {
    store.prependWarmups(entryId, count);
    const added = store.drafts(entryId).length - before;
    if (added <= 0) return;
    for (let i = 0; i < added; i++) repo.localSave(rpeKey(entryId, i), null);
    rpes.forEach((v, i) => repo.localSave(rpeKey(entryId, i + added), v));
  });
}
/** Remove a set and give back a way to put it back exactly (its saved row, its draft and its RPE). Undo slots the set back
 * in its place around the sets as they are by then, so whatever was typed or logged in the meantime is kept. */
export function deleteSet(store: WorkoutStore, entryId: string, index: number) {
  const repo = store.repo, drafts = store.drafts(entryId), removed = drafts[index];
  const row = removed?.setId ? repo.get('sets', removed.setId) : undefined, saved = row ? { id: row.id, data: { ...row.data } } : null;
  const rpes = drafts.map((_, i) => repo.localGet<number>(rpeKey(entryId, i)) ?? null);
  store.removeSet(entryId, index);
  rpes.forEach((_, i) => repo.localSave(rpeKey(entryId, i), i < index ? rpes[i] : rpes[i + 1] ?? null));
  return () => repo.atomic(() => {
    if (!removed || repo.get('entries', entryId)?.deleted_at !== null) return;
    const now = store.drafts(entryId), at = Math.min(index, now.length);
    const nowRpes = now.map((_, i) => repo.localGet<number>(rpeKey(entryId, i)) ?? null);
    const back = [...now.slice(0, at), { ...removed, setId: saved?.id }, ...now.slice(at)];
    if (saved) repo.save('sets', { ...saved.data, position: at }, saved.id);
    back.forEach((d, i) => {
      const s = d.setId && d.setId !== saved?.id ? repo.get('sets', d.setId) : undefined;
      if (s && Number(s.data.position) !== i) repo.save('sets', { ...s.data, position: i }, s.id);
    });
    repo.localSave(`draft:${entryId}`, back);
    [...nowRpes.slice(0, at), rpes[index], ...nowRpes.slice(at)].forEach((v, i) => repo.localSave(rpeKey(entryId, i), v));
    store.recompute();
  });
}

/** Remove an exercise and give back a way to restore it with its sets and drafts. */
export function removeExercise(store: WorkoutStore, entryId: string) {
  const repo = store.repo, entry = repo.get('entries', entryId);
  if (!entry) return () => {};
  const rows = store.sets(entryId).map(r => ({ id: r.id, data: { ...r.data } })), drafts = store.drafts(entryId);
  // A superset of two comes apart when one of them goes, so Undo puts the whole group back as it was.
  const group = store.supersetGroup(entry);
  const members = group ? store.entries(String(entry.data.session_id)).filter(e => store.supersetGroup(e) === group).map(e => e.id) : [];
  store.removeExercise(entryId);
  return () => repo.atomic(() => {
    repo.save('entries', { ...entry.data }, entry.id);
    for (const r of rows) repo.save('sets', r.data, r.id);
    repo.localSave(`draft:${entryId}`, drafts);
    const options = new WorkoutOptions(repo);
    for (const id of members) { const row = repo.get('entries', id); if (row && row.deleted_at === null) options.write(row, { superset_group: group }); }
    store.recompute();
  });
}

/** Throw the workout away: its sets, exercises and the session itself, and any rest that was running. */
export function discardSession(store: WorkoutStore, sessionId: string) {
  const repo = store.repo;
  repo.atomic(() => {
    for (const e of store.entries(sessionId)) {
      for (const s of store.sets(e.id)) repo.remove('sets', s.id);
      repo.remove('entries', e.id);
    }
    repo.remove('sessions', sessionId);
    if (store.timer()?.sessionId === sessionId) repo.localSave('timer', null);
    store.recompute();
  });
}

/** The weight steppers in focus mode move by 5 lb (2.5 under 100) or 2.5 kg (1.25 under 45). */
export function stepWeight(value: number, unit: Unit, dir: 1 | -1) {
  const step = unit === 'kg' ? (value >= 45 ? 2.5 : 1.25) : (value >= 100 ? 5 : 2.5);
  return Math.max(0, Math.round((value + dir * step) / step) * step);
}

/* ---------- the redesigned logger's reads ---------- */

/** A set's mark in its number circle: W for a warm-up, F for a set to failure, otherwise its working number. */
export const setMark = (s: SetView) => s.warm ? 'W' : s.failure ? 'F' : String(s.num);
/** The set to log next in an exercise, or -1 when every set is logged. */
export const nextIn = (e: ExerciseView) => e.sets.findIndex(s => !s.done);
/** The side of a unilateral set that is up next, or null for a bilateral one or a finished set. */
export const sideUp = (e: ExerciseView, s: SetView): Side | null => e.unilateral ? s.side : null;
/** The exercise after `index` that still has a set to log, going round to the start; -1 when every one is done. */
export function nextUnfinished(view: LoggerView, index: number) {
  const n = view.exercises.length;
  for (let k = 1; k < n; k++) { const i = (index + k) % n; if (!view.exercises[i].all) return i; }
  return -1;
}
/** Which exercise the logger shows after a set of `entryId` is logged: its superset partner when the round goes on there,
 * the same exercise while it has sets left, and once its last set is in, the next one with sets left. */
export function focusAfterLog(view: LoggerView, entryId: string): string {
  const i = view.exercises.findIndex(e => e.entry.id === entryId);
  if (i < 0) return entryId;
  const e = view.exercises[i], cur = view.current?.entryId;
  if (cur && cur !== entryId && e.superset.length && view.exercises.some(x => x.entry.id === cur && e.superset.includes(x.label))) return cur;
  if (!e.all) return entryId;
  const n = nextUnfinished(view, i);
  return n < 0 ? entryId : view.exercises[n].entry.id;
}
/** The weight a step key or a record search moves by: the exercise's own step from its setup, then its equipment's,
 * then 5 lb (2.5 at 50 or under going down) or 2.5 kg. */
export function weightStep(store: Pick<WorkoutStore, 'preferences'>, name: string, unit: Unit, value: number, dir: 1 | -1) {
  const prefs = store.preferences(), own = step(prefs.exercise(name).equipment, unit, prefs.machine(name).step);
  if (own > 0) return own;
  const small = dir < 0 ? value <= (unit === 'kg' ? 22.5 : 50) : value < (unit === 'kg' ? 22.5 : 50);
  return unit === 'kg' ? (small ? 1.25 : 2.5) : (small ? 2.5 : 5);
}
/** A weight moved one step up or down, never below zero, landing on the step. */
export function stepped(store: Pick<WorkoutStore, 'preferences'>, name: string, unit: Unit, value: number, dir: 1 | -1) {
  const st = weightStep(store, name, unit, value, dir);
  return Math.max(0, Math.round((value + dir * st) / st) * st);
}

export interface ExerciseDetails {
  /** The best working set before this workout, by estimated one rep max. */ best: { w: number; r: number } | null;
  /** The estimated one rep max: the best before or today's, whichever is higher. */ e1rm: number;
  /** The weight at the next set's reps that would beat the best before. */ record: { w: number; r: number } | null;
  /** Estimated one rep max per workout, oldest first, the last six before this one and today's when a set is logged. */
  trend: { at: number; v: number; today: boolean }[];
  /** Last time's working sets and when. */ last: { at: number; sets: { w: number; r: number }[] } | null;
  /** The main muscle, then the helpers. */ main: string | null; more: string[];
}
/** What the exercise details hold, read from earlier workouts with this exercise. Warm-ups never count. */
export function exerciseDetails(store: WorkoutStore, session: Row, e: ExerciseView): ExerciseDetails {
  const started = Number(session.data.started_at), unit = e.unit;
  const past: { at: number; sets: { w: number; r: number }[] }[] = [];
  for (const s of store.history()) {
    if (s.id === session.id || Number(s.data.started_at) >= started) continue;
    const sets = store.entries(s.id).filter(x => x.data.exercise === e.name)
      .flatMap(x => store.working(x).filter(w => !w.warmup).map(w => ({ w: displayWeight(w.weight, unit), r: w.reps })));
    if (sets.length) past.push({ at: Number(s.data.started_at), sets });
  }
  let best: { w: number; r: number } | null = null;
  for (const p of past) for (const x of p.sets) if (!best || epley(x.w, x.r) > epley(best.w, best.r)) best = x;
  const before = best ? epley(best.w, best.r) : 0;
  // A one-side set counts by its weaker side, as it is saved and as earlier workouts were read, so an unchanged workout never reads as better.
  const todaySets = e.sets.filter(s => s.done && !s.warm).map(s => {
    const l = { w: +s.draft.weight || 0, r: +s.draft.reps || 0 };
    if (!e.unilateral) return l;
    const rt = { w: +(s.draft.rightWeight || s.draft.weight) || 0, r: +(s.draft.rightReps || s.draft.reps) || 0 };
    return epley(rt.w, rt.r) < epley(l.w, l.r) ? rt : l;
  });
  const today = todaySets.reduce((m, x) => Math.max(m, epley(x.w, x.r)), 0);
  const trend = past.slice(0, 6).reverse().map(p => ({ at: p.at, v: p.sets.reduce((m, x) => Math.max(m, epley(x.w, x.r)), 0), today: false }));
  if (today) trend.push({ at: started, v: today, today: true });
  let record: ExerciseDetails['record'] = null;
  const target = e.sets.find(s => !s.done);
  if (best && target && !target.warm) {
    const r = +(target.draft.reps || target.repsHint) || 0;
    let w = +(target.draft.weight || target.weightHint) || 0;
    if (r > 0) {
      for (let i = 0; i < 60 && epley(w, r) <= before + 0.01; i++) w = stepped(store, e.name, unit, w, 1);
      if (epley(w, r) > before + 0.01) record = { w, r };
    }
  }
  const lastRows = store.previous(e.entry).filter(r => store.setTag(String(r.data.entry_id), r) !== 'warmup');
  const lastSession = lastRows.length ? store.repo.get('entries', String(lastRows[0].data.entry_id))?.data.session_id : undefined;
  const lastAt = lastSession ? Number(store.repo.get('sessions', String(lastSession))?.data.started_at) : NaN;
  const ex = store.preferences().exercise(e.name);
  const label = (m: string) => muscleLabel(m);
  return {
    best, e1rm: Math.max(before, today), record, trend,
    last: lastRows.length ? { at: lastAt, sets: lastRows.map(r => ({ w: displayWeight(Number(r.data.weight_kg), unit), r: Number(r.data.reps) })) } : null,
    main: ex.main ? label(ex.main) : null, more: ex.helpers.filter(m => m !== ex.main).map(label),
  };
}

/** Whether a workout has anything to save: a checked-off working set, or one side of a unilateral working set (finishing
 * keeps that side as a one-side row). Warm-ups alone don't count. */
export const hasWork = (view: Pick<LoggerView, 'done' | 'exercises'>) =>
  view.done > 0 || view.exercises.some(e => e.unilateral && e.sets.some(s => !s.warm && (s.left || s.right)));
