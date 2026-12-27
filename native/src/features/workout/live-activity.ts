import { useEffect } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { useAuth } from '@/auth/provider';
import type { Repository } from '@/data/repository';
import type { Row } from '@/data/rows';
import { WorkoutStore, halfRestId, setComplete, sideDone } from '@/data/workout/store';
import type { Side } from '@/core/workout/sides';
import { createTheme, type Palette } from '@/design/tokens';
import { useTheme } from '@/design/theme-provider';
import { t } from '@/i18n/en';
import { loadSettingsPrefs } from '@/features/settings/prefs-model';
import { activityLook, lookColors, type LookCase } from './live-looks';
import { checkSet, checkSide, loggerView, sideName, type ExerciseView, type LoggerView, type SetView } from './logger/model';

/*
 * The workout on the Lock Screen and in the Dynamic Island (modules/insight-live-activity). One Live Activity follows
 * the workout under way, from its first moment to its finish: the set to log with its weight and reps, the rest
 * counting down, and a summary at the end. Its buttons (weight and reps up and down, log, +15s, skip) change the
 * activity at once in Swift, and leave what they did in a queue; this file saves each change to the workout, the same
 * way the logger would, then shows the workout again. Everything else in the app reads the repository as before.
 * iOS only, with the native module (not Expo Go, a test, or the phone-only build).
 */

/** `insight://workout/start`: the logger, which resumes the workout that is under way. */
export const WORKOUT_ACTIVITY_LINK = 'workout/start';
/** How long the finished workout's summary stays on the Lock Screen. */
export const SUMMARY_SECONDS = 15 * 60;
/** Upcoming sets carried in the activity, so the buttons can move on without the app. */
const PLAN_LENGTH = 6;
/**
 * ActivityKit refuses an update whose state encodes to more than 4 KB. The state is built to stay within this many bytes
 * of JSON, which leaves room for the encoder's own differences: sets that would go past it wait in the app (`more`), and a
 * name longer than a line of the card is cut, so a custom exercise with a long name in any script still fits.
 */
