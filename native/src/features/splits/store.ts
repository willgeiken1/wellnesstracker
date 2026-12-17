import { localDay } from '../../core/workout/rules';
import type { Repository } from '../../data/repository';
import type { Row } from '../../data/rows';
import { WorkoutStore, type TemplateExercise } from '../../data/workout/store';
import { PlanStore } from '../plans/store';
import type { Plan } from '../plans/schedule';
import { MUSCLE_GROUPS, muscleGroup, type MuscleGroup } from '../workout/training-data';
import {
  cleanState, dayFocus, estimateMin, finishDay, freshState, mondayOf, perWeekOf, plusDays, reconcile, sequence, sessionCells,
  skipToday, splitToday, swapNext, swapToday, timesPerWeek, trainToday, trainingIndex, unswapToday, waitingIndex, weekdayCells, weeklySets,
  type Coverage, type ExerciseMuscles, type FinishedSplit, type SplitDayDef, type SplitDef, type SplitMode, type SplitState, type SplitToday, type WeekCell,
} from './model';
import { defaultWeek, splitPreset, suggestFor, type SplitPreset } from './presets';
import { eq, merge3, mergeList } from './undo';

/*
 * Where a split lives (local first, through the app's own repository):
 * - Each split day is a workout template: the synced `routines` and `routine_exercises` rows, so its exercises reach the
 *   account like every other template and the logger loads them as it always has.
 * - How it runs (Rotate in order or Set weekdays) and the weekly target go through the plan store, which keeps them in the
 *   synced `plans` row when that table is switched on, and on this phone until then.
 * - The split itself (its name, the preset it came from, the order of its days, each day's muscles and weekday) and where
 *   it has got to (the day up, a day that waits, today's swap or skip) stay on this phone, as the plan's membership does
 *   (IN-M209). The plan store is kept in step, so every other Training tile reads the same days.
 */
const DEF = 'split:def', STATE = 'split:state', LIBRARY = 'split:library';
/** A saved split that isn't the one in use: kept as it was, with where it had got to, so switching back carries on. */
interface Saved { def: SplitDef; state: SplitState | null }
export interface SplitSummary { id: string; name: string; days: number; mode: SplitMode; perWeek: number; active: boolean }
const newId = () => `sp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const restId = () => `rest:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export interface DayDraft { name: string; focus: MuscleGroup[] | null; exercises: TemplateExercise[]; /** An existing template to keep. */ routineId?: string }
export interface SplitDayView {
  index: number; routineId: string; name: string; focus: MuscleGroup[];
  /** A rest day in Rotate in order: no exercises, and it never starts a workout. */
  rest: boolean;
  exercises: { name: string; sets: number; repMin: number; repMax: number }[];
  sets: number; min: number; weekdays: number[];
}
export interface SplitView {
  def: SplitDef; state: SplitState; today: string; days: SplitDayView[]; now: SplitToday;
  live: { id: string; name: string; routineId: string | null } | null;
  /** Rotate in order: sessions this week against the target. Set weekdays: split days done against the weekdays set. */
  week: { done: number; target: number; cells: WeekCell[] };
  coverage: Coverage[];
  /** The day a change left waiting, which comes next (model.waitingIndex): -1 when none. */
  waits: number;
}
/** Takes a change back. False when it can't: what it changed has been changed again since, and that newer change stays. */
export type Undo = () => void | false;

export const exercisesOf = (e: readonly (readonly [string, number, number, number])[]): TemplateExercise[] =>
  e.map(([exercise, sets, lo, hi]) => ({ exercise, target_sets: sets, target_reps: hi, rep_min: lo, rep_max: hi }));
const validDay = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Training days a week the person is aiming for: the chosen split's (its target in Rotate in order, the weekdays set in Set
 * weekdays), otherwise the plan's own target, and three when neither can be read.
 */
export function weeklyTarget(repo: Repository): number {
  try {
    const def = new SplitStore(repo).def();
    if (def) { const n = perWeekOf(def); if (n >= 1) return n; }
  } catch { /* fall back to the plan */ }
  try { return new PlanStore(repo).read().daysPerWeek; } catch { return 3; }
}

export class SplitStore {
  readonly workout: WorkoutStore;
  readonly plans: PlanStore;
  constructor(readonly repo: Repository) { this.workout = new WorkoutStore(repo); this.plans = new PlanStore(repo); }

