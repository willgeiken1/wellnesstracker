import { limbOf, sideKey } from '../src/core/workout/sides';
import { toKg } from '../src/core/workout/rules';
import { fromWire, pushRow } from '../src/data/rows';
import type { Row } from '../src/data/rows';
import { WorkoutStore, halfRestId } from '../src/data/workout/store';
import { applyActivityEvents, workoutActivityState } from '../src/features/workout/live-activity';
import { addWarmups, checkSet, checkSide, exerciseDetails, hasWork, limbFor, loggerView, sideName } from '../src/features/workout/logger/model';
import { nextField } from '../src/features/workout/logger/keypad';
import { sessionResult } from '../src/features/workout/screens/model';
import { TrainingData } from '../src/features/workout/training-data';
import { lifetime } from '../src/features/progress/records';
import { entryVolume } from '../src/features/workout/volume';
import { memoryRepository } from './workout-repository';

const NOW = 1_800_000_000_000;
// Workouts can't start in the future, so the clock stands a few days after the made-up workouts.
beforeEach(() => { jest.useFakeTimers({ now: NOW + 5 * 86_400_000, doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] }); });
afterEach(() => { jest.useRealTimers(); });

/** A workout with a unilateral hammer curl of two sets (the arm) and a bilateral squat. */
function workout() {
  const repo = memoryRepository(), store = new WorkoutStore(repo);
  const session = store.start(undefined, NOW - 600_000);
  const curl = store.addExercise(session.id, 'Hammer Curl', 2), squat = store.addExercise(session.id, 'Squat', 1);
  store.setUnilateral(curl.id, true);
  const row = () => store.repo.get('sessions', session.id)!;
  const view = () => loggerView(store, row());
  const curlView = () => view().exercises.find(e => e.entry.id === curl.id)!;
  return { repo, store, session, curl, squat, row, view, curlView };
}

describe('the side names', () => {
  test('an arm for upper body, a leg for lower body, plain Left and Right when unclear', () => {
    expect(limbOf('biceps')).toBe('arm');
    expect(limbOf('chest')).toBe('arm');
    expect(limbOf('quads')).toBe('leg');
    expect(limbOf('glutes')).toBe('leg');
    expect(limbOf('abs')).toBeNull();
    expect(limbOf(undefined)).toBeNull();
    expect(sideKey('left', 'arm')).toBe('sideLeftArm');
    const store = new WorkoutStore(memoryRepository());
    expect(sideName('left', limbFor(store, 'Hammer Curl'))).toBe('Left arm');
    expect(sideName('right', limbFor(store, 'Hammer Curl'))).toBe('Right arm');
    expect(sideName('left', limbFor(store, 'Dumbbell Walking Lunge'))).toBe('Left leg');
    expect(sideName('right', limbFor(store, 'Bulgarian Split Squat'))).toBe('Right leg');
    // A custom exercise without a library entry has no limb.
    expect(sideName('left', limbFor(store, 'My odd carry'))).toBe('Left');
    expect(sideName('right', limbFor(store, 'My odd carry'))).toBe('Right');
  });
  test('the logger view carries the limb', () => {
    expect(workout().curlView()).toMatchObject({ unilateral: true, limb: 'arm' });
  });
});

