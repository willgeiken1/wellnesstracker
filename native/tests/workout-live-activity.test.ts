import { Platform } from 'react-native';
import { WorkoutStore } from '../src/data/workout/store';
import { discardSession } from '../src/features/workout/logger/model';
import { restFootKey } from '../src/features/workout/sheets/rest';
import { tr } from '../src/features/workout/tr';
import {
  STATE_BYTES, SUMMARY_SECONDS, WorkoutActivity, activityColors, activityLabels, utf8Bytes, applyActivityEvents, liveActivitiesSupported, stopWatchingWorkoutActivity,
  watchWorkoutActivity, workoutActivityState, type ActivityAttributes, type ActivityEvent, type ActivityState,
} from '../src/features/workout/live-activity';
import { MAP_DEFAULTS, MAP_PREFS_KEY } from '../src/features/home/hero/prefs';
import { DEFAULT_PREFS, SETTINGS_PREFS_KEY } from '../src/features/settings/prefs-model';
import { memoryRepository } from './workout-repository';

/** The widget's queue of button changes (WorkoutActivityQueue). */
let mockQueue: ActivityEvent[] = [];
/** The native module (modules/insight-live-activity), as a build with the widget has it. */
const mockNative = {
  isEnabled: jest.fn(() => true),
  sync: jest.fn(async (_attributes: string, _state: string | null) => 'shown'),
  finish: jest.fn(async (_state: string, _seconds: number) => {}),
  end: jest.fn(async () => {}),
  peekActions: jest.fn(() => JSON.stringify(mockQueue)),
  ackActions: jest.fn((count: number) => { mockQueue = mockQueue.slice(count); }),
  addListener: jest.fn((_event: string, _listener: () => void) => ({ remove: jest.fn() })),
};
jest.mock('expo', () => ({ ...jest.requireActual('expo'), requireOptionalNativeModule: (name: string) => name === 'InsightLiveActivity' ? mockNative : null }));
jest.mock('../src/features/workout/haptics', () => ({ tick: jest.fn(), restBuzz: jest.fn(), signatureBuzz: jest.fn(() => jest.fn()) }));

const NOW = 1_800_000_000_000;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const queue = (events: ActivityEvent[]) => { mockQueue.push(...events); };
const lastSync = () => {
  const [attributes, state] = mockNative.sync.mock.calls[mockNative.sync.mock.calls.length - 1];
  return { attributes: JSON.parse(attributes) as ActivityAttributes, state: state == null ? null : JSON.parse(state) as ActivityState };
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('17.0');
  Object.values(mockNative).forEach(f => f.mockClear());
  mockNative.sync.mockImplementation(async () => 'shown');
  mockQueue = [];
  mockNative.peekActions.mockImplementation(() => JSON.stringify(mockQueue));
});
afterEach(() => { stopWatchingWorkoutActivity(); jest.useRealTimers(); jest.restoreAllMocks(); });

/** A made-up workout: a squat with two sets filled in and a lunge after it. `offset` rows first give it other ids. */
function workout(offset = 0) {
  const repo = memoryRepository(), store = new WorkoutStore(repo);
  for (let i = 0; i < offset; i++) repo.remove('sets', repo.save('sets', {}).id);
  const session = store.start(undefined, NOW - 600_000);
  const squat = store.addExercise(session.id, 'Squat', 2), lunge = store.addExercise(session.id, 'Dumbbell Walking Lunge', 1);
  for (const i of [0, 1]) store.editDraft(squat.id, i, { weight: '135', reps: '5' });
  return { repo, store, session, squat, lunge };
}