  /** The split, with any day whose template has gone left out; null until one is chosen. */
  def(): SplitDef | null { return this.readDef(true); }
  /** The split as saved; with `synced`, how it runs is read from the synced plan row, which another phone may have changed. */
  private readDef(synced: boolean): SplitDef | null {
    const raw = this.repo.localGet<SplitDef | null>(DEF);
    if (!raw || raw.v !== 1 || !Array.isArray(raw.days)) return null;
    const live = new Set(this.workout.templates().filter(r => r.deleted_at === null).map(r => r.id));
    const keep = raw.days.map((d, i) => ({ d, i })).filter(x => x.d && (x.d.rest === true || live.has(x.d.routineId)));
    const remap = new Map(keep.map((x, j) => [x.i, j]));
    const week = Array.from({ length: 7 }, (_, i) => { const w = Array.isArray(raw.week) ? raw.week[i] : -1; return remap.get(w) ?? -1; });
    const def: SplitDef = { v: 1, ...(typeof raw.id === 'string' ? { id: raw.id } : {}), key: String(raw.key ?? 'custom'), name: String(raw.name ?? ''), mode: raw.mode === 'weekdays' ? 'weekdays' : 'rotate',
      perWeek: Math.max(1, Math.min(7, Math.round(Number(raw.perWeek)) || 3)), days: keep.map(x => ({ routineId: x.d.routineId, focus: x.d.focus ?? null, ...(x.d.rest === true ? { rest: true } : {}) })),
      week, since: validDay(raw.since) ? raw.since : localDay(new Date()) };
    // Another phone may have changed how it runs: the synced plan row wins once that table is on.
    if (synced && this.repo.syncFlags?.syncedV1Columns && this.repo.list('plans').length) {
      const p = this.plans.read();
      def.mode = p.mode === 'fixed' ? 'weekdays' : 'rotate';
      if (def.mode === 'rotate') def.perWeek = p.daysPerWeek;
    }
    return def;
  }
  chosen() { return this.def() !== null; }
  private sequenceNow() { return this.repo.localGet<number>('plans:sequence') ?? 0; }
  /** Split workouts finished so far: each one's launch sequence (written when a split day starts) and its day. */
  finished(def: SplitDef): FinishedSplit[] {
    const ids = new Set(def.days.map(d => d.routineId));
    return this.repo.list('sessions').filter(s => s.data.finished_at != null && ids.has(String(s.data.routine_id ?? '')))
      .map(s => ({ s, seq: this.repo.localGet<number>(`plans:session:${s.id}`) }))
      .filter((x): x is { s: Row; seq: number } => typeof x.seq === 'number')
      .map(({ s, seq }) => ({ seq, routineId: String(s.data.routine_id), day: String(s.data.day) }));
  }
  /** Where the split has got to today, with every split workout finished since folded in (read only). */
  state(def: SplitDef, today = localDay(new Date())): SplitState {
    return reconcile(def, cleanState(def, this.repo.localGet<SplitState>(STATE)), this.finished(def), today);
  }
  muscles = (name: string): ExerciseMuscles => {
    const ex = this.workout.preferences().exercise(name), main = muscleGroup(ex.main);
    return { main, helpers: [...new Set(ex.helpers.map(muscleGroup).filter((g): g is MuscleGroup => !!g && g !== main))] };
  };
  dayName(routineId: string) { return String(this.repo.get('routines', routineId)?.data.name ?? ''); }
  days(def: SplitDef): SplitDayView[] {
    return def.days.map((d, index) => {
      // A rest day has no workout. One that was a training day keeps its template, and its name, for when it trains again.
      if (d.rest) return { index, routineId: d.routineId, name: d.routineId.startsWith('rest:') ? '' : this.dayName(d.routineId), focus: [], rest: true, exercises: [], sets: 0, min: 0, weekdays: [] };
      const exercises = this.workout.templateExercises(d.routineId).map(e => {
        const target = Number(e.data.target_reps) || 8, repMin = Number(e.data.rep_min ?? target) || target;
        return { name: String(e.data.exercise), sets: Number(e.data.target_sets) || 3, repMin, repMax: Number(e.data.rep_max ?? target) || repMin };
      });
      const sets = exercises.reduce((n, e) => n + e.sets, 0);
      return { index, routineId: d.routineId, name: this.dayName(d.routineId), focus: dayFocus(d.focus, exercises, this.muscles), rest: false, exercises, sets,
        min: estimateMin(sets), weekdays: def.week.map((w, i) => w === index ? i : -1).filter(i => i >= 0) };
    });
  }

  /** Everything the tile and the Split screen show, for today. */
  view(now = new Date()): SplitView | null {
    const def = this.def();
    if (!def) return null;
    const today = localDay(now), state = this.state(def, today), days = this.days(def);
    const active = this.workout.active();
    const live = active ? { id: active.id, name: String(active.data.name ?? ''), routineId: active.data.routine_id ? String(active.data.routine_id) : null } : null;
    const finished = this.finished(def);
    const doneToday = finished.some(f => f.day === today);
    const t = splitToday(def, state, { today, live: live ? { routineId: live.routineId } : null, doneToday }, 3);
    const name = (i: number) => days[i]?.name ?? '';
    const monday = mondayOf(today);
    let week: SplitView['week'];
    if (def.mode === 'rotate') {
      const done = this.workout.history().filter(s => String(s.data.day) >= monday && String(s.data.day) <= today)
        .sort((a, b) => Number(a.data.started_at) - Number(b.data.started_at)).map(s => String(s.data.name ?? ''));
      const upcoming = this.upcoming(def, state, t, today).map(name);
      week = { done: done.length, target: def.perWeek, cells: sessionCells(done, live ? live.name : null, upcoming, def.perWeek, t.kind === 'planned') };
    } else {
      const trained = new Map<string, string>();
      for (const s of this.workout.history().slice().reverse()) { const d = String(s.data.day); if (d >= monday && !trained.has(d)) trained.set(d, String(s.data.name ?? '')); }
      const todayCell = t.kind === 'live' ? { kind: 'live' as const, name: live?.name ?? '' }
        : t.kind === 'done' ? { kind: 'done' as const, name: trained.get(today) ?? '' }
          : t.kind === 'skipped' ? { kind: 'skip' as const, name: name(t.focus) }
            : t.kind === 'planned' ? { kind: 'plan' as const, name: name(t.focus) } : { kind: 'rest' as const, name: '' };
      week = { done: finished.filter(f => f.day >= monday && f.day <= today).length, target: perWeekOf(def),
        cells: weekdayCells(def, monday, today, trained, name, todayCell) };
    }
    const training = days.filter(d => !d.rest).length;
    const times = def.mode === 'rotate' ? days.map(d => d.rest || !training ? 0 : def.perWeek / training) : timesPerWeek(def, days.length);
    const coverage = weeklySets(days.map(d => d.exercises), times, this.muscles);
    return { def, state, today, days, now: t, live, week, coverage, waits: waitingIndex(def, state, t, today) };
  }
  /** The split days still to come, in order, starting with the one front and centre (seven at most). */
  private upcoming(def: SplitDef, s: SplitState, t: SplitToday, today: string): number[] {
    const tomorrow = plusDays(today, 1), base = { ...s, swap: s.day === today ? s.swap : null };
    if (t.kind === 'live') return t.focus >= 0 ? sequence(def, finishDay(def, s, t.focus), tomorrow, 7) : sequence(def, base, today, 7);
    if (t.focus < 0) return [];
    if (t.kind === 'planned') return [t.focus, ...sequence(def, finishDay(def, base, t.focus), tomorrow, 6)];
    return sequence(def, base, tomorrow, 7);
  }