export const STATE_BYTES = 3072;
const NAME_MAX = 48, SHORT_MAX = 20;
/** Bytes `s` takes as UTF-8. */
export function utf8Bytes(s: string) {
  let n = 0;
  for (const ch of s) { const c = ch.codePointAt(0)!; n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
}
/** `s` cut to `max` characters, with an ellipsis where it was cut. */
const clip = (s: string, max: number) => { const cs = Array.from(s); return cs.length > max ? `${cs.slice(0, max - 1).join('').trimEnd()}…` : s; };
/** The rest reminder's id: notifier's REMINDER_ID_PREFIX + 'rest'. Spelled out so launch code never loads the notifications module. */
const REST_ALERT_ID = 'insight-reminder-rest';

interface NativeLiveActivity {
  isEnabled(): boolean;
  sync(attributes: string, state: string | null): Promise<string>;
  finish(state: string, seconds: number): Promise<void>;
  /** Ends every workout activity and takes back the rest alert with this id, if one is waiting. */
  end(alertId?: string): Promise<void>;
  /** The queued button changes, oldest first; they stay queued until ackActions. */
  peekActions(): string;
  ackActions(count: number): void;
  addListener(event: 'onAction', listener: () => void): { remove(): void };
}

const nativeModule = () => requireOptionalNativeModule<NativeLiveActivity>('InsightLiveActivity');

/** Live Activities need iOS 17 (buttons) and a build that carries the widget (not Expo Go, a test, or the phone-only build). */
export function liveActivitiesSupported(os: string = Platform.OS, version: string | number = Platform.Version,
  native = () => Constants.expoConfig?.extra?.phoneOnly !== true && nativeModule() != null) {
  if (os !== 'ios') return false;
  const [major = 0] = String(version).split('.').map(n => Number(n) || 0);
  return major >= 17 && native();
}

export interface ActivitySet {
  entryId: string; index: number; name: string; short: string; num: number; of: number;
  weight: number; reps: number; unit: string; rest: number;
  /** Both sides in one set, from builds that sent a unilateral set whole (the widget counts the right side's own weight
   * and reps, else the left's). A unilateral set is now sent as one set per side, named by its side, without it. */
  uni?: true; rightWeight?: number; rightReps?: number;
  /** One side of a unilateral set that leaves the other side to log: the widget logs it without counting a set, so the
   * pair counts once, when the side that finishes it is logged. */
  half?: true;
}
export interface ActivityColors {
  card: string; field: string; track: string; text: string; muted: string; training: string; onTraining: string;
  success: string; accent: string; accent2: string;
  /** The Ridgeline's pillar colours, the Aurora's airglow and the globe's night side, for the looks (live-looks.ts). */
  food: string; sleep: string; air: string; air2: string; night: string;
}
export interface ActivityState {
  title: string; startedAt: number; phase: 'lift' | 'rest' | 'all' | 'fin';
  set: ActivitySet | null; plan: ActivitySet[]; more: boolean; restEnd: number | null; restLength: number;
  /** Working sets logged and planned, counted as the widget counts them: a unilateral set is one, since the widget adds
   * one for every item with a set number it logs that isn't half a pair (ContentState.apply in WorkoutActivityAttributes.swift). */
  sets: number; total: number; volume: number; unit: string; finishedAt: number | null;
  colors: ActivityColors; alert: { id: string; title: string; body: string } | null;
  /** The look picked in Settings, Appearance, Live Activity for the Home map as set. */
  look: { kind: LookCase; pick: number };
}
export interface ActivityAttributes { sessionId: string; labels: Record<string, string> }
/** One change a widget button made (WorkoutActivityEvent in Swift). */
export interface ActivityEvent {
  type: 'draft' | 'log' | 'rest' | 'skip'; entryId?: string; index?: number; weight?: number; reps?: number;
  /** The workout the activity showed: a press for any other workout (or account) is dropped. */
  sessionId?: string;
  at: number; end?: number; length?: number;
}

/** The words the widget shows. */
export function activityLabels(): Record<string, string> {
  return {
    setOf: t('liveSetOf'), warmup: t('liveWarmup'), next: t('liveNext'), rest: t('liveRest'), restDone: t('liveRestDone'),
    go: t('liveGo'), addRest: t('liveAddRest'), skip: t('liveSkip'), workoutDone: t('liveWorkoutDone'),
    allLogged: t('liveAllLogged'), allLoggedHint: t('liveAllLoggedHint'), more: t('liveMore'),
    moreHint: t('liveMoreHint'), time: t('liveTime'), sets: t('liveSets'),
    setsCount: t('liveSetsCount'), lifted: t('liveLifted'), reps: t('liveReps'), done: t('liveDone'), log: t('liveLog'),
    lessWeight: t('liveLessWeight'), moreWeight: t('liveMoreWeight'), fewerReps: t('liveFewerReps'), moreReps: t('liveMoreReps'),
  };
}

/** The person's palette as drawn on a dark surface: the Lock Screen card and the Dynamic Island are dark. */
export function activityColors(palette: Palette): ActivityColors {
  const c = createTheme('dark', palette), L = lookColors(palette);
  return {
    card: L.card, field: c['surface-2'], track: c['hair-2'], text: c.text, muted: c['text-muted'], training: c.training,
    onTraining: '#111111', success: c.success, accent: c.accent, accent2: c['accent-2'],
    food: L.fo, sleep: L.sl, air: L.air, air2: L.air2, night: L.night,
  };
}

/** Settings › Workout › Start automatically: rest starts after a set unless turned off (store.ts autoRest). */
function autoRest(repo: Repository) {
  try { return repo.localGet<{ work?: { auto?: unknown } }>('settings-prefs')?.work?.auto !== false; } catch { return true; }
}

const num = (value: string) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };

/**
 * The sets still to log, in the logger's order, with the rest each one starts: the exercise's rest, or in a superset
 * the longest rest of its members once the round is done, as store.startRest does.
 */