describe('logging each side', () => {
  test('one side is logged on its own: kept on the phone, the set still to finish', () => {
    const { store, curl, curlView, view } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    expect(checkSide(store, curlView(), curlView().sets[0], 'left', NOW)).toBe('done');
    const s = curlView().sets[0];
    expect(s).toMatchObject({ left: true, right: false, done: false, side: 'right' });
    // No row yet: the set is written once both sides are in.
    expect(store.sets(curl.id)).toHaveLength(0);
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left' });
    expect(view().current).toEqual({ entryId: curl.id, index: 0 });
    // The half counts in the volume, not in the sets done.
    expect(view()).toMatchObject({ done: 0, volume: 350 });
  });
  test('a workout with only one side logged can still be finished: it has work to save', () => {
    const { store, curl, curlView, view } = workout();
    expect(hasWork(view())).toBe(false);
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    expect(view().done).toBe(0);
    expect(hasWork(view())).toBe(true);
  });
  test('the right side fills from its own hints and finishes the set, saved as both sides', () => {
    const { store, curl, curlView, view } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    store.editDraft(curl.id, 0, { rightReps: '8' });
    expect(checkSide(store, curlView(), curlView().sets[0], 'right', NOW + 60_000)).toBe('done');
    const [row] = store.sets(curl.id);
    expect(row.data).toMatchObject({ left_reps: 10, right_reps: 8, reps: 8, left_entered_value: 35, right_entered_value: 35 });
    expect(curlView().sets[0]).toMatchObject({ done: true, left: true, right: true, side: null });
    expect(store.drafts(curl.id)[0].half).toBeUndefined();
    expect(view()).toMatchObject({ done: 1, volume: 35 * 10 + 35 * 8 });
  });
  test('either side can go first, and unlogging one side keeps the other', () => {
    const { store, curl, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '30', reps: '12', rightWeight: '35', rightReps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'right', NOW);
    expect(curlView().sets[0]).toMatchObject({ left: false, right: true, side: 'left' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    expect(store.sets(curl.id)).toHaveLength(1);
    // Unlog the left: the set's row goes, the right side stays logged on the phone.
    expect(checkSide(store, curlView(), curlView().sets[0], 'left', NOW)).toBe('undone');
    expect(store.sets(curl.id)).toHaveLength(0);
    expect(curlView().sets[0]).toMatchObject({ left: false, right: true });
    checkSide(store, curlView(), curlView().sets[0], 'right', NOW);
    expect(curlView().sets[0]).toMatchObject({ left: false, right: false, done: false });
  });
  test('each side starts the same rest as a set; in a superset the rest waits for the round', () => {
    const { store, curl, squat, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    expect(store.timer()).toMatchObject({ setId: halfRestId(curl.id, 0), endAt: NOW + store.rest('Hammer Curl').seconds * 1000 });
    checkSide(store, curlView(), curlView().sets[0], 'right', NOW + 90_000);
    expect(store.timer()).toMatchObject({ setId: store.sets(curl.id)[0].id, endAt: NOW + 90_000 + store.rest('Hammer Curl').seconds * 1000 });
    // Unlogging the side whose rest is running stops it.
    store.linkSuperset([curl.id, squat.id]);
    store.editDraft(curl.id, 1, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[1], 'left', NOW + 200_000);
    expect(store.timer()).toBeNull();
  });
  test('a whole-set check logs both sides at once, as before', () => {
    const { store, curl, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    expect(checkSet(store, curlView(), curlView().sets[0], NOW)).toBe('done');
    expect(store.sets(curl.id)[0].data).toMatchObject({ left_reps: 10, right_reps: 10 });
    // And on a half set it adds the other side.
    store.editDraft(curl.id, 1, { weight: '35', reps: '9' });
    checkSide(store, curlView(), curlView().sets[1], 'left', NOW);
    expect(checkSet(store, curlView(), curlView().sets[1], NOW)).toBe('done');
    expect(store.sets(curl.id)).toHaveLength(2);
  });
  test('unilateral can only change before anything is logged, a side included', () => {
    const { store, curl, curlView } = workout();
    expect(store.hasLogged(curl.id)).toBe(false);
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    expect(store.hasLogged(curl.id)).toBe(true);
  });
  test('the number pad ends each side at its reps, as a set', () => {
    const { curlView } = workout();
    const e = curlView();
    expect(nextField(e, 'weight')).toBe('reps');
    expect(nextField(e, 'reps')).toBeNull();
    expect(nextField(e, 'rightWeight')).toBe('rightReps');
    expect(nextField(e, 'rightReps')).toBeNull();
  });
});

describe('finishing and history', () => {
  test('a side logged alone is kept when the workout finishes, as a row with only that side', () => {
    const { store, curl, session, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    store.editDraft(curl.id, 1, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[1], 'left', NOW);
    checkSide(store, curlView(), curlView().sets[1], 'right', NOW);
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW + 1000);
    const rows = store.sets(curl.id);
    expect(rows).toHaveLength(2);
    const half = rows.find(r => Number(r.data.position) === 0)!;
    expect(half.data).toMatchObject({ left_reps: 10, right_reps: null, right_weight_kg: null, reps: 10 });
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left', weight: '35', reps: '10' });
    // Volume counts each side that was logged: one side, then two.
    expect(store.summary(session.id)).toMatchObject({ count: 2, volume: 35 * 10 + 35 * 10 * 2 });
    expect(entryVolume(store, curl)).toBeCloseTo(toKg(35, 'lb') * 30);
  });
  test("a logged side's numbers can't be cleared, as a logged set's can't, and finishing never drops a side quietly", () => {
    const { repo, store, curl, session, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    expect(() => store.editDraft(curl.id, 0, { weight: '' })).toThrow();
    expect(() => store.editDraft(curl.id, 0, { reps: '' })).toThrow();
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left', weight: '35', reps: '10' });
    // The side not yet logged is free to edit.
    store.editDraft(curl.id, 0, { rightWeight: '30' });
    store.editDraft(curl.id, 0, { rightWeight: '' });
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left', rightWeight: '' });
    // A half whose numbers no longer read (saved by an older build) stops the finish with an error, keeping the side.
    repo.localSave(`draft:${curl.id}`, store.drafts(curl.id).map((d, i) => i === 0 ? { ...d, weight: '' } : d));
    expect(() => store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW + 1000)).toThrow();
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left', reps: '10' });
    expect(repo.get('sessions', session.id)!.data.finished_at).toBeNull();
  });
  test('history lists each side by its name, and the volume, records and lifetime totals count both', () => {
    const { repo, store, curl, session, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10', rightWeight: '40', rightReps: '8' });
    checkSide(store, curlView(), curlView().sets[0], 'left', NOW);
    checkSide(store, curlView(), curlView().sets[0], 'right', NOW);
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW + 1000);
    const res = sessionResult(new TrainingData(repo, NOW + 1000), session.id)!;
    const ex = res.exercises.find(x => x.name === 'Hammer Curl')!;
    expect(ex.limb).toBe('arm');
    expect(ex.sets[0].sides).toEqual([{ side: 'left', w: 35, r: 10 }, { side: 'right', w: 40, r: 8 }]);
    // The best set is the weaker side by estimated 1RM; the volume is both sides.
    expect(ex.sets[0]).toMatchObject({ w: 35, r: 10 });
    expect(ex.volume).toBeCloseTo(35 * 10 + 40 * 8);
    expect(lifetime(store)).toMatchObject({ sets: 1, volume: 35 * 10 + 40 * 8 });
  });
  test('a record is judged by the weaker side once both sides are in, and last time hints follow each side', () => {
    const { repo, store, curl, session, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10', rightWeight: '40', rightReps: '8' });
    checkSet(store, curlView(), curlView().sets[0], NOW);
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW - 1000, notes: '' }, NOW);
    // The next workout with the same exercise.
    const next = store.start(undefined, NOW + 86_400_000);
    const again = store.addExercise(next.id, 'Hammer Curl', 1);
    store.setUnilateral(again.id, true);
    const e = () => loggerView(store, repo.get('sessions', next.id)!).exercises[0];
    expect(e().sets[0]).toMatchObject({ lastW: 35, lastR: 10, lastRW: 40, lastRR: 8, rightRepsHint: '8' });
    // A heavier left side alone is no record while its right side is still to log.
    store.editDraft(again.id, 0, { weight: '50', reps: '10' });
    checkSide(store, e(), e().sets[0], 'left', NOW + 86_400_000);
    expect(e().sets[0].pr).toBe(false);
    expect(e().best).toBeNull();
    store.editDraft(again.id, 0, { rightWeight: '40' });
    checkSide(store, e(), e().sets[0], 'right', NOW + 86_400_000);
    // Both in: the weaker side, 40 × 8 (est. 50.7), beats last time's weaker side, 35 × 10 (est. 46.7).
    expect(e().best).toMatchObject({ w: 40, r: 8 });
    expect(e().sets[0].pr).toBe(true);
    expect(exerciseDetails(store, repo.get('sessions', next.id)!, e()).e1rm).toBeCloseTo(40 * (1 + 8 / 30));
  });
});

describe('warm-ups', () => {
  test('auto warm-ups ramp both sides the same, and logging the right side first saves the ramp', () => {
    const { repo, store, curl, session, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '40', reps: '10' });
    checkSet(store, curlView(), curlView().sets[0], NOW);
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW - 1000, notes: '' }, NOW);
    // The next workout adds warm-ups that last time did not have.
    const next = store.start(undefined, NOW + 86_400_000);
    const again = store.addExercise(next.id, 'Hammer Curl', 1);
    store.setUnilateral(again.id, true);
    addWarmups(store, again.id, 2);
    const e = () => loggerView(store, repo.get('sessions', next.id)!).exercises[0];
    const [w1, w2, work] = e().sets;
    expect(work.warm).toBe(false);
    expect(work.rightWeightHint).toBe(work.weightHint);
    for (const w of [w1, w2]) {
      expect(w.warm).toBe(true);
      expect(Number(w.weightHint)).toBeLessThan(Number(work.weightHint));
      expect([w.rightWeightHint, w.rightRepsHint]).toEqual([w.weightHint, w.repsHint]);
    }
    expect(checkSide(store, e(), e().sets[0], 'right', NOW + 86_400_000)).toBe('done');
    expect(store.drafts(again.id)[0]).toMatchObject({ half: 'right', rightWeight: w1.weightHint, rightReps: w1.repsHint });
    // A value typed on the left side still leads the right side's hint.
    store.editDraft(again.id, 1, { weight: '25' });
    expect(e().sets[1]).toMatchObject({ weightHint: w2.weightHint, rightWeightHint: '25', rightRepsHint: w2.repsHint });
  });
});