  /* ---------- choosing a split ---------- */
  /** A preset's days, ready to use: templates of the current plan with the same names are kept, with their exercises. */
  presetDrafts(preset: SplitPreset): DayDraft[] {
    const current = this.plans.read().days.map(d => ({ id: d.routineId, name: this.dayName(d.routineId).toLowerCase() }));
    const reuse = preset.days.every(d => current.some(c => c.name === d.name.toLowerCase()));
    return preset.days.map(d => {
      const keep = reuse ? current.find(c => c.name === d.name.toLowerCase()) : undefined;
      return { name: d.name, focus: d.focus ? [...d.focus] : null, routineId: keep?.id,
        exercises: keep ? this.workout.templateExercises(keep.id).map(e => ({ exercise: String(e.data.exercise), target_sets: Number(e.data.target_sets) || 3,
          target_reps: Number(e.data.target_reps) || 8, rep_min: (e.data.rep_min as number | null) ?? undefined, rep_max: (e.data.rep_max as number | null) ?? undefined }))
          : exercisesOf(d.ex) };
    });
  }
  /** Where a preset starts when its days are the plan's own: the plan's next day; otherwise the first. */
  presetStart(drafts: DayDraft[]) {
    if (!drafts.every(d => d.routineId)) return 0;
    const days = this.plans.read().days, next = days[this.plans.nextIndex()]?.routineId;
    const i = drafts.findIndex(d => d.routineId === next);
    return i < 0 ? 0 : i;
  }
  /** A built split's days: each one's muscles, with two suggested exercises per muscle when asked. */
  blankDrafts(days: { name: string; focus: MuscleGroup[] }[], suggest: boolean): DayDraft[] {
    const group = (n: string) => this.muscles(n).main;
    return days.map(d => ({ name: d.name.trim(), focus: d.focus.length ? MUSCLE_GROUPS.filter(m => d.focus.includes(m)) : null,
      exercises: suggest ? exercisesOf(d.focus.flatMap(m => suggestFor(m, group))) : [] }));
  }
  /** Make a split the current one. Its days become templates (or keep the ones given), and it starts on `start`. */
  choose(input: { key: string; name: string; mode: SplitMode; perWeek: number; week?: number[]; days: DayDraft[]; start?: number }, now = new Date()): Undo {
    if (!input.days.length || input.days.some(d => !d.name.trim())) throw Error('Invalid split.');
    const before = this.snapshot(), created: string[] = [];
    const today = localDay(now);
    this.repo.atomic(() => {
      const ids = input.days.map(d => {
        if (d.routineId && this.repo.get('routines', d.routineId)?.deleted_at === null) return d.routineId;
        const id = this.workout.saveTemplate(d.name, d.exercises).id;
        created.push(id);
        return id;
      });
      this.keepCurrent();
      const n = ids.length, week = input.week && input.week.length === 7 ? input.week.map(w => w >= 0 && w < n ? w : -1) : defaultWeek(n, input.perWeek);
      const def: SplitDef = { v: 1, id: newId(), key: input.key, name: input.name.trim().slice(0, 60), mode: input.mode, perWeek: Math.max(1, Math.min(7, input.perWeek)),
        days: ids.map((routineId, i) => ({ routineId, focus: input.days[i].focus })), week, since: today };
      this.repo.localSave(DEF, def);
      const start = Math.max(0, Math.min(n - 1, input.start ?? 0));
      // In Set weekdays a chosen first day waits for the next session, then the week carries on (v21 `apply`).
      this.repo.localSave(STATE, def.mode === 'rotate' ? freshState(def, start, this.sequenceNow()) : freshState(def, 0, this.sequenceNow(), start > 0 ? start : null));
      this.project(def);
    });
    return this.undoer(before, created);
  }
  /** Keep the plan's days as they are and call them the split (the Split screen before one is chosen). */
  adoptPlan(name: string): Undo | null {
    const p = this.plans.read();
    if (!p.days.length) return null;
    const week = Array.from({ length: 7 }, (_, wd) => p.days.findIndex(d => d.weekdays.includes(wd)));
    return this.choose({ key: 'custom', name: this.plans.name() || name, mode: p.mode === 'fixed' ? 'weekdays' : 'rotate', perWeek: p.daysPerWeek,
      week: week.some(w => w >= 0) ? week : undefined, days: p.days.map(d => ({ name: this.dayName(d.routineId), focus: null, exercises: [], routineId: d.routineId })),
      start: this.plans.nextIndex() });
  }
  private snapshot() {
    return { def: this.repo.localGet<SplitDef | null>(DEF) ?? null, state: this.repo.localGet<SplitState | null>(STATE) ?? null,
      library: this.repo.localGet<Saved[]>(LIBRARY) ?? null,
      plan: this.repo.localGet<unknown>('plans:definition') ?? null, planRead: this.plans.read(), name: this.repo.localGet<string>('plans:name') ?? null };
  }
  private restore(s: ReturnType<SplitStore['snapshot']>, created: string[]) {
    this.repo.atomic(() => {
      for (const id of created) this.workout.deleteTemplate(id);
      this.repo.localSave(DEF, s.def);
      this.repo.localSave(STATE, s.state);
      this.repo.localSave(LIBRARY, s.library ?? []);
      if (s.planRead.days.length && s.planRead.days.every(d => this.repo.get('routines', d.routineId)?.deleted_at === null)) this.plans.save(s.planRead);
      else this.repo.localSave('plans:definition', s.plan ?? { days: [] });
      if (s.name !== null) this.repo.localSave('plans:name', s.name);
    });
  }
  /** The Undo for a change made since `before` (call it once the change is written). */
  private undoer(before: ReturnType<SplitStore['snapshot']>, created: string[]): Undo {
    const after = this.snapshot(), made = created.map(id => ({ id, rows: this.rowsOf(id) }));
    return () => this.undoFrom(before, after, made);
  }
  /**
   * Take one change back. While nothing has changed since, everything goes back as it was. Otherwise only what the
   * change did that still reads as it left it: a day it added comes out, a day it removed goes back in its place, a day
   * it moved goes back, the weekdays and settings it changed go back, and every newer or unrelated edit stays.
   * Templates the change made go only when nothing uses them and they are still as made; once one has been edited
   * since, the change is not taken back at all.
   */
  private undoFrom(b: ReturnType<SplitStore['snapshot']>, a: ReturnType<SplitStore['snapshot']>, made: { id: string; rows: TemplateExercise[] }[]): void | false {
    const c = this.snapshot();
    // A day this change made that has been filled in since (exercises added, changed or taken out) is the user's work
    // now: taking the change back would leave that template unreachable, so the Undo is refused instead.
    if (made.some(m => !eq(this.rowsOf(m.id), m.rows))) return false;
    const gone = (keep: (SplitDef | null)[]) => made.filter(m => {
      const used = keep.some(d => d?.days.some(x => x.routineId === m.id)) || (this.repo.localGet<Saved[]>(LIBRARY) ?? []).some(x => x.def?.days?.some(d => d.routineId === m.id));
      return !used && eq(this.rowsOf(m.id), m.rows) && !this.repo.list('sessions').some(s => s.data.routine_id === m.id);
    }).map(m => m.id);
    if (eq(c.def, a.def) && eq(c.state, a.state) && eq(c.library, a.library)) {
      this.restore(b, []);
      this.repo.atomic(() => { for (const id of gone([b.def])) this.workout.deleteTemplate(id); });
      return;
    }
    const bid = b.def?.id, aid = a.def?.id;
    if (!b.def || !a.def || !c.def || c.def.id !== aid) return false;
    // Another split was chosen or switched to, and edited since: switch back (the edited one is kept in Your splits).
    if (bid !== aid) {
      if (!bid || !this.library().some(x => x.def.id === bid)) return false;
      this.switchTo(bid);
      return;
    }
    const days = mergeList(b.def.days, a.def.days, c.def.days, d => d.routineId);
    const ids = (d: SplitDef) => (Array.isArray(d.week) ? d.week : []).map(w => d.days[w]?.routineId ?? null);
    const wb = ids(b.def), wa = ids(a.def), wc = ids(c.def);
    const week = Array.from({ length: 7 }, (_, i) => { const r = merge3(wb[i] ?? null, wa[i] ?? null, wc[i] ?? null); return r ? days.findIndex(d => d.routineId === r) : -1; });
    const def: SplitDef = { ...c.def, name: merge3(b.def.name, a.def.name, c.def.name), mode: merge3(b.def.mode, a.def.mode, c.def.mode),
      perWeek: merge3(b.def.perWeek, a.def.perWeek, c.def.perWeek), days, week };
    // Where the split had got to goes back only while nothing has moved it on since; either way it follows its days.
    const from = eq(c.state, a.state) ? { s: b.state, d: b.def } : { s: c.state, d: c.def };
    const at = (i: number | null | undefined) => i == null || i < 0 ? -1 : days.findIndex(d => d.routineId === from.d.days[i]?.routineId);
    const state = from.s ? { ...from.s, ptr: Math.max(0, at(from.s.ptr)), carry: at(from.s.carry) >= 0 ? at(from.s.carry) : null, swap: at(from.s.swap) >= 0 ? at(from.s.swap) : null } : undefined;
    const library = mergeList(b.library ?? [], a.library ?? [], c.library ?? [], x => String(x.def?.id ?? ''));
    if (eq(def, c.def) && eq(library, c.library ?? [])) return false;
    this.repo.atomic(() => {
      this.repo.localSave(LIBRARY, library);
      this.write(def, state);
      for (const id of gone([def])) this.workout.deleteTemplate(id);
    });
  }
  /** Keep the plan store in step with the split, so the Up next, This week and Plan days tiles read the same days. */
  private project(def: SplitDef) {
    const fixed = def.mode === 'weekdays';
    // Rest days hold a place in the order only: the plan store's days are the ones with a template.
    const days = def.days.map((d, i) => ({ d, routineId: d.routineId, weekdays: def.week.map((w, wd) => w === i ? wd : -1).filter(wd => wd >= 0) }))
      .filter(x => !x.d.rest).map(({ routineId, weekdays }) => ({ routineId, weekdays }));
    // In Set weekdays a day with no weekday yet simply doesn't run, so it stays out of the plan rather than turning the
    // whole plan into a rotation (the synced plan row decides the mode on every phone).
    this.plans.save({ mode: fixed ? 'fixed' : 'rotation',
      daysPerWeek: Math.max(1, Math.min(7, perWeekOf(def) || 1)), days: fixed ? days.filter(d => d.weekdays.length) : days });
    this.plans.setName(def.name);
  }
  private write(def: SplitDef, state?: SplitState) {
    this.repo.atomic(() => {
      this.repo.localSave(DEF, def);
      if (state) this.repo.localSave(STATE, state);
      this.project(def);
    });
  }
  private change(fn: (def: SplitDef, s: SplitState, today: string) => SplitState, now = new Date()): Undo {
    const def = this.def();
    if (!def) return () => {};
    const today = localDay(now), prior = this.repo.localGet<SplitState>(STATE) ?? null, s = this.state(def, today), next = fn(def, s, today);
    this.repo.localSave(STATE, next);
    // Undo puts back where the split had got to, unless it has moved on since (a workout finished, another change).
    return () => {
      if (!eq(this.repo.localGet<SplitState>(STATE) ?? null, next)) return false;
      this.repo.localSave(STATE, prior);
    };
  }