function pendingSets(store: WorkoutStore, session: Row, view: LoggerView): ActivitySet[] {
  const byEntry = new Map(view.exercises.map(e => [e.entry.id, e]));
  const order = store.loggerOrder(session.id).filter(slot => { const d = store.drafts(slot.entryId)[slot.index]; return !!d && !setComplete(d); });
  const rests = autoRest(store.repo);
  const out: ActivitySet[] = [];
  order.forEach((slot, k) => {
    const e = byEntry.get(slot.entryId), s = e?.sets[slot.index];
    if (!e || !s) return;
    let rest = rests ? e.rest : 0;
    const group = store.supersetGroup(e.entry);
    if (rests && group) {
      const members = view.exercises.filter(x => store.supersetGroup(x.entry) === group);
      const before = new Set(order.slice(0, k).map(o => `${o.entryId}:${o.index}`));
      const roundDone = members.every(m => m.entry.id === e.entry.id || slot.index >= m.sets.length || m.sets[slot.index].done
        || before.has(`${m.entry.id}:${slot.index}`));
      rest = roundDone ? Math.max(...members.map(m => m.rest)) : 0;
    }
    // A unilateral set is a set per side, each with its own Log: the first side rests like a set of its own (in a
    // superset the rest waits for the round), the side that finishes the set rests as the set does.
    if (e.unilateral) {
      const sides = (['left', 'right'] as const).filter(side => !sideDone(s.draft, side));
      sides.forEach((side, i) => {
        const last = i === sides.length - 1;
        out.push({ ...activitySet(store, e, s, last ? rest : (rests && !group ? e.rest : 0), side), ...(last ? {} : { half: true as const }) });
      });
      return;
    }
    out.push(activitySet(store, e, s, rest));
  });
  return out;
}

/**
 * The name the widget echoes back for an exercise's sets: its id, then its turn once it was swapped in place, so a press
 * made before the swap no longer matches. An unswapped exercise keeps its plain id, as builds before turns sent it.
 */
export function activityEntryKey(store: WorkoutStore, entryId: string) {
  const turn = store.exerciseTurn(entryId);
  return turn === 0 ? entryId : `${entryId}~${turn}`;
}
/** The name the widget echoes for one side of a unilateral set: the exercise's key and the side. */
export const activitySideKey = (store: WorkoutStore, entryId: string, side: Side) => `${activityEntryKey(store, entryId)}|${side}`;
/** The exercise a press names, and the side for a unilateral set's side, or null when it named an earlier turn of it
 * (the exercise was swapped since). A press without a side is for the whole set, as builds before sides sent it. */
function pressedEntry(store: WorkoutStore, key: string): { entryId: string; side: Side | null } | null {
  const [, entryId, turn, side] = /^(.+?)(?:~([1-9]\d*))?(?:\|(left|right))?$/.exec(key) ?? [];
  return entryId && Number(turn ?? 0) === store.exerciseTurn(entryId) ? { entryId, side: side === 'left' || side === 'right' ? side : null } : null;
}

function activitySet(store: WorkoutStore, e: ExerciseView, s: SetView, rest: number, side?: Side): ActivitySet {
  const short = clip(e.label.split(/\s+/)[0] || e.label, SHORT_MAX);
  if (side) {
    // "Walking lunge · Right leg": the side's name is kept whole, the exercise's shortened if it must be.
    const named = sideName(side, e.limb), right = side === 'right';
    return { entryId: activitySideKey(store, e.entry.id, side), index: s.index,
      name: `${clip(e.label, Math.max(8, NAME_MAX - Array.from(named).length - 3))} · ${named}`, short,
      num: s.num, of: e.total, unit: e.unit, rest,
      weight: num((right ? s.draft.rightWeight : s.draft.weight) || (right ? s.rightWeightHint : s.weightHint)),
      reps: Math.round(num((right ? s.draft.rightReps : s.draft.reps) || (right ? s.rightRepsHint : s.repsHint))) };
  }
  return {
    entryId: activityEntryKey(store, e.entry.id), index: s.index, name: clip(e.label, NAME_MAX), short,
    num: s.num, of: e.total, weight: num(s.draft.weight || s.weightHint), reps: Math.round(num(s.draft.reps || s.repsHint)),
    unit: e.unit, rest,
  };
}