describe('older data', () => {
  test('a workout saved before sides reads unchanged: both sides on every set, nothing half', () => {
    const repo = memoryRepository(), store = new WorkoutStore(repo);
    const session = store.start(undefined, NOW - 600_000);
    const curl = store.addExercise(session.id, 'Hammer Curl', 1), squat = store.addExercise(session.id, 'Squat', 1);
    // Rows as earlier builds wrote them: a bilateral set, and a one-side-at-a-time set with both sides.
    repo.save('sets', { entry_id: squat.id, position: 0, weight_kg: 100, reps: 5, entered_value: 100, entered_unit: 'kg' });
    repo.save('sets', { entry_id: curl.id, position: 0, weight_kg: toKg(35, 'lb'), reps: 9, entered_value: 35, entered_unit: 'lb',
      left_weight_kg: toKg(35, 'lb'), left_reps: 10, left_entered_value: 35, left_entered_unit: 'lb',
      right_weight_kg: toKg(35, 'lb'), right_reps: 9, right_entered_value: 35, right_entered_unit: 'lb' });
    repo.localSave(`draft:${curl.id}`, undefined);
    repo.localSave(`draft:${squat.id}`, undefined);
    expect(store.isUnilateral(curl.id)).toBe(true);
    expect(store.isUnilateral(squat.id)).toBe(false);
    expect(store.drafts(curl.id)[0]).toMatchObject({ weight: '35', reps: '10', rightWeight: '35', rightReps: '9' });
    expect(store.drafts(curl.id)[0].half).toBeUndefined();
    expect(store.drafts(squat.id)[0].half).toBeUndefined();
    const view = loggerView(store, repo.get('sessions', session.id)!);
    expect(view.exercises[0].sets[0]).toMatchObject({ done: true, left: true, right: true });
    expect(view.exercises[1].sets[0]).toMatchObject({ done: true, left: true, right: true });
    expect(view.done).toBe(2);
  });
});