  /* ---------- the Change menu ---------- */
  /** Do another day today: the day it replaces waits and comes next. While today's is going or done, it changes the next session. */
  swap(to: number, now = new Date()) {
    const v = this.view(now);
    // A rest day is never picked to train: it has no workout.
    if (v?.days[to]?.rest) return () => {};
    if (v && (v.now.kind === 'live' || v.now.kind === 'done')) return this.change((_def, s) => swapNext(s, to), now);
    return this.change((def, s, today) => swapToday(def, s, today, to), now);
  }
  /**
   * The Split tile's track (Insight Mockup v40, Will Dec 17 "Tap the track"): the day tapped is the one up, and the day it
   * replaces waits and comes next. A tap on the day that waits puts it back. While today's is done it changes the next
   * session the same way. Null when nothing changes (a workout going, a rest day, the day already up).
   */
  trackPick(to: number, now = new Date()): { undo: Undo; back: boolean; waits: number } | null {
    const def = this.def(), v = this.view(now);
    if (!def || !v || !v.days[to] || v.days[to].rest || v.now.kind === 'live') return null;
    const today = localDay(now), s = v.state;
    if (v.now.kind === 'done') {
      const own = sequence(def, { ...s, carry: null }, plusDays(today, 1), 1)[0] ?? -1;
      if (to === v.now.focus) return null;
      if (to === own) return { undo: this.change((_d, st) => ({ ...st, carry: null }), now), back: true, waits: -1 };
      return { undo: this.change((_d, st) => swapNext(st, to), now), back: false, waits: own };
    }
    if (v.now.kind === 'skipped') {
      const cur = trainingIndex(def, s, today);
      return { undo: this.change((d, st, t) => swapToday(d, st, t, to), now), back: false, waits: cur !== to ? cur : -1 };
    }
    if (v.now.kind === 'planned' && to === v.now.focus) return null;
    const own = trainingIndex(def, unswapToday(def, s, today), today);
    if (to === own) return { undo: this.change((d, st, t) => unswapToday(d, st, t), now), back: true, waits: -1 };
    return { undo: this.change((d, st, t) => swapToday(d, unswapToday(d, st, t), t, to), now), back: false, waits: own };
  }
  /** Pick the day to train: in Rotate in order the order carries on from it; with set weekdays it is today's only. */
  pickDay(to: number, now = new Date()) {
    const def = this.def();
    if (!def?.days[to] || def.days[to].rest) return () => {};
    if (def.mode === 'weekdays') return this.swap(to, now);
    const v = this.view(now);
    // While today's workout is going or done, the order carries on from the day picked for the next session. A workout
    // still going doesn't move it on when it ends, since it isn't the day up any more.
    if (v && (v.now.kind === 'live' || v.now.kind === 'done')) return this.change((_d, s) => ({ ...s, ptr: to, carry: null }), now);
    return this.change((_d, s, today) => ({ ...s, ptr: to, carry: null, swap: null, skipped: false, day: today }), now);
  }
  /** Skip today's day: it waits and is the next session. */
  skip(now = new Date()) { return this.change((def, s, today) => skipToday(def, s, today), now); }
  /** Train today on a rest day, after a skip or after today's day is done. */
  trainToday(now = new Date()) { return this.change((def, s, today) => trainToday(def, s, today), now); }