/** Working sets logged and planned, with a unilateral set counted once, when both its sides are logged, as the widget
 * counts it, so a count the widget raised itself (both sides logged on the Lock Screen) still matches once the app catches up. */
function activityCounts(view: LoggerView) {
  let sets = 0, total = 0;
  for (const e of view.exercises) for (const s of e.sets) {
    if (s.warm) continue;
    total += 1;
    sets += e.unilateral ? +(s.left && s.right) : +s.done;
  }
  return { sets, total };
}

/** What the activity shows for this session now: the workout under way, or the finished one's summary. */
export function workoutActivityState(store: WorkoutStore, session: Row, palette: Palette, now = Date.now()): ActivityState {
  const view = loggerView(store, session), finished = session.data.finished_at != null;
  const pending = finished ? [] : pendingSets(store, session, view);
  const timer = store.timer();
  const resting = !finished && pending.length > 0 && timer != null && timer.sessionId === session.id && !timer.ended;
  const rem = loadSettingsPrefs(store.repo).rem;
  const state: ActivityState = {
    title: clip(String(session.data.name ?? t('workoutName')), NAME_MAX),
    startedAt: Number(session.data.started_at),
    phase: finished ? 'fin' : pending.length === 0 ? 'all' : resting ? 'rest' : 'lift',
    set: pending[0] ?? null,
    plan: pending.slice(1, 1 + PLAN_LENGTH),
    more: pending.length > 1 + PLAN_LENGTH,
    restEnd: resting ? timer!.endAt : null,
    restLength: resting ? timer!.duration : 0,
    ...activityCounts(view), volume: Math.round(view.volume), unit: view.unit,
    finishedAt: finished ? Number(session.data.finished_at) : null,
    colors: activityColors(palette),
    alert: rem.rest ? { id: REST_ALERT_ID, title: t('reminderRestTitle'), body: t('reminderRestBody') } : null,
    look: activityLook(store.repo),
  };
  // Sets past what fits in an update wait in the app, as the ones past PLAN_LENGTH do.
  while (state.plan.length > 0 && utf8Bytes(JSON.stringify(state)) > STATE_BYTES) { state.plan = state.plan.slice(0, -1); state.more = true; }
  return state;
}

/**
 * Saves what the widget's buttons did, oldest first, as the logger would: weight and reps typed into the set, the set
 * checked off at the moment Log was pressed (which starts its rest from then), the rest moved or skipped. A change that
 * no longer fits (the set was already logged or deleted in the app, the rest already over) is dropped. A write that
 * fails throws, so the caller keeps the press queued.
 */
export function applyActivityEvents(store: WorkoutStore, events: ActivityEvent[]) {
  for (const event of events) {
    if (event.type === 'draft' || event.type === 'log') {
      if (!event.entryId || event.index == null) continue;
      // A press for an exercise that was since swapped in place is dropped, so it can't log into the new one.
      const pressed = pressedEntry(store, event.entryId);
      if (!pressed) continue;
      const { entryId } = pressed;
      const entry = store.repo.get('entries', entryId);
      const draft = store.drafts(entryId)[event.index];
      if (!entry || entry.deleted_at !== null || !draft || setComplete(draft) || store.skipped(entryId)) continue;
      // A side's press goes to that side of a set that is still unilateral, and only while that side is still to log.
      const side = pressed.side && store.isUnilateral(entryId) ? pressed.side : null;
      if (pressed.side && (!side || sideDone(draft, side))) continue;
      const session = store.repo.get('sessions', String(entry.data.session_id));
      if (!session || session.id !== event.sessionId || session.data.finished_at != null) continue;
      if (event.weight != null && event.reps != null) {
        store.editDraft(entryId, event.index, side === 'right' ? { rightWeight: String(event.weight), rightReps: String(event.reps) } : { weight: String(event.weight), reps: String(event.reps) });
      }
      if (event.type === 'log') {
        const e = loggerView(store, session).exercises.find(x => x.entry.id === entryId);
        const s = e?.sets[event.index];
        if (!e || !s || s.done || (side ? checkSide(store, e, s, side, event.at) : checkSet(store, e, s, event.at)) !== 'done') continue;
        // The rest the widget started, so the app matches the countdown the person saw: a +15s on the rest before may
        // since have become this exercise's rest, and after the last set it carried the widget started none. No length (its
        // carried sets ran out with more waiting in the app): the app's own rest stands.
        const now = store.drafts(entryId)[event.index], timer = store.timer();
        const setId = now && setComplete(now) ? now.setId : now?.half ? halfRestId(entryId, event.index) : undefined;
        if (event.length == null || !setId || !timer || timer.setId !== setId || timer.ended) continue;
        if (event.length <= 0) store.skipTimer();
        else if (timer.duration !== event.length) store.updateTimer({ endAt: event.at + event.length * 1000, duration: event.length });
      }
    } else if (event.type === 'rest') {
      const timer = store.timer();
      // Judged at the press: JavaScript may only run once the first end has passed, while the moved end has not.
      if (timer && timer.sessionId === event.sessionId && !timer.ended && event.end != null && event.length != null && timer.endAt > event.at) {
        store.updateTimer({ endAt: event.end, duration: Math.max(15, Math.round(event.length)), ended: false, restChanged: true });
      }
    } else if (event.type === 'skip') {
      if (store.timer()?.sessionId === event.sessionId) store.skipTimer();
    }
  }
}