describe('support', () => {
  test('iOS 17 and later with the widget', () => {
    const has = () => true;
    expect(liveActivitiesSupported('web', '1', has)).toBe(false);
    expect(liveActivitiesSupported('android', 34, has)).toBe(false);
    expect(liveActivitiesSupported('ios', '16.4', has)).toBe(false);
    expect(liveActivitiesSupported('ios', '17.0', has)).toBe(true);
    expect(liveActivitiesSupported('ios', '18.1', () => false)).toBe(false);
  });
  test('an unsupported phone never touches the module', async () => {
    const { repo, store, squat } = workout();
    const activity = new WorkoutActivity(repo, 'orchidEvening', null);
    store.toggleDone(squat.id, 0, NOW);
    activity.sync();
    await flush();
    expect(mockNative.sync).not.toHaveBeenCalled();
  });
  test('the colours are the palette drawn dark', () => {
    const c = activityColors('orchidEvening');
    for (const value of Object.values(c)) expect(value).toMatch(/^#[0-9A-F]{6}$/i);
    // The looks also draw in food, sleep, the airglow pair and the globe's night.
    for (const key of ['food', 'sleep', 'air', 'air2', 'night']) expect(c).toHaveProperty(key);
  });
});

describe('the look', () => {
  test('follows the Home map, with the pick saved for that map in Settings', () => {
    const { repo, store, session } = workout();
    const look = () => workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening', NOW).look;
    expect(look()).toEqual({ kind: 'aurora', pick: 1 });
    repo.localSave(MAP_PREFS_KEY, { ...MAP_DEFAULTS, style: 'ridge' });
    expect(look()).toEqual({ kind: 'ridge', pick: 4 });
    repo.localSave(SETTINGS_PREFS_KEY, { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look, la: { ridge: 2, aurora: 0, basic: 3 } } });
    expect(look()).toEqual({ kind: 'ridge', pick: 2 });
    repo.localSave(MAP_PREFS_KEY, { ...MAP_DEFAULTS, hero: false });
    expect(look()).toEqual({ kind: 'basic', pick: 3 });
  });
  test('a new pick reaches the workout under way', async () => {
    const { repo } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    expect(lastSync().state!.look).toEqual({ kind: 'aurora', pick: 1 });
    const calls = mockNative.sync.mock.calls.length;
    repo.localSave(SETTINGS_PREFS_KEY, { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look, la: { ...DEFAULT_PREFS.look.la, aurora: 4 } } });
    await flush();
    expect(mockNative.sync.mock.calls.length).toBe(calls + 1);
    expect(lastSync().state!.look).toEqual({ kind: 'aurora', pick: 4 });
  });
});