  /** Start a split day: the logger opens with its exercises, and finishing it moves the split on. Freestyle (no day) never does. */
  startDay(routineId: string, now = Date.now()) {
    if (this.workout.active()) throw Error('A workout is going.');
    return this.repo.atomic(() => {
      const session = this.workout.start(routineId, now);
      const seq = this.sequenceNow() + 1;
      this.repo.localSave('plans:sequence', seq);
      this.repo.localSave(`plans:session:${session.id}`, seq);
      return session;
    });
  }

  /* ---------- editing ---------- */
  setMode(mode: SplitMode) {
    const def = this.def();
    if (!def || def.mode === mode) return;
    // A first week of weekdays goes to the training days only: a rest day never gets a weekday.
    const train = def.days.map((d, i) => d.rest ? -1 : i).filter(i => i >= 0);
    const week = mode === 'weekdays' && !def.week.some(w => w >= 0) ? defaultWeek(train.length, def.perWeek).map(w => w >= 0 ? train[w] ?? -1 : -1) : def.week;
    this.write({ ...def, mode, week });
  }
  setPerWeek(n: number) { const def = this.def(); if (def) this.write({ ...def, perWeek: Math.max(1, Math.min(7, Math.round(n))) }); }
  /** One weekday's day in Set weekdays (-1: rest). */
  setWeekday(weekday: number, day: number) {
    const def = this.def();
    if (!def || weekday < 0 || weekday > 6) return;
    const week = def.week.slice(); week[weekday] = day >= 0 && day < def.days.length ? day : -1;
    this.write({ ...def, week });
  }
  setWeek(week: number[]) { const def = this.def(); if (def && week.length === 7) this.write({ ...def, week: week.map(w => w >= 0 && w < def.days.length ? w : -1) }); }
  rename(name: string) { const def = this.def(); if (def && name.trim()) this.write({ ...def, name: name.trim().slice(0, 60) }); }
  renameDay(index: number, name: string) {
    const def = this.def(), d = def?.days[index];
    if (!d || !name.trim()) return;
    const rows = this.workout.templateExercises(d.routineId).map(e => ({ id: e.id, exercise: String(e.data.exercise), target_sets: Number(e.data.target_sets) || 3,
      target_reps: Number(e.data.target_reps) || 8, rep_min: (e.data.rep_min as number | null) ?? undefined, rep_max: (e.data.rep_max as number | null) ?? undefined,
      superset_group: (e.data.superset_group as string | null) ?? undefined }));
    this.workout.saveTemplate(name.trim().slice(0, 60), rows, d.routineId);
  }
  setFocus(index: number, focus: MuscleGroup[]) {
    const def = this.def();
    if (!def?.days[index]) return;
    const days = def.days.map((d, i) => i === index ? { ...d, focus: focus.length ? MUSCLE_GROUPS.filter(m => focus.includes(m)) : null } : d);
    this.write({ ...def, days });
  }
  /**
   * The plan builder's save, made through the chosen split so the Split screen and its rotation have the same days: the
   * builder's days in its order (a day kept keeps its muscles), how it runs, the weekly target and the weekdays set.
   * False when no split is chosen, and the plan is saved on its own.
   */
  applyPlan(plan: Plan): boolean {
    const def = this.def();
    if (!def) return false;
    const focus = new Map(def.days.map(d => [d.routineId, d.focus]));
    // The builder holds the training days only, so each rest day stays after the day it followed (at the end, if that
    // day went), and a save that changes nothing leaves the split, and where it has got to, as it was.
    const after = new Map<string | null, SplitDayDef[]>();
    let prev: string | null = null;
    for (const d of def.days) if (d.rest) after.set(prev, [...after.get(prev) ?? [], d]); else prev = d.routineId;
    const days: SplitDayDef[] = [...after.get(null) ?? []], placed = new Set<string | null>([null]);
    for (const d of plan.days) {
      days.push({ routineId: d.routineId, focus: focus.get(d.routineId) ?? null });
      if (after.has(d.routineId)) { days.push(...after.get(d.routineId)!); placed.add(d.routineId); }
    }
    for (const [k, rest] of after) if (!placed.has(k)) days.push(...rest);
    const at = new Map(days.map((d, i) => [d.routineId, i]));
    const mode: SplitMode = plan.mode === 'fixed' ? 'weekdays' : 'rotate';
    const week = mode === 'weekdays'
      ? Array.from({ length: 7 }, (_, wd) => { const d = plan.days.find(x => x.weekdays.includes(wd)); return d ? at.get(d.routineId) ?? -1 : -1; })
      : def.week.map(w => w >= 0 && def.days[w] ? at.get(def.days[w].routineId) ?? -1 : -1);
    const same = def.days.length <= days.length && def.days.every((d, i) => days[i]?.routineId === d.routineId);
    const next = { ...def, mode, perWeek: Math.max(1, Math.min(7, Math.round(plan.daysPerWeek))), days, week };
    // Days only added at the end leave where the split has got to as it is; any other change starts it again.
    this.write(next, same ? undefined : freshState(next, 0, this.sequenceNow()));
    return true;
  }
  /* ---------- several splits ---------- */
  private library(): Saved[] {
    const raw = this.repo.localGet<Saved[]>(LIBRARY);
    return Array.isArray(raw) ? raw.filter(x => x && x.def && x.def.v === 1 && Array.isArray(x.def.days) && typeof x.def.id === 'string') : [];
  }
  /** The split in use goes into the saved list as it is (never lost when another is chosen or switched to). */
  private keepCurrent() {
    const cur = this.repo.localGet<SplitDef | null>(DEF);
    if (!cur || cur.v !== 1 || !Array.isArray(cur.days) || !cur.days.length) return;
    const id = typeof cur.id === 'string' ? cur.id : newId(), live = this.def();
    const saved = this.library().filter(x => x.def.id !== id);
    // How it runs is kept as it runs now, which the synced plan row may have changed since it was saved here.
    this.repo.localSave(LIBRARY, [{ def: { ...cur, id, ...(live ? { mode: live.mode, perWeek: live.perWeek } : {}) }, state: this.repo.localGet<SplitState | null>(STATE) ?? null }, ...saved]);
  }
  /** Every split kept on this phone: the one in use first, then the saved ones, newest first. */
  splits(): SplitSummary[] {
    const sum = (d: SplitDef, active: boolean): SplitSummary => ({ id: d.id ?? 'current', name: String(d.name ?? ''), mode: d.mode === 'weekdays' ? 'weekdays' : 'rotate',
      days: d.days.filter(x => !x.rest).length, perWeek: d.mode === 'weekdays' ? (Array.isArray(d.week) ? d.week.filter(w => w >= 0).length : 0) : Number(d.perWeek) || 3, active });
    const cur = this.def();
    return [...(cur ? [sum(cur, true)] : []), ...this.library().map(x => sum(x.def, false))];
  }
  /** Use a saved split: the one in use is saved first, and the chosen one carries on from where it was left. */
  switchTo(id: string): Undo {
    const target = this.library().find(x => x.def.id === id);
    if (!target) return () => {};
    const before = this.snapshot();
    this.repo.atomic(() => {
      this.keepCurrent();
      this.repo.localSave(LIBRARY, this.library().filter(x => x.def.id !== id));
      this.repo.localSave(DEF, target.def);
      // The plan row still describes the split being left, so the chosen one's own way of running is read and projected.
      const def = this.readDef(false);
      this.repo.localSave(STATE, def ? cleanState(def, target.state ?? undefined) : target.state);
      if (def) this.project(def);
    });
    return this.undoer(before, []);
  }