describe('sync', () => {
  test('a row with one side crosses the sync boundary in the same columns and reads back as a half set', () => {
    const { store, curl, session, curlView } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10', rightWeight: '35', rightReps: '10' });
    checkSide(store, curlView(), curlView().sets[0], 'right', NOW);
    store.finish(session.id, { startedAt: NOW - 600_000, finishedAt: NOW, notes: '' }, NOW + 1000);
    const local = store.sets(curl.id)[0];
    const id = '11111111-1111-4111-8111-111111111111', device = '22222222-2222-4222-8222-222222222222';
    const row: Row = { table: 'sets', owner_id: 'owner', id, updated_at: 1, deleted_at: null, device_id: device, data: { ...local.data, entry_id: curl.id } };
    const pushed = pushRow(row);
    const pulled = fromWire('sets', { ...pushed.data, owner_id: 'owner', id, updated_at: 1, deleted_at: null, device_id: device, server_seq: '7' }).row;
    expect(pulled.data).toMatchObject({ left_reps: null, left_weight_kg: null, right_reps: 10, reps: 10 });
    // On another phone: the pulled row and no local drafts.
    const repo2 = memoryRepository(), store2 = new WorkoutStore(repo2);
    const s2 = repo2.save('sessions', { ...store.repo.get('sessions', session.id)!.data }, session.id);
    repo2.save('entries', { ...store.repo.get('entries', curl.id)!.data, session_id: s2.id }, curl.id);
    repo2.save('sets', pulled.data, id);
    expect(store2.isUnilateral(curl.id)).toBe(true);
    expect(store2.drafts(curl.id)[0]).toMatchObject({ setId: id, half: 'right', rightWeight: '35', rightReps: '10' });
  });
});