describe('what it shows', () => {
  test('the set to log, the sets after it, and the workout so far', () => {
    const { store, session, squat, lunge } = workout();
    const state = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening', NOW);
    expect(state).toMatchObject({
      phase: 'lift', startedAt: NOW - 600_000, sets: 0, total: 3, restEnd: null, finishedAt: null,
      set: { entryId: squat.id, index: 0, name: 'Squat', num: 1, of: 2, weight: 135, reps: 5, rest: store.rest('Squat').seconds },
    });
    expect(state.plan.map(s => [s.entryId, s.index])).toEqual([[squat.id, 1], [lunge.id, 0]]);
  });
  test('a checked set shows its rest, ending when the saved rest ends', () => {
    const { store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    const state = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening', NOW);
    expect(state).toMatchObject({ phase: 'rest', restEnd: store.timer()!.endAt, sets: 1, set: { entryId: squat.id, index: 1 } });
    expect(state.volume).toBe(675);
  });
  test('says when more sets wait past the ones it carries', () => {
    const { store, session } = workout();
    const row = () => store.repo.get('sessions', session.id)!;
    expect(workoutActivityState(store, row(), 'orchidEvening', NOW)).toMatchObject({ more: false });
    store.addExercise(session.id, 'Bench Press', 4);
    // Seven sets: the one to log and six after it, all carried.
    expect(workoutActivityState(store, row(), 'orchidEvening', NOW)).toMatchObject({ more: false });
    store.addExercise(session.id, 'Barbell Row', 1);
    const state = workoutActivityState(store, row(), 'orchidEvening', NOW);
    expect(state.plan).toHaveLength(6);
    expect(state.more).toBe(true);
  });
  test('stays inside ActivityKit’s 4 KB with long custom names in any script, leaving the sets that do not fit to the app', () => {
    const repo = memoryRepository(), store = new WorkoutStore(repo);
    const session = store.start(undefined, NOW - 600_000);
    // 100-character custom names with no spaces, in a script that takes three bytes a character, and one in emoji (four).
    const cjk = (from: number) => Array.from({ length: 100 }, (_, i) => String.fromCodePoint(from + i)).join('');
    for (const name of [cjk(0x4E00), cjk(0x5E00), Array.from({ length: 100 }, (_, i) => String.fromCodePoint(0x1F300 + i)).join('')]) {
      store.addExercise(session.id, name, 4);
    }
    const state = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening', NOW);
    const attributes = JSON.stringify({ sessionId: session.id, labels: activityLabels() } satisfies ActivityAttributes);
    expect(utf8Bytes(JSON.stringify(state))).toBeLessThanOrEqual(STATE_BYTES);
    expect(utf8Bytes(attributes) + utf8Bytes(JSON.stringify(state))).toBeLessThan(4096);
    // The set to log is always there; the sets that did not fit wait in the app.
    expect(state.set).not.toBeNull();
    expect(state.plan.length).toBeGreaterThan(0);
    expect(state.more).toBe(true);
    // A name longer than a line of the card is cut with an ellipsis.
    expect(Array.from(state.set!.name)).toHaveLength(48);
    expect(state.set!.name.endsWith('…')).toBe(true);
    expect(Array.from(state.set!.short).length).toBeLessThanOrEqual(20);
    expect(utf8Bytes('aé中🌀')).toBe(1 + 2 + 3 + 4);
  });
  test('a unilateral set is sent as one set per side, each counted on its own', () => {
    const { store, session, lunge } = workout();
    const row = () => store.repo.get('sessions', session.id)!;
    const lungeSets = () => { const st = workoutActivityState(store, row(), 'orchidEvening', NOW); return [st.set!, ...st.plan].filter(s => s.entryId.startsWith(lunge.id)); };
    expect(workoutActivityState(store, row(), 'orchidEvening', NOW).set).not.toHaveProperty('uni');
    store.setUnilateral(lunge.id, true);
    expect(lungeSets().map(s => s.entryId)).toEqual([`${lunge.id}|left`, `${lunge.id}|right`]);
    expect(lungeSets().every(s => !('uni' in s) && !('rightWeight' in s))).toBe(true);
    store.editDraft(lunge.id, 0, { weight: '40', reps: '10', rightWeight: '45', rightReps: '8' });
    expect(lungeSets()).toMatchObject([{ name: 'Dumbbell walking lunge · Left leg', weight: 40, reps: 10 }, { name: 'Dumbbell walking lunge · Right leg', weight: 45, reps: 8 }]);
  });
  test('every set logged', () => {
    const { store, session, squat, lunge } = workout();
    store.editDraft(lunge.id, 0, { weight: '40', reps: '10' });
    for (const [id, i] of [[squat.id, 0], [squat.id, 1], [lunge.id, 0]] as const) store.toggleDone(id, i, NOW);
    expect(workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening', NOW)).toMatchObject({ phase: 'all', set: null, plan: [] });
  });
  test('the rest alert only when rest reminders are on', () => {
    const { store, session } = workout();
    const row = () => store.repo.get('sessions', session.id)!;
    expect(workoutActivityState(store, row(), 'orchidEvening').alert).toBeNull();
    store.repo.localSave('settings-prefs', { rem: { v: 2, rest: true } });
    expect(workoutActivityState(store, row(), 'orchidEvening').alert).toMatchObject({ id: 'insight-reminder-rest' });
  });
});

describe('the widget’s buttons', () => {
  test('Log saves the set as adjusted, at the moment it was pressed, and starts its rest from then', () => {
    const { store, session, squat } = workout();
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 140, reps: 6, sessionId: session.id, at: NOW - 5000 }]);
    expect(store.drafts(squat.id)[0]).toMatchObject({ weight: '140', reps: '6' });
    expect(store.drafts(squat.id)[0].setId).toBeTruthy();
    expect(store.timer()!.endAt).toBe(NOW - 5000 + store.rest('Squat').seconds * 1000);
  });
  test('a press made before a swap with nothing logged does not log into the new exercise, and a fresh one does', () => {
    const { store, session, squat } = workout();
    const before = workoutActivityState(store, session, 'orchidEvening').set!;
    expect(before.entryId).toBe(squat.id);
    store.replaceExercise(squat.id, 'Hack Squat', 'swap');
    applyActivityEvents(store, [
      { type: 'draft', entryId: before.entryId, index: 1, weight: 145, reps: 4, sessionId: session.id, at: NOW },
      { type: 'log', entryId: before.entryId, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW },
    ]);
    expect(store.drafts(squat.id).every(d => !d.setId && d.weight === '' && d.reps === '')).toBe(true);
    expect(store.sets(squat.id)).toHaveLength(0);
    const after = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening').set!;
    expect(after).toMatchObject({ entryId: `${squat.id}~1`, name: 'Hack Squat', index: 0 });
    applyActivityEvents(store, [{ type: 'log', entryId: after.entryId, index: 0, weight: 100, reps: 8, sessionId: session.id, at: NOW }]);
    expect(store.sets(squat.id)).toHaveLength(1);
    expect(store.sets(squat.id)[0].data).toMatchObject({ reps: 8, entered_value: 100 });
    expect(store.repo.get('entries', squat.id)!.data.exercise).toBe('Hack Squat');
  });
  test('a press made before a swap that threw the logged sets away does not log into the new exercise', () => {
    const { store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    const stale = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening').set!;
    expect(stale).toMatchObject({ entryId: squat.id, index: 1 });
    const logged = store.sets(squat.id).map(x => x.id);
    store.replaceExercise(squat.id, 'Hack Squat', 'swap', { sourceExercise: 'Squat', loggedSetIds: logged, keepLogged: false });
    applyActivityEvents(store, [
      { type: 'log', entryId: stale.entryId, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW + 1000 },
      { type: 'log', entryId: stale.entryId, index: 1, weight: 135, reps: 5, sessionId: session.id, at: NOW + 1000 },
    ]);
    expect(store.sets(squat.id)).toHaveLength(0);
    const fresh = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening').set!;
    expect(fresh).toMatchObject({ entryId: `${squat.id}~1`, name: 'Hack Squat' });
    store.replaceExercise(squat.id, 'Leg Press', 'swap');
    applyActivityEvents(store, [{ type: 'log', entryId: fresh.entryId, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW + 2000 }]);
    expect(store.sets(squat.id)).toHaveLength(0);
    expect(workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening').set!.entryId).toBe(`${squat.id}~2`);
  });
  test('a press for a swap that kept the logged sets still matches only the exercise it was made for', () => {
    const { store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    const logged = store.sets(squat.id).map(x => x.id);
    const replacement = store.replaceExercise(squat.id, 'Hack Squat', 'swap', { sourceExercise: 'Squat', loggedSetIds: logged, keepLogged: true });
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 1, weight: 135, reps: 5, sessionId: session.id, at: NOW + 1000 }]);
    expect(store.sets(squat.id)).toHaveLength(1);
    expect(store.sets(replacement.id)).toHaveLength(0);
    const next = workoutActivityState(store, store.repo.get('sessions', session.id)!, 'orchidEvening').set!;
    expect(next).toMatchObject({ entryId: replacement.id, name: 'Hack Squat' });
  });
  test('the steppers change the set without logging it', () => {
    const { store, session, squat } = workout();
    applyActivityEvents(store, [{ type: 'draft', entryId: squat.id, index: 1, weight: 145, reps: 4, sessionId: session.id, at: NOW }]);
    expect(store.drafts(squat.id)[1]).toMatchObject({ weight: '145', reps: '4' });
    expect(store.drafts(squat.id)[1].setId).toBeUndefined();
  });
  test('+15s moves the rest, Skip ends it', () => {
    const { store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    const { endAt, duration } = store.timer()!;
    applyActivityEvents(store, [{ type: 'rest', sessionId: session.id, at: NOW, end: endAt + 15_000, length: duration + 15 }]);
    expect(store.timer()).toMatchObject({ endAt: endAt + 15_000, duration: duration + 15 });
    // JavaScript ran only after the first end had passed: the press came before it, so the new end still counts.
    const later = store.timer()!.endAt;
    jest.setSystemTime(endAt + 5_000);
    applyActivityEvents(store, [{ type: 'rest', sessionId: session.id, at: later - 10_000, end: later + 15_000, length: duration + 30 }]);
    expect(store.timer()).toMatchObject({ endAt: later + 15_000 });
    applyActivityEvents(store, [{ type: 'rest', sessionId: session.id, at: later + 20_000, end: later + 99_000, length: duration + 99 }]);
    expect(store.timer()).toMatchObject({ endAt: later + 15_000 });
    applyActivityEvents(store, [{ type: 'skip', sessionId: session.id, at: NOW }]);
    expect(store.timer()).toBeNull();
  });
  test('a set logged on the widget starts the rest the widget showed', () => {
    const { store, session, squat } = workout();
    const seconds = store.rest('Squat').seconds;
    // A +15s on the last rest became the squat's rest in the app; the widget had already moved on with the old one.
    store.setRest('Squat', { ...store.rest('Squat'), seconds: seconds + 15 });
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW, length: seconds }]);
    expect(store.timer()).toMatchObject({ endAt: NOW + seconds * 1000, duration: seconds, setId: store.drafts(squat.id)[0].setId });
    expect(store.rest('Squat').seconds).toBe(seconds + 15);
  });
  test('a set logged with no rest on the widget starts none in the app', () => {
    const { store, session, squat } = workout();
    const seconds = store.rest('Squat').seconds;
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW, length: 0 }]);
    expect(store.drafts(squat.id)[0].setId).toBeTruthy();
    expect(store.timer()).toBeNull();
    expect(store.rest('Squat').seconds).toBe(seconds);
  });
  test('a press from another workout or account changes nothing here', () => {
    const { store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    const timer = store.timer();
    applyActivityEvents(store, [
      { type: 'rest', sessionId: 'another', at: NOW, end: NOW + 999_000, length: 999 },
      { type: 'skip', sessionId: 'another', at: NOW },
      { type: 'skip', at: NOW },
      { type: 'log', entryId: squat.id, index: 1, weight: 200, reps: 2, sessionId: 'another', at: NOW },
      { type: 'draft', entryId: squat.id, index: 1, weight: 200, reps: 2, at: NOW },
    ]);
    expect(store.timer()).toEqual(timer);
    expect(store.drafts(squat.id)[1]).toMatchObject({ weight: '135', reps: '5' });
    expect(store.drafts(squat.id)[1].setId).toBeUndefined();
    expect(session.id).not.toBe('another');
  });
  test('a change that no longer fits is dropped: the set was already logged in the app', () => {
    const { store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    const setId = store.drafts(squat.id)[0].setId;
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 999, reps: 9, sessionId: session.id, at: NOW }, { type: 'log', entryId: 'gone', index: 0, sessionId: session.id, at: NOW }]);
    expect(store.drafts(squat.id)[0]).toMatchObject({ weight: '135', reps: '5', setId });
  });
  test('a press for a workout already finished changes nothing', () => {
    const { store, session, squat } = workout();
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW);
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 200, reps: 2, sessionId: session.id, at: NOW }]);
    expect(store.drafts(squat.id)[0].setId).toBeFalsy();
    expect(store.timer()).toBeFalsy();
  });
  test('a set logged past the sets the widget carried keeps the app’s own rest', () => {
    const { store, session, squat } = workout();
    const seconds = store.rest('Squat').seconds;
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW }]);
    expect(store.timer()).toMatchObject({ endAt: NOW + seconds * 1000, duration: seconds });
  });
});