/** Tries a press that will not save gets before it is dropped, so it cannot hold up the presses after it for good. */
const PRESS_TRIES = 3;

/** `last` when no workout is shown and any old activity has been ended or finished. */
const NONE = 'none';

/** Keeps the one workout activity in step with the repository, and saves what its buttons did. */
export class WorkoutActivity {
  /** The session the activity shows, kept so its finish can be shown as a summary. */
  private shown: string | null = null;
  private last: string | null = null;
  private busy = false;
  private again = false;
  /** Failed saves of the press at the front of the queue in a row. */
  private fails = 0;
  /** Ended (signed out, another account): it makes no more native calls. */
  private disposed = false;
  /** The round of syncs under way, which end() waits for so that its end is the last call. */
  private running: Promise<void> | null = null;

  /**
   * `after`: the previous account's activity ending, which this one waits for before its first call, so that end can
   * never take down the activity this one shows.
   */
  constructor(readonly repo: Repository, public palette: Palette, private readonly native: NativeLiveActivity | null = liveActivitiesSupported() ? nativeModule() : null,
    private after: Promise<void> | null = null) {}

  /** Safe to call on every change: saves waiting button changes first, then shows the workout if it changed. */
  sync() {
    if (!this.native || this.disposed) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    this.running = (async () => {
      try {
        if (this.after) { await this.after; this.after = null; }
        do { this.again = false; if (this.disposed) return; await this.step(); } while (this.again && !this.disposed);
      } catch { /* Live Activities off, or the system refused: the app works the same without one. */ }
      finally { this.busy = false; }
    })();
  }

  /**
   * Saves the button changes waiting in the queue, oldest first, each in its own transaction. A press leaves the queue
   * only once its save went through, so a write that fails keeps it, and the presses after it, for the next try rather
   * than losing sets the Lock Screen already showed as logged. One that fails PRESS_TRIES times in a row is dropped.
   * Any press taken from the queue sends the workout again on the next round, even one that changed nothing here (the
   * set was already logged or deleted in the app): the card had already moved on, so it is put back in step.
   */
  drain() {
    if (!this.native) return;
    let events: ActivityEvent[] = [];
    try { events = JSON.parse(this.native.peekActions()) as ActivityEvent[]; } catch { events = []; }
    if (!Array.isArray(events) || !events.length) return;
    const store = new WorkoutStore(this.repo);
    try {
      for (const event of events) {
        try { this.repo.atomic(() => applyActivityEvents(store, [event])); }
        catch (error) { if (++this.fails < PRESS_TRIES) throw error; }
        this.fails = 0;
        this.native.ackActions(1);
      }
    } finally {
      // A press kept for another try has still moved the card on: it is sent again too.
      if (this.last !== NONE) this.last = null;
    }
  }