  /** Delete a saved split (never the one in use). Its days' templates and every workout done with them stay; Undo puts it back. */
  removeSaved(id: string): Undo {
    const saved = this.library();
    if (!saved.some(x => x.def.id === id)) return () => {};
    const raw = this.repo.localGet<Saved[]>(LIBRARY) ?? [], next = saved.filter(x => x.def.id !== id);
    this.repo.localSave(LIBRARY, next);
    const key = (x: Saved) => String(x.def?.id ?? '');
    // Undo puts that split back where it was in the list; a split saved or deleted since stays as it is.
    return () => {
      const now = this.repo.localGet<Saved[]>(LIBRARY) ?? [];
      if (now.some(x => x.def?.id === id)) return false;
      this.repo.localSave(LIBRARY, mergeList(raw, next, now, key));
    };
  }

  /* ---------- days ---------- */
  /** Change the days (their order or which ones), keeping the weekdays, the day that is up and any day that waits on
   * the same days where they are still there. */
  /** Write a new list of days. Days are matched by id; `moved` maps an id that changed (a rest day given a template)
   * to its new one, so that day keeps its place: today stays today, and its weekdays stay its own. */
  private reshape(next: SplitDayDef[], now = new Date(), moved?: Map<string, string>): Undo {
    const def = this.def();
    if (!def) return () => {};
    const before = this.snapshot(), today = localDay(now), s = this.state(def, today);
    const idOf = (id: string | undefined) => id && moved?.get(id) || id;
    const at = (i: number | null) => i == null || i < 0 ? -1 : next.findIndex(d => d.routineId === idOf(def.days[i]?.routineId));
    const n = next.length, upId = idOf(def.days[s.ptr % (def.days.length || 1)]?.routineId);
    let ptr = upId ? next.findIndex(d => d.routineId === upId) : 0;
    // The day up was removed: the day after it in the old order comes up instead.
    if (ptr < 0) { ptr = 0; for (let k = 1; k <= def.days.length; k++) { const j = at((s.ptr + k) % def.days.length); if (j >= 0) { ptr = j; break; } } }
    const carry = at(s.carry), swap = at(s.swap);
    const week = def.week.map(w => at(w));
    const nextDef: SplitDef = { ...def, days: next, week };
    const state: SplitState = { ...s, ptr: n ? ptr : 0, carry: carry >= 0 ? carry : null, swap: swap >= 0 ? swap : null };
    this.write(nextDef, state);
    return this.undoer(before, []);
  }
  /** Take a day out of the split. Its template and every workout done with it stay (Undo puts the day back). */
  removeDay(index: number, now = new Date()): Undo {
    const def = this.def();
    if (!def?.days[index]) return () => {};
    return this.reshape(def.days.filter((_, i) => i !== index), now);
  }
  /** Move a day to another place in the order. */
  moveDay(from: number, to: number, now = new Date()): Undo {
    const def = this.def();
    if (!def?.days[from] || to < 0 || to >= def.days.length || from === to) return () => {};
    const days = def.days.slice(), [d] = days.splice(from, 1);
    days.splice(to, 0, d);
    return this.reshape(days, now);
  }
  /** A copy of a day right after it, with the same exercises. */
  duplicateDay(index: number, name: string, now = new Date()): Undo {
    const def = this.def(), d = def?.days[index];
    if (!def || !d) return () => {};
    const before = this.snapshot();
    let undo: Undo = () => {};
    this.repo.atomic(() => {
      let copy: SplitDayDef;
      // A training day made a rest day keeps its template (for when it trains again), so its copy gets a copy of it.
      const kept = this.repo.get('routines', d.routineId)?.deleted_at === null;
      if (d.rest && !kept) copy = { routineId: restId(), focus: null, rest: true };
      else {
        const rows = this.rowsOf(d.routineId);
        const id = this.workout.saveTemplate(name.trim().slice(0, 60) || this.dayName(d.routineId), rows.map(({ id: _id, ...r }) => r)).id;
        // The copy's rows are new, so each takes its original's one-side-at-a-time setting.
        this.rowsOf(id).forEach((r, i) => {
          const from = rows[i];
          if (r.id && from?.id && from.exercise === r.exercise && this.repo.localGet<boolean>(`routineUnilateral:${from.id}`) === true) this.repo.localSave(`routineUnilateral:${r.id}`, true);
        });
        copy = d.rest ? { routineId: id, focus: d.focus ?? null, rest: true } : { routineId: id, focus: d.focus ?? null };
      }
      const days = def.days.slice();
      days.splice(index + 1, 0, copy);
      this.reshape(days, now);
      const created = copy.routineId.startsWith('rest:') ? [] : [copy.routineId];
      undo = this.undoer(before, created);
    });
    return undo;
  }
  /** A rest day at the end of the order (Rotate in order). */
  addRestDay(now = new Date()): number {
    const def = this.def();
    if (!def) return -1;
    this.reshape([...def.days, { routineId: restId(), focus: null, rest: true }], now);
    return def.days.length;
  }
  /**
   * Make a day a rest day, or a training day again. A rested day keeps its place, its template and its exercises, so
   * training it again brings them all back; in Set weekdays its weekdays become rest. A day that was always a rest day
   * gets an empty template of its own (named `name`) when it becomes a training day.
   */
  setRest(index: number, rest: boolean, name = '', now = new Date()): Undo {
    const def = this.def(), d = def?.days[index];
    if (!def || !d || (d.rest === true) === rest) return () => {};
    const before = this.snapshot(), created: string[] = [];
    this.repo.atomic(() => {
      let routineId = d.routineId;
      if (!rest && this.repo.get('routines', routineId)?.deleted_at !== null) {
        routineId = this.workout.saveTemplate(name.trim().slice(0, 60) || 'Day', []).id;
        created.push(routineId);
      }
      const days = def.days.map((x, i) => i !== index ? x : rest ? { ...x, rest: true as const } : { routineId, focus: x.focus ?? null });
      this.reshape(days, now, routineId !== d.routineId ? new Map([[d.routineId, routineId]]) : undefined);
      if (rest && def.mode === 'weekdays') {
        const cur = this.def();
        if (cur) this.write({ ...cur, week: cur.week.map(w => w === index ? -1 : w) });
      }
    });
    return this.undoer(before, created);
  }
  /** A day's exercises as rows to save back, with their ids and settings. */
  rowsOf(routineId: string): TemplateExercise[] {
    return this.workout.templateExercises(routineId).map(e => ({ id: e.id, exercise: String(e.data.exercise), target_sets: Number(e.data.target_sets) || 3,
      target_reps: Number(e.data.target_reps) || 8, rep_min: (e.data.rep_min as number | null) ?? undefined, rep_max: (e.data.rep_max as number | null) ?? undefined,
      superset_group: (e.data.superset_group as string | null) ?? undefined }));
  }
  private writeRows(routineId: string, rows: TemplateExercise[]) {
    const count = new Map<string, number>();
    for (const r of rows) if (r.superset_group) count.set(r.superset_group, (count.get(r.superset_group) ?? 0) + 1);
    this.workout.saveTemplate(this.dayName(routineId), rows.map(r => r.superset_group && (count.get(r.superset_group) ?? 0) < 2 ? { ...r, superset_group: undefined } : r), routineId);
  }
  /**
   * Save a day's rows, with an Undo that takes back this change alone (by row id): a row it added comes out, a row it
   * took out or swapped goes back with its own id, an order it changed goes back. The day's name, and any row changed,
   * added or removed since, stay as they are now. When a row this change made has been changed or removed since, Undo
   * leaves the day alone (the newer change wins).
   */
  private saveRows(routineId: string, rows: TemplateExercise[]): Undo {
    const before = this.rowsOf(routineId);
    this.writeRows(routineId, rows);
    const after = this.rowsOf(routineId), key = (r: TemplateExercise) => r.id ?? `name:${r.exercise}`;
    const made = after.filter(r => !before.some(b => key(b) === key(r)));
    return () => {
      const now = this.rowsOf(routineId);
      if (!this.repo.get('routines', routineId) || this.repo.get('routines', routineId)?.deleted_at !== null) return false;
      if (made.some(m => !now.some(r => key(r) === key(m) && eq(r, m)))) return false;
      const next = mergeList(before, after, now, key);
      if (eq(next, now)) return false;
      this.writeRows(routineId, next);
    };
  }
  /** Move an exercise within a day. */
  moveExercise(routineId: string, from: number, to: number): Undo {
    const rows = this.rowsOf(routineId);
    if (!rows[from] || to < 0 || to >= rows.length || from === to) return () => {};
    const [r] = rows.splice(from, 1);
    rows.splice(to, 0, r);
    return this.saveRows(routineId, rows);
  }
  /** Swap an exercise for another in the same place. Sets and reps are learned from what is logged, so the new one
   * starts from the day's defaults and its own history. */
  swapExercise(routineId: string, index: number, exercise: string): Undo {
    const rows = this.rowsOf(routineId);
    if (!rows[index] || !exercise.trim()) return () => {};
    rows[index] = { exercise: exercise.trim(), target_sets: rows[index].target_sets, target_reps: 10, rep_min: 8, rep_max: 12, superset_group: rows[index].superset_group };
    return this.saveRows(routineId, rows);
  }
  /** Put a row back as it was, in place of the exercise at `index`: its own sets and reps, and its own id, so what is kept
   * by row (one side at a time, the workouts made from it) comes back with it. */
  restoreExercise(routineId: string, index: number, row: TemplateExercise): Undo {
    const rows = this.rowsOf(routineId);
    if (!rows[index]) return () => {};
    rows[index] = row.id && !rows.some((r, i) => i !== index && r.id === row.id) ? row : { ...row, id: undefined };
    return this.saveRows(routineId, rows);
  }
  /** Take an exercise out of a day. */
  /** Where a day is now. A swipe's delete runs after its slide-off, by which time another delete may have moved it. */
  dayIndex(routineId: string): number {
    return this.def()?.days.findIndex(d => d.routineId === routineId) ?? -1;
  }
  /** Where an exercise is now in its day, by its id (or, for one never saved, its name). */
  exerciseIndex(routineId: string, row: { id?: string; exercise: string }): number {
    const rows = this.rowsOf(routineId);
    return row.id ? rows.findIndex(r => r.id === row.id) : rows.findIndex(r => r.exercise === row.exercise);
  }
  removeExercise(routineId: string, index: number): Undo {
    const rows = this.rowsOf(routineId);
    if (!rows[index]) return () => {};
    return this.saveRows(routineId, rows.filter((_, i) => i !== index));
  }
  /** Add exercises to the end of a day (ones already in it are left as they are). */
  addExercises(routineId: string, names: string[]): Undo {
    const rows = this.rowsOf(routineId), have = new Set(rows.map(r => r.exercise));
    const add = names.filter(n => n.trim() && !have.has(n)).map(exercise => ({ exercise, target_sets: 3, target_reps: 10, rep_min: 8, rep_max: 12 }));
    if (!add.length) return () => {};
    return this.saveRows(routineId, [...rows, ...add]);
  }

