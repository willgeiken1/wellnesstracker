import { loggerOrder, rangeSuggestion, repRange } from '../../core/workout/supersets';
import { otherSide, type Side } from '../../core/workout/sides';
import { WorkoutOptions, type ExerciseOptions } from './options';
import { t } from '../../i18n/en';
import { Repository } from '../repository';
import type { Row } from '../rows';
import { compareRows } from '../rows';
// Preference storage still lives under features; moving it into data is a separate layering cleanup.
import { WorkoutPreferences } from '../../features/workout/preferences';
import { attribute, cardKey, detectPR, displayWeight, fromKg, localDay, shouldShowCard, suggestion, toKg, validateDate, validateSet, weekOf, type Unit, type WorkingSet } from '../../core/workout/rules';
/** Effort is kept by set slot on this phone: the synced sets table has no column for it. */
export const workoutRpeKey = (entryId: string, index: number) => `rpe:${entryId}:${index}`;
/** What a swap while logging was asked with: the exercise and the exact logged sets the question showed. */
/** A swap's answer no longer matches the workout (finished, or the exercise or its logged sets changed since the
 * question was asked): nothing was written, and the swap has to be asked again. Told apart by name, since a subclass
 * of Error does not always keep its class once compiled. */
export const SWAP_CHANGED = 'SwapChanged';
const swapChanged = () => Object.assign(new Error('Workout changed. Reopen the swap.'), { name: SWAP_CHANGED });
export const isSwapChanged = (e: unknown) => e instanceof Error && e.name === SWAP_CHANGED;
export interface ActiveSwapChoice {
  sourceExercise: string;
  loggedSetIds: readonly string[];
  /** The slots of half sets (one side logged, no row yet) the question counted. Left out, it counted none. */
  halfSlots?: readonly number[];
  keepLogged: boolean;
}
export interface Draft {
  weight: string;
  reps: string;
  setId?: string;
  warmup?: boolean;
  tag?: 'warmup' | 'failure' | 'drop' | null;
  rightWeight?: string;
  rightReps?: string;
  /** Unilateral: only this side is logged. While the workout is going the half stays on this phone (setId is set once
   * both sides are); a finished workout keeps it as a row with only that side's columns. */
  half?: Side;
  /** When it was logged. The set's row can't say: it changes again with every edit, and one logged on the Lock Screen is
   * saved only once the app runs. A set from another phone, or from before this was kept, takes its row's time. */
  loggedAt?: number;
}
/** Whether one side of a set is logged: both are once the set is, unless only one side was. */
export const sideDone = (d: Pick<Draft, 'setId' | 'half'>, side: Side) => d.half ? d.half === side : !!d.setId;
/** A half set still kept only on this phone: one side logged while the workout is going, with no row yet. */
const halfOnly = (d: Pick<Draft, 'setId' | 'half'>) => !!d.half && !d.setId;
/** Whether a set holds logged work: its row, or one side of it. */
const holdsWork = (d: Pick<Draft, 'setId' | 'half'>) => !!d.setId || !!d.half;
/** A set counts as logged once every side is: a half set is still to finish. */
export const setComplete = (d: Pick<Draft, 'setId' | 'half'>) => !!d.setId && !d.half;
/** The rest timer's mark for a rest after one side of a set, before the set has a row of its own. */
export const halfRestId = (entryId: string, index: number) => `half:${entryId}:${index}`;
/** A workout with no new set for this long isn't going any more: it was left open, and Insight asks what to do with it. */
export const LEFT_OPEN_AFTER_MS = 4 * 60 * 60_000;
/** When the person chose Keep going on a workout that was left open. */
const keptKey = (sessionId: string) => `workoutKept:${sessionId}`;
export interface TimerState {
  sessionId: string;
  setId: string;
  entryId: string;
  endAt: number;
  duration: number;
  minimized: boolean;
  ended: boolean;
  restChanged?: boolean;
}
export interface TemplateExercise extends ExerciseOptions {
  id?: string;
  exercise: string;
  target_sets: number;
  target_reps: number;
  restSeconds?: number;
  restStyle?: 'unwind' | 'converge';
}
const order = (rows: Row[]) => rows.sort((a, b) => Number(a.data.position) - Number(b.data.position) || a.id.localeCompare(b.id));
export class WorkoutStore {
  constructor(readonly repo: Repository, readonly viewRevision = 0) {}
  unit(entryId?: string): Unit {
    const fallback = this.repo.list('profile').sort(compareRows).at(-1)?.data.weight_unit === 'kg' ? 'kg' : 'lb';
    const entry = entryId ? this.repo.get('entries', entryId) : undefined;
    if (!entry) return fallback;
    if (!this.unfinished(String(entry.data.session_id))) {
      // Historical edits retain their saved input unit, independent of today's setup.
      const saved = this.repo.localGet<Unit>(`entryUnit:${entry.id}`) ?? this.sets(entry.id)[0]?.data.entered_unit;
      return saved === 'kg' || saved === 'lb' ? saved : fallback;
    }
    return this.preferences().unit(String(entry.data.exercise), fallback);
  }
  preferences() { return new WorkoutPreferences(this.repo); }
  hapticsEnabled() { return this.repo.localGet<boolean>('haptics') !== false; }
  toggleHaptics() { this.repo.localSave('haptics', !this.hapticsEnabled()); }
  private settings() { return this.repo.list('settings').sort(compareRows).at(-1); }
  private restMap(): Record<string, unknown> {
    if (!this.repo.syncFlags?.syncedV1Columns) return {};
    try {
      const value: unknown = JSON.parse(String(this.settings()?.data.rest_per_exercise ?? '{}'));
      return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
    } catch { return {}; }
  }
  rest(name: string) {
    const key = name.trim().toLowerCase();
    const stored = this.repo.syncFlags?.syncedV1Columns ? this.restMap()[key] : this.repo.localGet<number>(`rest:${key}`);
    // v1 JSON supports legacy numeric durations and M2-06b {seconds, style} values.
    const options = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as {seconds?: unknown; style?: unknown} : undefined;
    const seconds = Number(options ? options.seconds : stored ?? this.settings()?.data.rest_seconds ?? 90);
    const style = this.repo.syncFlags?.syncedV1Columns ? options?.style : this.repo.localGet(`restStyle:${key}`);
    return { seconds: Number.isInteger(seconds) && seconds >= 15 && seconds <= 3600 ? seconds : 90,
      style: style === 'unwind' || style === 'converge' ? style : this.defaultRestStyle() };
  }
  defaultRestStyle(): 'unwind' | 'converge' {
    const style = this.repo.syncFlags?.syncedV1Columns ? this.settings()?.data.rest_style : this.repo.localGet('restStyle');
    return style === 'converge' ? 'converge' : 'unwind';
  }
  setDefaultRestStyle(style: 'unwind' | 'converge') {
    if (this.repo.syncFlags?.syncedV1Columns) {
      const row = this.settings(); this.repo.save('settings', { ...row?.data, rest_style: style }, row?.id);
    } else this.repo.localSave('restStyle', style);
  }
  setRest(name: string, rest: {seconds: number; style: 'unwind' | 'converge'}) {
    if (!Number.isInteger(rest.seconds) || rest.seconds < 15 || rest.seconds > 3600 || !['unwind','converge'].includes(rest.style)) throw Error('Invalid rest.');
    const key = name.trim().toLowerCase();
    this.repo.atomic(() => {
      if (this.repo.syncFlags?.syncedV1Columns) {
        const row = this.settings();
        this.repo.save('settings', { ...row?.data, rest_per_exercise: JSON.stringify({...this.restMap(), [key]: rest}) }, row?.id);
      }
      // Keep a phone-local fallback when a later launch turns the v1 flag off.
      this.repo.localSave(`rest:${key}`, rest.seconds);
      // OFF launches retain their phone-local preference; ON reads prefer the synced map.
      this.repo.localSave(`restStyle:${key}`, rest.style);
    });
  }
  isUnilateral(entryId: string) {
    // A row with either side's own reps was logged one side at a time (older rows always have both).
    return this.repo.localGet<boolean>(`unilateral:${entryId}`) === true || this.sets(entryId).some(s => s.data.left_reps != null || s.data.right_reps != null);
  }
  /** Owner-local identity avoids guessing after session reordering or a swap.
   * Older/pulled sessions can resolve only an unambiguous original routine row. */
  private routineExercise(entry: Row) {
    const session = this.repo.get('sessions', String(entry.data.session_id));
    const linked = this.repo.localGet<string | null>(`routineExercise:${entry.id}`);
    const candidates = this.templateExercises(String(session?.data.routine_id)).filter(e =>
      linked !== undefined ? e.id === linked : e.data.exercise === entry.data.exercise);
    return linked !== undefined ? candidates[0] : candidates.length === 1 ? candidates[0] : undefined;
  }
  setUnilateral(entryId: string, enabled: boolean) {
    this.repo.atomic(() => {
      this.repo.localSave(`unilateral:${entryId}`, enabled);
      const entry = this.repo.get('entries', entryId);
      const routine = entry && this.routineExercise(entry);
      if (routine && routine.data.exercise === entry!.data.exercise) this.repo.localSave(`routineUnilateral:${routine.id}`, enabled);
    });
  }
  /** Whether anything of an exercise is logged yet: a set, or one side of one. */
  hasLogged(entryId: string) { return this.sets(entryId).length > 0 || this.drafts(entryId).some(d => !!d.half); }
  /** The slots of an exercise's half sets that have no row yet (one side logged while the workout is going). */
  halfSlots(entryId: string) { return this.drafts(entryId).flatMap((d, i) => halfOnly(d) ? [i] : []); }
  skipped(entryId: string) { return this.repo.localGet<boolean>(`skipped:${entryId}`) === true; }
  /**
   * How many times this exercise was changed in place (a swap with nothing logged, or one whose logged sets were thrown
   * away). The Live Activity names each set by exercise and turn, so a press made for the old exercise can't log into
   * the new one that took over its id and slots.
   */
  exerciseTurn(entryId: string) { const n = this.repo.localGet<number>(`exerciseTurn:${entryId}`); return Number.isInteger(n) && n! > 0 ? n! : 0; }
  skipExercise(entryId: string, skipped = true) {
    this.beginEditing(String(this.repo.get('entries', entryId)?.data.session_id));
    if (skipped && this.sets(entryId).length > 0) throw Error('Cannot skip completed sets.');
    this.repo.atomic(() => {
      this.repo.localSave(`skipped:${entryId}`, skipped);
      if (skipped && this.timer()?.entryId === entryId) this.skipTimer();
      const entry = this.repo.get('entries',entryId);
      if (skipped && entry && this.supersetGroup(entry) && !this.timer()) {
        const order = this.loggerOrder(String(entry.data.session_id));
        const pending = order.findIndex(slot => !this.drafts(slot.entryId)[slot.index].setId);
        const prior = order.slice(0,pending < 0 ? order.length : pending).at(-1);
        const anchor = prior && this.repo.get('entries',prior.entryId);
        if (prior && anchor && this.supersetGroup(anchor) === this.supersetGroup(entry)) this.startRest(anchor,prior.index,this.drafts(anchor.id)[prior.index].setId!);
      }
      this.recompute();
    });
  }
  /** Clears every effort kept for an exercise from slot `from` on, past its drafts too, so a set added later starts blank. */
  private clearRatings(entryId: string, from: number) {
    const head = `rpe:${entryId}:`;
    for (const [key, value] of Object.entries(this.repo.localSnapshot()))
      if (key.startsWith(head) && value != null && Number(key.slice(head.length)) >= from) this.repo.localSave(key, null);
  }
  trainingHistory() { return this.history().filter(s => this.entries(s.id).some(e => this.working(e).some(s => !s.warmup && s.reps > 0))); }
  replaceExercise(entryId: string, name: string, mode: 'swap' | 'replace' = 'replace', choice?: ActiveSwapChoice) {
    const entry = this.repo.get('entries', entryId);
    if (!entry || entry.deleted_at !== null || !name.trim() || !['swap','replace'].includes(mode)) throw Error('Invalid exercise.');
    if (choice) {
      // The answer holds only for what the question showed: the same exercise, still going, with the same logged sets
      // and half sets.
      const session = this.repo.get('sessions', String(entry.data.session_id)), logged = this.sets(entryId);
      const halves = this.halfSlots(entryId), shown = choice.halfSlots ?? [];
      if (mode !== 'swap' || !session || session.deleted_at !== null || session.data.finished_at != null ||
          entry.data.exercise !== choice.sourceExercise || logged.length !== choice.loggedSetIds.length ||
          logged.some((set, i) => set.id !== choice.loggedSetIds[i]) ||
          halves.length !== shown.length || halves.some((slot, i) => slot !== shown[i])) throw swapChanged();
    }
    this.beginEditing(String(entry.data.session_id));
    return this.repo.atomic(() => {
      const routine = this.routineExercise(entry);
      if (mode === 'replace' && routine) {
        const updated = this.repo.save('routine_exercises', {...routine.data, exercise: name.trim()}, routine.id);
        this.exerciseOptions().write(updated, {rep_min:null, rep_max:null});
        this.repo.localSave(`routineUnilateral:${routine.id}`, false);
      }
      if (this.repo.get('sessions', String(entry.data.session_id))?.data.finished_at != null) {
        // History corrections reattribute completed sets in place. Swap only edits
        // this session; Replace also updates the originating routine above.
        const updated = this.repo.save('entries', {...entry.data, exercise:name.trim()}, entryId);
        this.repo.localSave(`unilateral:${entryId}`, false);
        this.repo.localSave(`repRange:${entryId}`, null);
        this.repo.localSave(`routineExercise:${entryId}`, routine?.id ?? null);
        this.repo.localSave(`skipped:${entryId}`, false);
        this.recompute();
        return updated;
      }
      // Logged work is a set's row or one side of a unilateral set; a half set has no row until the workout ends.
      const drafts = this.drafts(entryId), completed = drafts.filter(holdsWork), pending = drafts.filter(d => !holdsWork(d));
      // Effort sits by slot, so read it all before the logged sets are packed to the front.
      const ratings = drafts.map((_, i) => this.repo.localGet<number | null>(workoutRpeKey(entryId, i)) ?? null);
      const kept = ratings.filter((_, i) => holdsWork(drafts[i]));
      if (choice && completed.length !== choice.loggedSetIds.length + (choice.halfSlots?.length ?? 0)) throw swapChanged();
      const discard = choice?.keepLogged === false && completed.length > 0;
      if (!completed.length || discard) {
        // Nothing logged (or the logged sets thrown away on request): the exercise itself changes, its slots start
        // empty, and no effort typed for the old exercise carries over to the new one.
        if (discard) for (const d of completed) if (d.setId) this.repo.remove('sets', d.setId);
        this.clearRatings(entryId, 0);
        if (this.timer()?.entryId === entryId) this.skipTimer();
        const updated = this.repo.save('entries', {...entry.data, exercise: name.trim()}, entryId);
        this.repo.localSave(`unilateral:${entryId}`, false);
        this.repo.localSave(`repRange:${entryId}`, null);
        this.repo.localSave(`draft:${entryId}`, Array.from({ length: Math.max(1, drafts.length) }, () => ({weight:'',reps:''})));
        this.repo.localSave(`skipped:${entryId}`, false);
        this.repo.localSave(`exerciseTurn:${entryId}`, this.exerciseTurn(entryId) + 1);
        return updated;
      }
      const replacement = this.addExercise(String(entry.data.session_id), name, Math.max(1,pending.length));
      this.repo.localSave(`routineExercise:${replacement.id}`, routine?.id ?? null);
      this.repo.localSave(`routineExercise:${entryId}`, null);
      this.repo.localSave(`repRange:${replacement.id}`, null);
      this.repo.localSave(`draft:${replacement.id}`, pending.length ? pending.map(() => ({weight:'',reps:''})) : [{weight:'',reps:''}]);
      // Compact completed rows without changing their IDs or exercise attribution. A half set moves with them and
      // stays on this phone until the workout ends, which writes it as a row with that side only.
      completed.forEach((draft, position) => {
        if (!draft.setId) return;
        const set = this.repo.get('sets', draft.setId)!;
        this.repo.save('sets', {...set.data, position}, set.id);
      });
      // Each logged set keeps its own effort in its new slot; the slots after them are cleared.
      ratings.forEach((r, i) => { const next = kept[i] ?? null; if (next !== r) this.repo.localSave(workoutRpeKey(entryId, i), next); });
      this.clearRatings(entryId, drafts.length);
      this.repo.localSave(`draft:${entryId}`, completed);
      const entries = this.entries(String(entry.data.session_id)).filter(e => e.id !== replacement.id);
      entries.splice(entries.findIndex(e => e.id === entryId) + 1, 0, replacement);
      entries.forEach((e, position) => this.repo.save('entries', {...e.data, position}, e.id));
      const group = this.supersetGroup(entry);
      if (group) {
        // Transfer the rotation slot; completed history keeps its exercise but leaves the group.
        this.exerciseOptions().write(this.repo.get('entries',replacement.id)!, {superset_group:group});
        this.exerciseOptions().write(this.repo.get('entries',entryId)!, {superset_group:null});
      }
      if (this.timer()?.entryId === entryId) this.skipTimer();
      return replacement;
    });
  }
  private exerciseOptions() { return new WorkoutOptions(this.repo); }
  supersetGroup(entry: Row) { return this.exerciseOptions().read(entry).superset_group; }
  repRange(entry: Row) { return this.exerciseOptions().range(entry); }
  linkSuperset(ids: string[]) {
    const entries = ids.map(id => this.repo.get('entries',id));
    if (ids.length < 2 || ids.length > 3 || new Set(ids).size !== ids.length || entries.some(e => !e || e.deleted_at !== null) || new Set(entries.map(e => e?.data.session_id)).size !== 1) throw Error('Invalid superset.');
    this.repo.atomic(() => {
      entries.forEach(e => this.unlinkSuperset(e!.id));
      entries.forEach(e => this.exerciseOptions().write(this.repo.get('entries',e!.id)!, {superset_group:ids[0]}));
      if (this.timer()?.sessionId === entries[0]!.data.session_id) this.skipTimer();
    });
  }
  unlinkSuperset(id: string) {
    const entry = this.repo.get('entries',id), group = entry && this.supersetGroup(entry);
    if (!entry || !group) return;
    this.repo.atomic(() => {
      this.entries(String(entry.data.session_id)).filter(e => this.supersetGroup(e) === group).forEach(e => this.exerciseOptions().write(e,{superset_group:null}));
      if (this.timer()?.sessionId === entry.data.session_id) this.skipTimer();
    });
  }
  loggerOrder(sessionId: string) {
    return loggerOrder(this.entries(sessionId).filter(e => !this.skipped(e.id)).map(e => ({id:e.id,group:this.supersetGroup(e),count:this.drafts(e.id).length})));
  }
  nextSet(sessionId: string) { return this.loggerOrder(sessionId).find(s => { const d = this.drafts(s.entryId)[s.index]; return !d || !setComplete(d); }); }
  templates() {
    return order(this.repo.list('routines'));
  }
  templateExercises(id: string): Row[] {
    return order(this.repo.list('routine_exercises').filter(e => e.data.routine_id === id)).map(e => ({...e,data:{...e.data,...this.exerciseOptions().read(e)}}));
  }
  saveTemplate(name: string, exercises: TemplateExercise[], id?: string) {
    if (!name.trim() || exercises.some(e => !e.exercise.trim() || !Number.isInteger(e.target_sets) || e.target_sets < 1 || e.target_sets > 100 || !Number.isInteger(e.target_reps) || e.target_reps < 0 || e.target_reps > 100)) throw Error('Invalid template.');
    if (exercises.some(e => (e.rep_min != null || e.rep_max != null) && !repRange(e.rep_min,e.rep_max))) throw Error('Invalid rep range.');
    const groups = exercises.map(e => e.superset_group).filter((g): g is string => !!g);
    if ([...new Set(groups)].some(g => groups.filter(v => v === g).length < 2 || groups.filter(v => v === g).length > 3)) throw Error('Invalid superset.');
    return this.repo.atomic(() => {
      const current = id ? this.repo.get('routines', id) : undefined;
      const routine = this.repo.save('routines', {
        name: name.trim(),
        position: current?.data.position ?? this.templates().length
      }, id);
      const prior = this.templateExercises(routine.id);
      for (const e of prior) if (!exercises.some(x => x.id === e.id)) this.repo.remove('routine_exercises', e.id);
      exercises.forEach((e, position) => {
        const previous = prior.find(row => row.id === e.id);
        if (previous && previous.data.exercise !== e.exercise.trim()) this.repo.localSave(`routineUnilateral:${previous.id}`, false);
        const currentRest = this.rest(e.exercise);
        const rest = {seconds: e.restSeconds ?? currentRest.seconds, style: e.restStyle ?? currentRest.style};
        if (rest.seconds !== currentRest.seconds || rest.style !== currentRest.style) this.setRest(e.exercise, rest);
        const row = this.repo.save('routine_exercises', {
        routine_id: routine.id,
        exercise: e.exercise.trim(),
        target_sets: e.target_sets,
        target_reps: e.target_reps,
        position
      }, e.id);
        this.exerciseOptions().write(row,{rep_min:e.rep_min ?? null,rep_max:e.rep_max ?? null,superset_group:e.superset_group ?? null}); });
      return routine;
    });
  }
  deleteTemplate(id: string) {
    const rows = [this.repo.get('routines', id), ...this.templateExercises(id)].filter((r): r is Row => !!r);
    this.repo.atomic(() => rows.forEach(r => this.repo.remove(r.table, r.id)));
    return () => this.repo.atomic(() => rows.forEach(r => this.repo.save(r.table, r.data, r.id)));
  }
  moveTemplate(id: string, direction: number) {
    this.reorder('routines', this.templates(), id, direction);
  }
  private reorder(table: 'routines' | 'entries', rows: Row[], id: string, direction: number) {
    const index = rows.findIndex(r => r.id === id),
      next = index + direction;
    if (index < 0 || next < 0 || next >= rows.length) return;
    [rows[index], rows[next]] = [rows[next], rows[index]];
    this.repo.atomic(() => rows.forEach((r, position) => this.repo.save(table, {
      ...r.data,
      position
    }, r.id)));
  }
  /** Local baseline only: no new columns or sync behavior. Ignore draft/UI-only changes. */
  private content(id: string) {
    const s = this.repo.get('sessions', id);
    return JSON.stringify({session:s?.data, entries:this.entries(id).map(e => ({
      data:e.data, skipped:this.skipped(e.id), sets:this.sets(e.id).map(s => ({...s.data, tag:this.setTag(e.id, s)}))
    }))});
  }
  beginEditing(id: string) {
    const session = this.repo.get('sessions', id);
    if (session && session.data.finished_at !== null && this.repo.localGet(`pastWorkout:${id}`) !== true && this.repo.localGet(`originalWorkout:${id}`) === undefined)
      this.repo.localSave(`originalWorkout:${id}`, this.content(id));
  }
  edited(id: string) {
    const original = this.repo.localGet<string>(`originalWorkout:${id}`);
    return original !== undefined && original !== this.content(id);
  }
  pastMode(id: string) {
    return this.repo.localGet<boolean>(`pastWorkout:${id}`) === true || this.repo.get('sessions', id)?.data.finished_at != null;
  }
  startPast(day: string) {
    const stamp = new Date(`${day}T12:00:00`).getTime();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(stamp) || localDay(new Date(stamp)) !== day || day >= localDay(new Date())) throw Error('Invalid past day.');
    const existing = this.repo.list('sessions').find(s => s.data.day === day && this.repo.localGet(`pastWorkout:${s.id}`) === true);
    return existing ?? this.start(undefined, stamp, true);
  }
  /** Whether a workout is still to be finished: going now, or left open. */
  private unfinished(id: string) {
    const s = this.repo.get('sessions', id);
    return !!s && s.deleted_at === null && s.data.finished_at === null && !this.pastMode(id);
  }
  /** Every workout still to be finished (going now or left open), newest first. */
  unfinishedSessions() {
    return this.repo.list('sessions').filter(s => s.data.finished_at === null && !this.pastMode(s.id)).sort((a, b) => Number(b.data.started_at) - Number(a.data.started_at));
  }
  /** The workout going now. One with no new set for {@link LEFT_OPEN_AFTER_MS} isn't: see {@link leftOpen}. */
  active(now = Date.now()) {
    return this.unfinishedSessions().find(s => !this.isLeftOpen(s, now));
  }
  /** The newest workout that was never finished and has had no new set for {@link LEFT_OPEN_AFTER_MS}. Nothing ends it but
   * the person: it is kept, with every set, until they finish it, carry on or discard it. */
  leftOpen(now = Date.now()) {
    return this.unfinishedSessions().find(s => this.isLeftOpen(s, now));
  }
  /** Whether this workout was left open. */
  wasLeftOpen(id: string, now = Date.now()) {
    const s = this.repo.get('sessions', id);
    return !!s && this.unfinished(id) && this.isLeftOpen(s, now);
  }
  private isLeftOpen(s: Row, now: number) {
    // Look around first's sample workout is always going.
    if (this.repo.owner === 'demo') return false;
    const started = this.startedAt(s);
    if (now - started < LEFT_OPEN_AFTER_MS) return false;
    return now - Math.max(started, this.lastSetAt(s.id, now) ?? 0, this.repo.localGet<number>(keptKey(s.id)) ?? 0) >= LEFT_OPEN_AFTER_MS;
  }
  private startedAt(s: Row) { return Number(s.data.started_at) || s.updated_at; }
  /** When the workout's last set was logged, on this phone or another; undefined with none logged. */
  lastSetAt(id: string, now = Date.now()): number | undefined {
    const s = this.repo.get('sessions', id);
    const planned = this.entries(id).flatMap(e => this.drafts(e.id)), logged = planned.filter(holdsWork);
    if (!s || !logged.length) return undefined;
    const started = this.startedAt(s), elsewhere = (table: 'sessions' | 'sets', rowId?: string) => !!rowId && this.repo.get(table, rowId)?.device_id !== this.repo.device;
    // Keep going moves the start on so that the time trained ends at that moment: the last set then counts from there, until
    // a newer one. Another phone's Keep going is when it saved the workout's row, which nothing else saves before the end.
    const known = [started, this.repo.localGet<number>(keptKey(id)) ?? 0, elsewhere('sessions', id) ? s.updated_at : 0];
    const others: { at: number; empty: number }[] = [];
    // A half set from before its time was kept has none.
    let empty = 0;
    for (const d of planned) {
      if (!holdsWork(d)) empty++;
      else if (elsewhere('sets', d.setId)) others.push({ at: d.loggedAt ?? started, empty });
      else known.push(d.loggedAt ?? started);
    }
    // Another phone's set only has its row's time, which an edit there moves. A set logged after this long would have moved
    // the workout's start on, so a time this far after every other one is an edit, and doesn't count. Unless what came
    // between was itself unlogged or edited soon after it: each of those can stand for one more stretch of the workout. A
    // removed row doesn't say which workout it was in, so no more of them count than this one has sets left empty before it.
    others.sort((x, y) => x.at - y.at);
    for (const { at, empty: before } of others) {
      const gap = at - Math.max(...known);
      if (gap >= LEFT_OPEN_AFTER_MS) {
        const soon = (time: number) => time > at && time - at < LEFT_OPEN_AFTER_MS;
        const removed = before && this.repo.list('sets', true).filter(r => r.deleted_at !== null && soon(r.updated_at)).length;
        const moved = others.filter(o => soon(o.at)).length + Math.min(before, removed);
        if (gap >= LEFT_OPEN_AFTER_MS * (1 + moved)) continue;
      }
      known.push(at);
    }
    return Math.min(now, Math.max(...known));
  }
  /** When a workout being finished now ended: now, or at its last set when it was left open. */
  endTime(id: string, now = Date.now()) {
    return this.wasLeftOpen(id, now) ? this.lastSetAt(id, now) ?? now : now;
  }
  /** Finish a workout that was left open, at its last set: it keeps its day and every set, and the time since isn't counted. */
  finishAtLastSet(id: string, now = Date.now()) {
    const s = this.repo.get('sessions', id), end = this.lastSetAt(id, now);
    if (!s || !this.unfinished(id) || end === undefined) throw Error('Missing set.');
    this.finish(id, { startedAt: this.startedAt(s), finishedAt: end, notes: String(s.data.notes ?? '') }, now);
  }
  /** Carry on with a workout that was left open: its clock goes on from where its last set left it, so the time away isn't counted. */
  keepGoing(id: string, now = Date.now()) {
    const s = this.repo.get('sessions', id);
    if (!s || !this.unfinished(id)) throw Error('Missing workout.');
    const started = this.startedAt(s), from = now - ((this.lastSetAt(id, now) ?? started) - started);
    this.repo.atomic(() => {
      this.repo.save('sessions', { ...s.data, started_at: from, day: localDay(new Date(from)) }, id);
      this.repo.localSave(keptKey(id), now);
    });
  }
  /** A set is about to be logged: one in a workout that was left open carries the workout on. */
  private logging(sessionId: string, now: number) {
    if (this.wasLeftOpen(sessionId, now)) this.keepGoing(sessionId, now);
  }
  history() {
    return this.repo.list('sessions').filter(s => s.data.finished_at !== null).sort((a, b) => Number(b.data.started_at) - Number(a.data.started_at));
  }
  start(routineId?: string, now = Date.now(), past = false) {
    const active = this.active(now);
    if (active && !past) return active;
    if (!validateDate(now)) throw Error('Invalid date.');
    const routine = routineId ? this.repo.get('routines', routineId) : undefined;
    if (routineId && (!routine || routine.deleted_at !== null)) throw Error('Template unavailable.');
    return this.repo.atomic(() => {
      const s = this.repo.save('sessions', {
        origin: routine ? 'template' : 'empty',
        routine_id: routine?.id ?? null,
        name: routine?.data.name ?? null,
        day: localDay(new Date(now)),
        started_at: now,
        // Past-day logging is historical from the first synced write. Even an
        // abandoned draft must never become a running session on another device.
        finished_at: past ? now : null,
        duration_ms: past ? 0 : null,
        notes: null
      });
      if (past) this.repo.localSave(`pastWorkout:${s.id}`, true);
      this.repo.localSave(`sessionMeta:${s.id}`, {
        timezoneOffset: new Date(now).getTimezoneOffset()
      });
      for (const e of routine ? this.templateExercises(routine.id) : []) {
        const entry = this.addExercise(s.id, String(e.data.exercise), Number(e.data.target_sets) || 3);
        this.repo.localSave(`routineExercise:${entry.id}`, e.id);
        this.repo.localSave(`unilateral:${entry.id}`, this.repo.localGet<boolean>(`routineUnilateral:${e.id}`) === true);
        this.repo.localSave(`target:${entry.id}`, Number(e.data.target_reps));
        this.exerciseOptions().write(entry,{superset_group:e.data.superset_group as string | null});
        this.repo.localSave(`repRange:${entry.id}`,repRange(e.data.rep_min,e.data.rep_max));
      }
      return s;
    });
  }
  entries(sessionId: string) {
    return order(this.repo.list('entries').filter(e => e.data.session_id === sessionId));
  }
  sets(entryId: string) {
    return order(this.repo.list('sets').filter(s => s.data.entry_id === entryId));
  }
  addExercise(sessionId: string, name: string, count = 3) {
    this.beginEditing(sessionId);
    if (!name.trim()) throw Error('Invalid exercise.');
    return this.repo.atomic(() => {
      const e = this.repo.save('entries', {
        session_id: sessionId,
        exercise: name.trim(),
        position: this.entries(sessionId).length,
        notes: null
      });
      this.repo.localSave(`draft:${e.id}`, Array.from({
        length: Math.min(100, Math.max(1, count))
      }, () => ({
        weight: '',
        reps: ''
      })));
      return e;
    });
  }
  /** Move an exercise to place `to` in its workout (a drag in the logger's list). Same stored `position`s as moveEntry. */
  moveEntryTo(id: string, to: number) {
    const entry = this.repo.get('entries', id);
    if (!entry) return;
    const sessionId = String(entry.data.session_id), rows = this.entries(sessionId), from = rows.findIndex(r => r.id === id);
    if (from < 0 || to < 0 || to >= rows.length || from === to) return;
    this.beginEditing(sessionId);
    const [row] = rows.splice(from, 1);
    rows.splice(to, 0, row);
    this.repo.atomic(() => rows.forEach((r, position) => this.repo.save('entries', { ...r.data, position }, r.id)));
  }
  moveEntry(id: string, direction: number) {
    const entry = this.repo.get('entries', id);
    if (entry) this.beginEditing(String(entry.data.session_id));
    if (entry) this.reorder('entries', this.entries(String(entry.data.session_id)), id, direction);
  }
  removeExercise(id: string) {
    this.beginEditing(String(this.repo.get('entries', id)?.data.session_id));
    this.repo.atomic(() => {
      const entry = this.repo.get('entries',id), group = entry && this.supersetGroup(entry);
      if (entry && group && this.entries(String(entry.data.session_id)).filter(e => this.supersetGroup(e) === group).length === 2) this.unlinkSuperset(id);
      for (const s of this.sets(id)) this.repo.remove('sets', s.id);
      this.repo.remove('entries', id);
      this.repo.localSave(`draft:${id}`, []);
      const t = this.timer();
      if (t?.entryId === id) this.repo.localSave('timer', null);
      this.recompute();
    });
  }
  drafts(entryId: string): Draft[] {
    const saved = this.repo.localGet<Draft[]>(`draft:${entryId}`),
      sets = this.sets(entryId);
    // Match synced done rows by identity/position; local typed blanks never become done rows.
    const result = saved ? saved.map(d => ({
      ...d
    })) : Array.from({
      length: Math.max(3, ...sets.map(s => Number(s.data.position) + 1))
    }, () => ({
      weight: '',
      reps: ''
    }) as Draft);
    sets.forEach(s => {
      const i = Number(s.data.position);
      if (i < 0 || i >= 100) return;
      while (result.length <= i) result.push({
        weight: '',
        reps: ''
      });
      const unit = this.unit(entryId), left = s.data.left_reps != null, right = s.data.right_reps != null;
      // A unilateral row with only one side's columns is a half set: the other side's fields keep what was typed.
      const half: Side | undefined = left && !right ? 'left' : right && !left ? 'right' : undefined;
      result[i] = {
        ...result[i],
        setId: s.id,
        half,
        loggedAt: result[i].setId === s.id ? result[i].loggedAt ?? s.updated_at : s.updated_at,
        ...(half !== 'right' ? {
          weight: String(displayWeight(Number(s.data.left_weight_kg ?? s.data.weight_kg), unit)),
          reps: String(s.data.left_reps ?? s.data.reps),
        } : {}),
        ...(right ? {rightWeight: String(displayWeight(Number(s.data.right_weight_kg), unit)), rightReps: String(s.data.right_reps)} : {}),
        ...(this.repo.syncFlags?.syncedV1Columns ? {tag: this.tag(s.data.tag), warmup: s.data.tag === 'warmup'} : {})
      };
    });
    return result.map(d => d.setId && !sets.some(s => s.id === d.setId) ? {
      ...d,
      setId: undefined,
      half: undefined,
      loggedAt: undefined
    } : d);
  }
  editDraft(entryId: string, index: number, patch: Partial<Pick<Draft, 'weight' | 'reps' | 'warmup' | 'tag' | 'rightWeight' | 'rightReps'>>) {
    this.beginEditing(String(this.repo.get('entries', entryId)?.data.session_id));
    const drafts = this.drafts(entryId),
      d = drafts[index];
    if (!d) return;
    drafts[index] = {
      ...d,
      ...patch,
      ...(patch.tag !== undefined ? {warmup: patch.tag === 'warmup'} : {})
    };
    this.repo.atomic(() => {
      if (d.setId) {
        const previous = this.repo.get('sets', d.setId)!;
        const values = this.setData(entryId, index, drafts[index]);
        // Preserve canonical kg when editing only reps/tags, avoiding display rounding.
        if (patch.weight === undefined && !this.isUnilateral(entryId)) {
          values.weight_kg = previous.data.weight_kg;
          values.entered_value = previous.data.entered_value;
          values.entered_unit = previous.data.entered_unit;
        }
        if (this.isUnilateral(entryId)) {
          for (const [side, field] of [['left','weight'],['right','rightWeight']] as const) {
            if (patch[field] === undefined && previous.data[`${side}_weight_kg`] != null) {
              for (const suffix of ['weight_kg','entered_value','entered_unit']) values[`${side}_${suffix}`] = previous.data[`${side}_${suffix}`];
            }
          }
          const side = d.half ?? (Number(values.left_weight_kg) * (1 + Number(values.left_reps) / 30) <= Number(values.right_weight_kg) * (1 + Number(values.right_reps) / 30) ? 'left' : 'right');
          values.weight_kg = values[`${side}_weight_kg`]; values.reps = values[`${side}_reps`];
          values.entered_value = values[`${side}_entered_value`]; values.entered_unit = values[`${side}_entered_unit`];
        }
        this.repo.save('sets', {...previous.data, ...values}, d.setId);
      } else if (halfOnly(drafts[index])) {
        // A logged side keeps numbers that read, as a logged set's row does: it is written from them when the workout ends.
        this.setData(entryId, index, drafts[index]);
      }
      this.repo.localSave(`draft:${entryId}`, drafts);
    });
    const session = this.repo.get('entries', entryId)?.data.session_id;
    if (session && this.repo.get('sessions', String(session))?.data.finished_at !== null) this.recompute();
  }
  /** Put warm-up sets in front of an exercise's sets, while none of them is logged yet. */
  prependWarmups(entryId: string, count: number) {
    const drafts = this.drafts(entryId);
    if (count < 1 || drafts.some(d => d.setId) || drafts.some(d => d.tag === 'warmup' || d.warmup) || drafts.length + count > 100) return;
    const warm = Array.from({length: count}, () => ({weight: '', reps: '', tag: 'warmup', warmup: true}) as Draft);
    this.repo.localSave(`draft:${entryId}`, [...warm, ...drafts]);
  }
  addSet(entryId: string) {
    const drafts = this.drafts(entryId);
    if (drafts.length >= 100) return;
    this.repo.localSave(`draft:${entryId}`, [...drafts, {
      weight: '',
      reps: ''
    }]);
  }
  removeSet(entryId: string, index: number) {
    this.beginEditing(String(this.repo.get('entries', entryId)?.data.session_id));
    this.repo.atomic(() => {
      const drafts = this.drafts(entryId),
        [removed] = drafts.splice(index, 1);
      if (removed?.setId) this.repo.remove('sets', removed.setId);
      drafts.forEach((d, i) => {
        if (d.setId) {
          const s = this.repo.get('sets', d.setId);
          if (s) this.repo.save('sets', {
            ...s.data,
            position: i
          }, s.id);
        }
      });
      this.repo.localSave(`draft:${entryId}`, drafts);
    });
    this.recompute();
  }
  /** A logged set's tag: on the row when synced columns are on, otherwise in the exercise's local drafts (or their older warm-up flag). */
  setTag(entryId: string, set: Row): Draft['tag'] {
    if (this.repo.syncFlags?.syncedV1Columns) return this.tag(set.data.tag);
    const d = this.drafts(entryId)[Number(set.data.position)];
    return d?.tag ?? (d?.warmup ? 'warmup' : null);
  }
  private tag(value: unknown): Draft['tag'] { return value === 'warmup' || value === 'failure' || value === 'drop' ? value : null; }
  private setData(entryId: string, index: number, d: Draft): Row['data'] {
    const unit = this.unit(entryId), unilateral = this.isUnilateral(entryId);
    // A half set (unilateral, one side logged) writes that side's columns and leaves the other side's empty.
    const has = (side: Side) => !unilateral || !d.half || d.half === side;
    if (has('left') && !validateSet(d.weight, d.reps, unit).valid) throw Error('Invalid set.');
    if (unilateral && has('right') && !validateSet(d.rightWeight ?? '', d.rightReps ?? '', unit).valid) throw Error('Invalid set.');
    const left = {weight: toKg(Number(d.weight), unit), reps: Number(d.reps), entered: Number(d.weight)};
    const right = {weight: toKg(Number(d.rightWeight), unit), reps: Number(d.rightReps), entered: Number(d.rightWeight)};
    const weak = !unilateral ? left : d.half ? (d.half === 'left' ? left : right)
      : right.weight * (1 + right.reps / 30) < left.weight * (1 + left.reps / 30) ? right : left;
    const side = (name: Side, v: typeof left) => has(name)
      ? {[`${name}_weight_kg`]: v.weight, [`${name}_reps`]: v.reps, [`${name}_entered_value`]: v.entered, [`${name}_entered_unit`]: unit}
      : {[`${name}_weight_kg`]: null, [`${name}_reps`]: null, [`${name}_entered_value`]: null, [`${name}_entered_unit`]: null};
    return { entry_id: entryId, position: index, weight_kg: weak.weight, reps: weak.reps,
      entered_value: unilateral ? fromKg(weak.weight, unit) : Number(d.weight), entered_unit: unit,
      ...(unilateral ? {...side('left', left), ...side('right', right)} : {}),
      ...(this.repo.syncFlags?.syncedV1Columns ? {tag: d.tag ?? (d.warmup ? 'warmup' : null)} : {}) };
  }
  private writeSet(entryId: string, index: number, d: Draft, id?: string) {
    return this.repo.save('sets', this.setData(entryId, index, d), id);
  }
  /** Settings › Workout › Start automatically (features/settings/prefs.ts, `work.auto`). On unless turned off. */
  private autoRest() {
    try { const prefs = this.repo.localGet<{ work?: { auto?: unknown } }>('settings-prefs'); return prefs?.work?.auto !== false; } catch { return true; }
  }
  /** Starts the rest timer after a finished set or round, unless the person turned automatic rest off. The timer's own
   * controls still work either way. */
  private startRest(entry: Row, index: number, setId: string, now = Date.now(), half = false) {
    if (this.pastMode(String(entry.data.session_id)) || !this.autoRest()) return;
    const group = this.supersetGroup(entry);
    // One side of a set rests like a set on its own; in a superset the rest waits for the round.
    if (half && group) { this.repo.localSave('timer', null); return; }
    const members = this.entries(String(entry.data.session_id)).filter(e => !this.skipped(e.id) && (group ? this.supersetGroup(e) === group : e.id === entry.id));
    const roundDone = half || members.every(e => index >= this.drafts(e.id).length || setComplete(this.drafts(e.id)[index]));
    if (!roundDone) {
      this.repo.localSave('timer', null);
      return;
    }
    const seconds = Math.max(...members.map(e => this.rest(String(e.data.exercise)).seconds));
    this.repo.localSave('timer', {
      sessionId: String(entry.data.session_id), setId, entryId: entry.id,
      endAt: now + seconds * 1000, duration: seconds, minimized: false, ended: false
    } satisfies TimerState);
  }
  toggleDone(entryId: string, index: number, now = Date.now()) {
    this.beginEditing(String(this.repo.get('entries', entryId)?.data.session_id));
    return this.repo.atomic(() => {
      const drafts = this.drafts(entryId),
        d = drafts[index];
      if (!d || this.skipped(entryId)) throw Error('Missing set.');
      if (this.timer()?.setId === halfRestId(entryId, index)) this.skipTimer();
      if (d.setId && !d.half) {
        if (this.timer()?.setId === d.setId) this.skipTimer();
        this.repo.remove('sets', d.setId);
        d.setId = undefined; d.loggedAt = undefined;
      } else {
        // The whole set: a half set gets its other side too.
        d.half = undefined;
        if (!validateSet(d.weight, d.reps, this.unit(entryId)).valid) throw Error('Invalid set.');
        this.logging(String(this.repo.get('entries', entryId)?.data.session_id), now);
        d.setId = this.writeSet(entryId, index, d, d.setId).id; d.loggedAt = now;
        const entry = this.repo.get('entries', entryId)!;
        if (!this.pastMode(String(entry.data.session_id))) {
          this.persistTimerRest();
          this.startRest(entry,index,d.setId,now);
        }
      }
      this.repo.localSave(`draft:${entryId}`, drafts);
      const sessionId = this.repo.get('entries', entryId)?.data.session_id;
      if (sessionId && this.repo.get('sessions', String(sessionId))?.data.finished_at !== null) {
        if (this.timer()?.sessionId === sessionId) this.skipTimer();
        this.recompute();
      }
      return !!d.setId;
    });
  }
  /**
   * Log or unlog one side of a unilateral set, as a set on its own: its weight and reps, and the same rest after it.
   * The set's row is written once both sides are logged; until then the half is kept on this phone, and a finished
   * workout keeps it as a row with only that side. Returns whether the side is logged now.
   */
  toggleSide(entryId: string, index: number, side: Side, now = Date.now()) {
    this.beginEditing(String(this.repo.get('entries', entryId)?.data.session_id));
    return this.repo.atomic(() => {
      const drafts = this.drafts(entryId), d = drafts[index], entry = this.repo.get('entries', entryId);
      if (!d || !entry || this.skipped(entryId) || !this.isUnilateral(entryId)) throw Error('Missing set.');
      const sessionId = String(entry.data.session_id), finished = this.repo.get('sessions', sessionId)?.data.finished_at != null;
      const halfId = halfRestId(entryId, index), other = otherSide(side);
      let logged: boolean;
      if (sideDone(d, side)) {
        // Unlog this side; the other side stays logged on its own.
        if (this.timer()?.setId === halfId || (d.setId && this.timer()?.setId === d.setId)) this.skipTimer();
        if (sideDone(d, other)) {
          d.half = other;
          if (finished) this.writeSet(entryId, index, d, d.setId);
          else if (d.setId) { this.repo.remove('sets', d.setId); d.setId = undefined; }
        } else {
          if (d.setId) this.repo.remove('sets', d.setId);
          d.setId = undefined; d.half = undefined; d.loggedAt = undefined;
        }
        logged = false;
      } else {
        const [w, r] = side === 'left' ? [d.weight, d.reps] : [d.rightWeight ?? '', d.rightReps ?? ''];
        if (!validateSet(w, r, this.unit(entryId)).valid) throw Error('Invalid set.');
        this.logging(sessionId, now);
        if (this.timer()?.setId === halfId) this.persistTimerRest();
        if (sideDone(d, other)) {
          d.half = undefined;
          d.setId = this.writeSet(entryId, index, d, d.setId).id;
          if (!finished) { this.persistTimerRest(); this.startRest(entry, index, d.setId, now); }
        } else {
          d.half = side;
          if (finished) d.setId = this.writeSet(entryId, index, d, d.setId).id;
          else { this.persistTimerRest(); this.startRest(entry, index, halfId, now, true); }
        }
        d.loggedAt = now;
        logged = true;
      }
      this.repo.localSave(`draft:${entryId}`, drafts);
      if (finished) { if (this.timer()?.sessionId === sessionId) this.skipTimer(); this.recompute(); }
      return logged;
    });
  }
  previous(entry: Row) {
    const session = this.repo.get('sessions', String(entry.data.session_id));
    const prior = this.history().filter(s => s.id !== session?.id && Number(s.data.started_at) < Number(session?.data.started_at));
    for (const s of prior) {
      const matches = this.entries(s.id).filter(e => e.data.exercise === entry.data.exercise && !this.skipped(e.id));
      const sets = matches.flatMap(e => this.sets(e.id));
      if (sets.length) return order(sets);
    }
    return [];
  }
  working(entry: Row): WorkingSet[] {
    if (this.skipped(entry.id)) return [];
    return this.sets(entry.id).map(s => ({
      weight: Number(s.data.weight_kg),
      reps: Number(s.data.reps),
      done: true,
      warmup: this.repo.syncFlags?.syncedV1Columns ? s.data.tag === 'warmup' : this.drafts(entry.id)[Number(s.data.position)]?.warmup
    }));
  }
  suggestion(entry: Row) {
    const unit = this.unit(entry.id),
      equipment = this.preferences().exercise(String(entry.data.exercise)).equipment;
    const previous = this.previous(entry).map(s => ({
      weight: displayWeight(Number(s.data.weight_kg), unit),
      reps: Number(s.data.reps),
      done: true,
      warmup: this.repo.syncFlags?.syncedV1Columns ? s.data.tag === 'warmup' : this.repo.localGet<Draft[]>(`draft:${String(s.data.entry_id)}`)?.[Number(s.data.position)]?.warmup
    }));
    const increment = this.preferences().increment(String(entry.data.exercise), unit);
    const range = this.repRange(entry);
    if (range) return rangeSuggestion(previous,equipment,unit,range,increment);
    return suggestion(previous, equipment, unit, this.repo.localGet<number>(`target:${entry.id}`), increment);
  }
  showCard(entry: Row) {
    return shouldShowCard(String(entry.data.exercise), this.suggestion(entry), this.unit(entry.id), this.repo.localGet<string[]>('suggestions') ?? []);
  }
  markCard(entry: Row) {
    const s = this.suggestion(entry);
    if (s.weight !== null) this.repo.localSave('suggestions', [...new Set([...(this.repo.localGet<string[]>('suggestions') ?? []), cardKey(String(entry.data.exercise), s.weight, this.unit(entry.id))])]);
  }
  timer() {
    return this.repo.localGet<TimerState | null>('timer');
  }
  updateTimer(patch: Partial<TimerState>) {
    if (patch.ended) this.persistTimerRest();
    const t = this.timer();
    if (t) this.repo.localSave('timer', {
      ...t,
      ...patch
    });
  }
  adjustTimer(delta: number) {
    const t = this.timer();
    if (!t) return;
    const now = Date.now(),
      duration = Math.max(15, t.duration + delta);
    this.updateTimer({
      endAt: Math.max(now, Math.max(now, t.endAt) + delta * 1000),
      duration,
      ended: false,
      restChanged: true
    });
  }
  private persistTimerRest() {
    const timer = this.timer();
    if (!timer?.restChanged) return;
    this.repo.atomic(() => {
      const entry = this.repo.get('entries', timer.entryId);
      if (entry) {
        const name = String(entry.data.exercise);
        this.setRest(name, {...this.rest(name), seconds: Math.min(3600, timer.duration)});
      }
      this.repo.localSave('timer', {...timer, restChanged: false});
    });
  }
  skipTimer() {
    this.persistTimerRest();
    this.repo.localSave('timer', null);
  }
  finish(id: string, input: {
    startedAt: number;
    finishedAt: number;
    notes: string;
    name?: string;
    saveTemplate?: boolean;
  }, now = Date.now()) {
    const s = this.repo.get('sessions', id);
    if (!s || s.deleted_at !== null || !validateDate(input.startedAt, now) || !validateDate(input.finishedAt, now) || input.finishedAt < input.startedAt) throw Error('Invalid date.');
    const wasFinished = s.data.finished_at !== null && this.repo.localGet(`pastWorkout:${id}`) !== true;
    this.beginEditing(id);
    this.repo.atomic(() => {
      // Freeze the unit used by local drafts before this session becomes history.
      if (s.data.finished_at === null) for (const entry of this.entries(id)) this.repo.localSave(`entryUnit:${entry.id}`, this.unit(entry.id));
      // One side logged of a unilateral set is kept as a row with only that side, so finishing never drops a logged side.
      // A side whose numbers no longer read stops the finish with an error, as any invalid set does, so nothing is lost quietly.
      for (const entry of this.entries(id)) {
        if (this.skipped(entry.id)) continue;
        const drafts = this.drafts(entry.id);
        let changed = false;
        drafts.forEach((d, i) => {
          if (!halfOnly(d)) return;
          d.setId = this.writeSet(entry.id, i, d).id; changed = true;
        });
        if (changed) this.repo.localSave(`draft:${entry.id}`, drafts);
      }
      this.repo.save('sessions', {
        ...s.data,
        name: input.name?.trim() || s.data.name || t('workoutName'),
        started_at: input.startedAt,
        finished_at: input.finishedAt,
        day: localDay(new Date(input.startedAt)),
        duration_ms: input.finishedAt - input.startedAt,
        notes: input.notes.trim().slice(0, 2000) || null
      }, id);
      if (input.saveTemplate && s.data.origin === 'empty') this.saveTemplate(input.name?.trim() || t('workoutName'), this.entries(id).map(e => ({
        exercise: String(e.data.exercise),
        target_sets: this.drafts(e.id).length || 1,
        target_reps: Number(this.drafts(e.id).find(d => d.setId)?.reps) || 8,
        superset_group:this.supersetGroup(e), rep_min:this.repRange(e)?.min, rep_max:this.repRange(e)?.max
      })));
      this.repo.localSave(`sessionMeta:${id}`, {
        timezoneOffset: new Date(input.startedAt).getTimezoneOffset()
      });
      if (this.timer()?.sessionId === id) this.skipTimer();
      this.recompute();
      this.repo.localSave(`pastWorkout:${id}`, false);
      if (!wasFinished) this.repo.localSave(`originalWorkout:${id}`, this.content(id));
    });
  }
  summary(id: string) {
    const s = this.repo.get('sessions', id)!,
      entries = this.entries(id).filter(e => !this.skipped(e.id)),
      sets = entries.flatMap(e => this.sets(e.id));
    const prs = [...new Set(entries.map(e => String(e.data.exercise)))].map(name => {
      const matches = entries.filter(e => e.data.exercise === name);
      const prior = this.history().filter(p => p.id !== id && Number(p.data.started_at) < Number(s.data.started_at)).flatMap(p => this.entries(p.id).filter(x => x.data.exercise === name).flatMap(x => this.working(x)));
      const current = matches.flatMap(e => this.working(e)),
        record = detectPR(current, prior),
        best = current.filter(s => s.done && !s.warmup && s.reps >= 1).sort((a, b) => b.weight * (1 + b.reps / 30) - a.weight * (1 + a.reps / 30))[0];
      return {
        exercise: name,
        unit: this.unit(matches[0].id),
        previousE1rm: Math.max(0, ...prior.filter(s => s.done && !s.warmup && s.reps >= 1).map(s => s.weight * (1 + s.reps / 30))),
        bestReps: best?.reps ?? 0,
        displayWeight: best?.weight ?? 0,
        ...record
      };
    }).filter(p => p.weight || p.e1rm);
    return {
      session: s,
      count: sets.length,
      // Aggregate volume uses the profile unit; summing per-exercise lb and kg would be misleading.
      volume: sets.reduce((n, s) => {
        const volume = s.data.left_weight_kg != null && s.data.right_weight_kg != null
          ? fromKg(Number(s.data.left_weight_kg), this.unit()) * Number(s.data.left_reps) + fromKg(Number(s.data.right_weight_kg), this.unit()) * Number(s.data.right_reps)
          : fromKg(Number(s.data.weight_kg), this.unit()) * Number(s.data.reps);
        return n + (Number.isFinite(volume) ? volume : 0);
      }, 0),
      prs
    };
  }
  recompute() {
    const weeks: Record<string, Record<string, number>> = {},
      milestones: {
        sessionId: string;
        exercise: string;
        weight: number;
        e1rm: number;
      }[] = [];
    for (const s of this.history()) {
      const week = weekOf(new Date(`${String(s.data.day)}T12:00:00`)),
        totals = attribute(this.entries(s.id).map(e => {
          const ex = this.preferences().exercise(String(e.data.exercise));
          return {
            ...ex,
            sets: this.working(e)
          };
        }));
      weeks[week] ??= {};
      for (const [muscle, count] of Object.entries(totals)) weeks[week][muscle] = (weeks[week][muscle] ?? 0) + count;
      for (const pr of this.summary(s.id).prs) milestones.push({
        sessionId: s.id,
        exercise: pr.exercise,
        weight: pr.bestWeight,
        e1rm: pr.bestE1rm
      });
    }
    this.repo.localSave('weekly', weeks);
    this.repo.localSave('milestones', milestones);
  }
  weekly(now = new Date()) {
    return this.repo.localGet<Record<string, Record<string, number>>>('weekly')?.[weekOf(now)] ?? {};
  }
  milestones() {
    return this.repo.localGet<{
      sessionId: string;
      exercise: string;
      weight: number;
      e1rm: number;
    }[]>('milestones') ?? [];
  }
}