describe('watching', () => {
  test('a workout under way shows with its labels and session, and links back to the workout', async () => {
    const { repo, session } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    const { attributes, state } = lastSync();
    expect(attributes.sessionId).toBe(session.id);
    expect(attributes.labels.setOf).toBe('Set {n} of {of}');
    expect(state?.phase).toBe('lift');
  });
  test('saves the queued button changes before it shows the workout again', async () => {
    const { repo, store, session, squat } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    queue([{ type: 'log', entryId: squat.id, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW }]);
    const listener = mockNative.addListener.mock.calls[0][1];
    listener();
    await flush();
    expect(store.drafts(squat.id)[0].setId).toBeTruthy();
    expect(lastSync().state).toMatchObject({ phase: 'rest', sets: 1 });
  });
  test('a press that changes nothing here still puts the card back in step with the app', async () => {
    const { repo, store, session, squat } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    // The second set is deleted in the app, and a Log for it pressed on the Lock Screen arrives after.
    store.removeSet(squat.id, 1);
    await flush();
    const shown = lastSync().state, calls = mockNative.sync.mock.calls.length;
    queue([{ type: 'log', entryId: squat.id, index: 1, weight: 135, reps: 5, sessionId: session.id, at: NOW }]);
    mockNative.addListener.mock.calls[0][1]();
    await flush();
    // Nothing was saved, so the state is the same, yet it is sent again: the card had moved on to a rest.
    expect(mockQueue).toHaveLength(0);
    expect(store.timer()).toBeFalsy();
    expect(mockNative.sync.mock.calls.length).toBe(calls + 1);
    expect(lastSync().state).toEqual(shown);
  });
  test('a save that fails keeps the presses for the next try', async () => {
    const { repo, store, session, squat } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    queue([{ type: 'log', entryId: squat.id, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW }]);
    const atomic = repo.atomic.bind(repo);
    const spy = jest.spyOn(repo, 'atomic').mockImplementationOnce(() => { throw new Error('disk full'); });
    mockNative.addListener.mock.calls[0][1]();
    await flush();
    expect(mockNative.ackActions).not.toHaveBeenCalled();
    expect(mockQueue).toHaveLength(1);
    expect(store.drafts(squat.id)[0].setId).toBeFalsy();
    spy.mockImplementation(atomic);
    mockNative.addListener.mock.calls[0][1]();
    await flush();
    expect(store.drafts(squat.id)[0].setId).toBeTruthy();
    expect(mockNative.ackActions).toHaveBeenCalledWith(1);
    expect(mockQueue).toHaveLength(0);
  });
  test('a press made while saving stays queued', () => {
    const { repo, store, session, squat } = workout();
    queue([{ type: 'log', entryId: squat.id, index: 0, weight: 135, reps: 5, sessionId: session.id, at: NOW }]);
    mockNative.peekActions.mockImplementationOnce(() => {
      const now = JSON.stringify(mockQueue);
      mockQueue.push({ type: 'skip', at: NOW + 1 });
      return now;
    });
    new WorkoutActivity(repo, 'orchidEvening', mockNative as never).drain();
    expect(store.drafts(squat.id)[0].setId).toBeTruthy();
    expect(mockQueue).toEqual([{ type: 'skip', at: NOW + 1 }]);
  });
  test('a write that fails inside a press keeps it, and the presses after it, for the next try', () => {
    const { repo, store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    queue([{ type: 'skip', sessionId: session.id, at: NOW }, { type: 'draft', entryId: squat.id, index: 1, weight: 145, reps: 4, sessionId: session.id, at: NOW }]);
    const save = repo.localSave.bind(repo);
    const spy = jest.spyOn(repo, 'localSave').mockImplementation((key: string, value: unknown) => {
      if (key === 'timer') throw new Error('disk full');
      return save(key, value);
    });
    const activity = new WorkoutActivity(repo, 'orchidEvening', mockNative as never);
    expect(() => activity.drain()).toThrow('disk full');
    expect(mockQueue).toHaveLength(2);
    expect(store.timer()).not.toBeNull();
    spy.mockImplementation(save);
    activity.drain();
    expect(store.timer()).toBeNull();
    expect(store.drafts(squat.id)[1]).toMatchObject({ weight: '145', reps: '4' });
    expect(mockQueue).toHaveLength(0);
  });
  test('a press that never saves is dropped after three tries, so the ones after it still go through', () => {
    const { repo, store, session, squat } = workout();
    store.toggleDone(squat.id, 0, NOW);
    queue([{ type: 'skip', sessionId: session.id, at: NOW }, { type: 'draft', entryId: squat.id, index: 1, weight: 145, reps: 4, sessionId: session.id, at: NOW }]);
    const save = repo.localSave.bind(repo);
    jest.spyOn(repo, 'localSave').mockImplementation((key: string, value: unknown) => {
      if (key === 'timer') throw new Error('disk full');
      return save(key, value);
    });
    const activity = new WorkoutActivity(repo, 'orchidEvening', mockNative as never);
    expect(() => activity.drain()).toThrow();
    expect(() => activity.drain()).toThrow();
    expect(mockQueue).toHaveLength(2);
    activity.drain();
    expect(mockQueue).toHaveLength(0);
    expect(store.drafts(squat.id)[1]).toMatchObject({ weight: '145', reps: '4' });
  });
  test('a press while it was syncing is saved on the next round', async () => {
    const { repo, store, session, squat } = workout();
    mockNative.sync.mockImplementationOnce(async () => { queue([{ type: 'log', entryId: squat.id, index: 0, sessionId: session.id, at: NOW }]); return 'pending'; });
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    expect(store.drafts(squat.id)[0].setId).toBeTruthy();
    expect(lastSync().state).toMatchObject({ phase: 'rest' });
  });
  test('nothing changed, nothing sent', async () => {
    const { repo, store, squat } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    const calls = mockNative.sync.mock.calls.length;
    repo.localSave('unrelated', 1);
    await flush();
    expect(mockNative.sync.mock.calls.length).toBe(calls);
    store.editDraft(squat.id, 0, { weight: '140' });
    await flush();
    expect(mockNative.sync.mock.calls.length).toBe(calls + 1);
  });
  test('a finished workout leaves its summary on the Lock Screen', async () => {
    const { repo, store, session } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW);
    await flush();
    expect(mockNative.finish).toHaveBeenCalledTimes(1);
    const [state, seconds] = mockNative.finish.mock.calls[0];
    expect(JSON.parse(state)).toMatchObject({ phase: 'fin', finishedAt: NOW });
    expect(seconds).toBe(SUMMARY_SECONDS);
  });
  test('a discarded workout ends it, with no summary', async () => {
    const { repo, store, session } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    discardSession(store, session.id);
    await flush();
    expect(mockNative.finish).not.toHaveBeenCalled();
    expect(lastSync().state).toBeNull();
  });
  test('a workout left open ends it when Insight opens, and carrying on brings it back', async () => {
    const { repo, store, session, squat } = workout();
    Object.assign(repo, { owner: 'guest' });
    store.toggleDone(squat.id, 0, NOW);
    const activity = watchWorkoutActivity(repo, 'orchidEvening')!;
    await flush();
    expect(lastSync().attributes.sessionId).toBe(session.id);
    // Six hours later, with no set logged since: the Lock Screen's clock goes, the workout and its set stay.
    jest.setSystemTime(NOW + 6 * 3_600_000);
    activity.sync(); await flush();
    expect(mockNative.sync).toHaveBeenLastCalledWith('{}', null);
    expect(mockNative.finish).not.toHaveBeenCalled();
    expect(store.leftOpen()?.id).toBe(session.id);
    expect(store.sets(squat.id)).toHaveLength(1);
    store.keepGoing(session.id); await flush();
    expect(lastSync().attributes.sessionId).toBe(session.id);
  });
  test('an end the phone refused is tried again on the next change', async () => {
    const { repo, store, session } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    mockNative.sync.mockImplementationOnce(async () => { throw new Error('refused'); });
    discardSession(store, session.id);
    await flush();
    const calls = mockNative.sync.mock.calls.length;
    repo.localSave('unrelated', 1);
    await flush();
    expect(mockNative.sync.mock.calls.length).toBe(calls + 1);
    expect(lastSync().state).toBeNull();
  });
  test('another account or signing out ends it', async () => {
    const a = workout();
    watchWorkoutActivity(a.repo, 'orchidEvening');
    await flush();
    const b = workout();
    watchWorkoutActivity(b.repo, 'orchidEvening');
    expect(mockNative.end).toHaveBeenCalledTimes(1);
    await flush();
    // The new account's workout shows only once the old one has ended.
    expect(mockNative.end.mock.invocationCallOrder[0]).toBeLessThan(mockNative.sync.mock.invocationCallOrder[mockNative.sync.mock.calls.length - 1]);
    expect(lastSync().attributes.sessionId).toBe(b.session.id);
    await stopWatchingWorkoutActivity();
    expect(mockNative.end).toHaveBeenCalledTimes(2);
  });
  test('an account that signs in while the last one is still ending waits for that end, so its own activity stays', async () => {
    const a = workout();
    let release: (v: string) => void = () => {};
    mockNative.sync.mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; }));
    watchWorkoutActivity(a.repo, 'orchidEvening');
    await flush();
    // A signs out with its sync still under way, and B signs in before it is done.
    stopWatchingWorkoutActivity();
    const b = workout();
    watchWorkoutActivity(b.repo, 'orchidEvening');
    await flush();
    expect(mockNative.sync).toHaveBeenCalledTimes(1);
    expect(mockNative.end).not.toHaveBeenCalled();
    release('shown');
    await flush();
    await flush();
    // A's end comes first, then B's workout shows, and nothing ends it after.
    expect(mockNative.end).toHaveBeenCalledTimes(1);
    expect(mockNative.sync).toHaveBeenCalledTimes(2);
    expect(mockNative.end.mock.invocationCallOrder[0]).toBeLessThan(mockNative.sync.mock.invocationCallOrder[1]);
    expect(lastSync().state).toMatchObject({ phase: 'lift' });
    b.store.editDraft(b.squat.id, 0, { weight: '140' });
    await flush();
    expect(mockNative.end).toHaveBeenCalledTimes(1);
    expect(lastSync().state).toMatchObject({ set: { weight: 140 } });
  });
  test('presses still queued at sign-out are saved to that account’s workout, and its rest alert is taken back', async () => {
    const { repo, store, session, squat } = workout();
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    queue([{ type: 'draft', entryId: squat.id, index: 1, weight: 145, reps: 4, sessionId: session.id, at: NOW }]);
    await stopWatchingWorkoutActivity();
    expect(mockQueue).toHaveLength(0);
    expect(store.drafts(squat.id)[1]).toMatchObject({ weight: '145', reps: '4' });
    expect(mockNative.end).toHaveBeenCalledWith('insight-reminder-rest');
    // The workout is kept.
    expect(store.active()?.id).toBe(session.id);
  });
  test('a press left from another account is never saved into the next one', async () => {
    const a = workout();
    // A press from account A that only reaches the queue once A has signed out.
    watchWorkoutActivity(a.repo, 'orchidEvening');
    await flush();
    await stopWatchingWorkoutActivity();
    queue([{ type: 'draft', entryId: a.squat.id, index: 0, weight: 999, reps: 9, sessionId: a.session.id, at: NOW }]);
    // B's workout has ids of its own, as every account's rows do.
    const b = workout(10);
    expect(b.session.id).not.toBe(a.session.id);
    watchWorkoutActivity(b.repo, 'orchidEvening');
    await flush();
    expect(b.store.drafts(b.squat.id)[0]).toMatchObject({ weight: '135', reps: '5' });
    expect(lastSync().state).toMatchObject({ phase: 'lift', set: { weight: 135, reps: 5 } });
  });
  test('signing out while a sync is under way ends it for good, and keeps the workout', async () => {
    const { repo, store, session, squat } = workout();
    let release: (v: string) => void = () => {};
    mockNative.sync.mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; }));
    watchWorkoutActivity(repo, 'orchidEvening');
    await flush();
    expect(mockNative.sync).toHaveBeenCalledTimes(1);
    // A change while the first sync is under way would start another round once it is done.
    store.editDraft(squat.id, 0, { weight: '140' });
    const ended = stopWatchingWorkoutActivity();
    await flush();
    // The end waits for the sync under way, so it is the last call the phone gets.
    expect(mockNative.end).not.toHaveBeenCalled();
    release('shown');
    await ended;
    await flush();
    expect(mockNative.sync).toHaveBeenCalledTimes(1);
    expect(mockNative.end).toHaveBeenCalledTimes(1);
    expect(mockNative.end.mock.invocationCallOrder[0]).toBeGreaterThan(mockNative.sync.mock.invocationCallOrder[0]);
    // Later changes and button presses wake nothing for the signed-out account.
    store.editDraft(squat.id, 0, { weight: '150' });
    await flush();
    expect(mockNative.sync).toHaveBeenCalledTimes(1);
    expect(mockNative.finish).not.toHaveBeenCalled();
    // The workout is still on the phone.
    expect(store.active()?.id).toBe(session.id);
    expect(store.drafts(squat.id)[0]).toMatchObject({ weight: '150' });
  });
});

test('the rest timer footnote is the design line wherever the Live Activity runs', () => {
  expect(tr(restFootKey('ios', () => true))).toBe('The timer keeps running on the Lock Screen and in the Dynamic Island, with a gentle buzz at zero.');
  expect(restFootKey('ios', () => false)).toBe('trainingRestFoot');
  expect(restFootKey('android', () => true)).toBe('trainingRestFoot');
  // This build has the native module and the phone runs iOS 17.
  expect(restFootKey('ios')).toBe('trainingRestFootLive');
});