  /**
   * Ends the activity whatever the workout says (signing out, another account), for good: a sync still under way finishes
   * first, nothing waiting runs after it, and no change wakes it again, so a signed-out account's workout is never shown
   * again. The workout itself is left as it is.
   */
  async end() {
    this.disposed = true;
    this.again = false;
    if (this.busy) await this.running;
    // Presses still queued belong to this account: they are saved to its workout (which is kept) before the next
    // account's activity could read the queue. One that will not save stays queued.
    try { this.drain(); } catch { /* Kept for another try. */ }
    this.shown = null;
    this.last = null;
    // The rest alert the widget scheduled for this workout goes too.
    try { await this.native?.end(REST_ALERT_ID); } catch { /* Already gone. */ }
  }

  private async step() {
    const native = this.native!;
    if (this.disposed) return;
    this.drain();
    // The workout under way (a workout logged after the fact is never active).
    const store = new WorkoutStore(this.repo), active = store.active();
    if (!active) {
      if (this.last === NONE) return;
      const was = this.shown ? this.repo.get('sessions', this.shown) : undefined;
      if (was && was.deleted_at === null && was.data.finished_at != null) {
        await native.finish(JSON.stringify(workoutActivityState(store, was, this.palette)), SUMMARY_SECONDS);
      } else {
        // Discarded, or nothing under way since the app opened: end any activity a previous run left.
        await native.sync('{}', null);
      }
      // Only once it worked: a refusal is tried again on the next change.
      this.shown = null;
      this.last = NONE;
      return;
    }
    const attributes = JSON.stringify({ sessionId: active.id, labels: activityLabels() } satisfies ActivityAttributes);
    const state = JSON.stringify(workoutActivityState(store, active, this.palette));
    const key = attributes + state;
    if (this.shown === active.id && this.last === key) return;
    const result = await native.sync(attributes, state);
    // Button changes arrived while this was being worked out: they are saved on the next round.
    if (result === 'pending') { this.again = true; return; }
    this.shown = result === 'off' ? null : active.id;
    this.last = result === 'off' ? null : key;
  }
}

let current: { activity: WorkoutActivity; detach: () => Promise<void> } | null = null;
/**
 * The last account's activity still ending (its end waits for a sync under way), kept apart from `current` so that a
 * watcher started after a sign-out, when there is no current one, still waits for it and is never ended by it.
 */
let ending: Promise<void> | null = null;

/**
 * Follows the workouts of this repository from now on, for as long as the app runs; a different repository (another
 * account) takes over. The widget's buttons wake it straight away, even with the app in the background.
 */
export function watchWorkoutActivity(repo: Repository, palette: Palette) {
  if (current?.activity.repo === repo) {
    current.activity.palette = palette;
    current.activity.sync();
    return current.activity;
  }
  const ending = stopWatchingWorkoutActivity();
  const native = liveActivitiesSupported() ? nativeModule() : null;
  if (!native) return null;
  const activity = new WorkoutActivity(repo, palette, native, ending);
  const unsubscribe = repo.subscribe(() => activity.sync());
  const app = AppState.addEventListener('change', (s: AppStateStatus) => { if (s === 'active') activity.sync(); });
  const buttons = native.addListener('onAction', () => activity.sync());
  current = { activity, detach: () => { unsubscribe(); app.remove(); buttons.remove(); return activity.end(); } };
  activity.sync();
  return activity;
}

/** Stops following and ends any open activity; the promise settles once every activity stopped so far has ended. */
export function stopWatchingWorkoutActivity(): Promise<void> | null {
  const was = current;
  current = null;
  if (was) {
    const prev = ending, ended = was.detach();
    const all: Promise<void> = prev ? Promise.all([prev, ended]).then(() => undefined) : ended;
    ending = all;
    void all.then(() => { if (ending === all) ending = null; });
  }
  return ending;
}

/** Mounted once at the app's root. */
export function useWorkoutLiveActivity() {
  const { repository } = useAuth();
  const { palette } = useTheme();
  useEffect(() => {
    // Signed out: nothing of the account stays on the Lock Screen. The workout itself is kept on the phone.
    if (repository) watchWorkoutActivity(repository, palette); else stopWatchingWorkoutActivity();
  }, [repository, palette]);
}