  /**
   * Add a day at the end, with Undo: an empty training day (in Set weekdays it takes the first free weekday) or a rest
   * day. Undo takes it out again and deletes the empty template it made.
   */
  addDayWithUndo(rest: boolean, name: string, now = new Date()): { index: number; undo: Undo } {
    const before = this.snapshot();
    let index = -1;
    const created: string[] = [];
    this.repo.atomic(() => {
      if (rest) { index = this.addRestDay(now); return; }
      index = this.addDay(name);
      const def = this.def();
      if (!def || index < 0) return;
      created.push(def.days[index].routineId);
      if (def.mode === 'weekdays') { const free = def.week.indexOf(-1); if (free >= 0) this.setWeekday(free, index); }
    });
    return { index, undo: index < 0 ? () => {} : this.undoer(before, created) };
  }
  /** A new empty day at the end of the split. */
  addDay(name: string): number {
    const def = this.def();
    if (!def) return -1;
    const id = this.workout.saveTemplate(name, []).id;
    this.write({ ...def, days: [...def.days, { routineId: id, focus: null }] });
    return def.days.length;
  }
}

/** A preset made ready for the setup sheet. */
export function presetFor(store: SplitStore, key: string) {
  const preset = splitPreset(key);
  if (!preset) return null;
  const drafts = store.presetDrafts(preset);
  return { preset, drafts, start: store.presetStart(drafts) };
}