describe('Live Activity', () => {
  test('a unilateral set is a set per side, named by its side; each press logs that side', () => {
    const { store, curl, row } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    const state = () => workoutActivityState(store, row(), 'orchidEvening', NOW);
    const sets = [state().set!, ...state().plan];
    const curlSets = sets.filter(s => s.entryId.startsWith(curl.id));
    expect(curlSets.map(s => [s.entryId, s.index, s.name])).toEqual([
      [`${curl.id}|left`, 0, 'Hammer curl · Left arm'], [`${curl.id}|right`, 0, 'Hammer curl · Right arm'],
      [`${curl.id}|left`, 1, 'Hammer curl · Left arm'], [`${curl.id}|right`, 1, 'Hammer curl · Right arm'],
    ]);
    // A side is sent on its own, so the widget never doubles its weight; the side that leaves the other to log is half a
    // pair, so the widget counts the set once, when its second side is logged.
    expect(curlSets.every(s => s.uni === undefined)).toBe(true);
    expect(curlSets.map(s => s.half)).toEqual([true, undefined, true, undefined]);
    // The first side rests like a set, the second as the set does.
    expect(curlSets[0].rest).toBe(store.rest('Hammer Curl').seconds);
    expect(curlSets[0]).toMatchObject({ weight: 35, reps: 10 });
    const sessionId = String(row().id);
    applyActivityEvents(store, [{ type: 'log', entryId: `${curl.id}|left`, index: 0, weight: 35, reps: 10, sessionId, at: NOW }]);
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left' });
    expect(store.sets(curl.id)).toHaveLength(0);
    expect(store.timer()).toMatchObject({ setId: halfRestId(curl.id, 0) });
    // The left side is no longer offered; the right is next.
    expect(state().set).toMatchObject({ entryId: `${curl.id}|right`, index: 0 });
    // A second press for the same side changes nothing.
    applyActivityEvents(store, [{ type: 'log', entryId: `${curl.id}|left`, index: 0, weight: 35, reps: 10, sessionId, at: NOW }]);
    expect(store.drafts(curl.id)[0]).toMatchObject({ half: 'left' });
    // The right side's press, with weight and reps changed on the card, goes to the right side's own fields.
    applyActivityEvents(store, [{ type: 'draft', entryId: `${curl.id}|right`, index: 0, weight: 30, reps: 9, sessionId, at: NOW + 1000 }]);
    expect(store.drafts(curl.id)[0]).toMatchObject({ weight: '35', reps: '10', rightWeight: '30', rightReps: '9' });
    applyActivityEvents(store, [{ type: 'log', entryId: `${curl.id}|right`, index: 0, weight: 30, reps: 9, sessionId, at: NOW + 90_000 }]);
    expect(store.sets(curl.id)[0].data).toMatchObject({ left_reps: 10, right_reps: 9 });
    // The Lock Screen counts the pair as one set, as the widget does when it logs both sides itself.
    expect(state()).toMatchObject({ sets: 1 });
    expect(state().set).toMatchObject({ entryId: `${curl.id}|left`, index: 1 });
  });
  test("the set count counts a pair once, as the widget does, so both sides logged on the Lock Screen never change the count", () => {
    const { store, curl, squat, row } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    const state = () => workoutActivityState(store, row(), 'orchidEvening', NOW);
    const before = state();
    // The widget logs each side item with a set number on its own, adding one to its count for each that isn't half a
    // pair (ContentState.apply), so the two sides add one.
    const items = [before.set!, ...before.plan].filter(s => s.entryId.startsWith(curl.id) && s.index === 0);
    expect(items.every(s => s.num > 0)).toBe(true);
    expect(items.map(s => s.half)).toEqual([true, undefined]);
    const widget = before.sets + items.filter(s => !s.half).length;
    expect(widget).toBe(before.sets + 1);
    const sessionId = String(row().id);
    applyActivityEvents(store, items.map((s, k) => ({ type: 'log' as const, entryId: s.entryId, index: 0, weight: s.weight, reps: s.reps, sessionId, at: NOW + k })));
    expect(store.sets(curl.id)).toHaveLength(1);
    expect(state().sets).toBe(widget);
    // One side alone counts nothing yet, a bilateral set one, and the total counts in the same units.
    store.editDraft(curl.id, 1, { weight: '35', reps: '10' });
    applyActivityEvents(store, [{ type: 'log', entryId: `${curl.id}|left`, index: 1, weight: 35, reps: 10, sessionId, at: NOW + 10 }]);
    expect(state().sets).toBe(widget);
    // The other side left alone is no longer half a pair: logging it finishes the set.
    expect(state().set).toMatchObject({ entryId: `${curl.id}|right`, index: 1 });
    expect(state().set!.half).toBeUndefined();
    store.editDraft(squat.id, 0, { weight: '225', reps: '5' });
    applyActivityEvents(store, [{ type: 'log', entryId: squat.id, index: 0, weight: 225, reps: 5, sessionId, at: NOW + 20 }]);
    expect(state()).toMatchObject({ sets: widget + 1, total: 2 + 1 });
  });
  test('a press from a build without sides logs the whole set', () => {
    const { store, curl, row } = workout();
    store.editDraft(curl.id, 0, { weight: '35', reps: '10' });
    applyActivityEvents(store, [{ type: 'log', entryId: curl.id, index: 0, weight: 35, reps: 10, sessionId: String(row().id), at: NOW }]);
    expect(store.sets(curl.id)[0].data).toMatchObject({ left_reps: 10, right_reps: 10 });
  });
});
