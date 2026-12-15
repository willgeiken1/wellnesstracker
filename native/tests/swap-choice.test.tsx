import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { router } from 'expo-router';
import { ThemeProvider } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import ExercisePickerRoute from '../src/app/training/picker';
import { actionSheet } from '../src/features/workout/action-sheet';
import { showToast } from '../src/features/shell/toast';
import { memoryRepository } from './workout-repository';

/*
 * Swapping an exercise while logging, through the route the workout opens (training/picker, mode replace). Nothing
 * logged: it swaps at once. Something logged: it asks, and the answer holds only for the sets it showed.
 */
let mockRepository: ReturnType<typeof memoryRepository>;
let mockParams: Record<string, string>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { back: jest.fn(), push: jest.fn(), canGoBack: () => true },
  useIsFocused: () => true, useLocalSearchParams: () => mockParams }));
jest.mock('../src/features/workout/action-sheet', () => ({ actionSheet: jest.fn() }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const choice = jest.mocked(actionSheet), toast = jest.mocked(showToast);
/** The swap was refused as stale: the sheet says why and closes, so the swap is asked again from what is there now. */
const toldStale = () => {
  expect(toast).toHaveBeenLastCalledWith('Workout changed. Reopen the swap.', { color: 'warning' });
  expect(toast).not.toHaveBeenCalledWith('That didn’t save. Try again.', expect.anything());
  expect(router.back).toHaveBeenCalledTimes(1);
};
beforeEach(() => jest.clearAllMocks());

function sample() {
  mockRepository = memoryRepository();
  const store = new WorkoutStore(mockRepository);
  const routine = store.saveTemplate('Legs', [{ exercise: 'Squat', target_sets: 2, target_reps: 6 }]);
  const session = store.start(routine.id);
  const old = store.entries(session.id)[0];
  mockParams = { mode: 'replace', entry: old.id };
  return { store, routine, session, old };
}
async function pick() {
  await render(<ExercisePickerRoute />, { wrapper });
  await fireEvent.changeText(screen.getByTestId('split-picker-search'), 'Leg Press');
  await fireEvent.press(screen.getAllByTestId(/^split-swap-.*Leg Press/i)[0]);
}
const answer = async (which: string) => {
  const matched = choice.mock.calls.at(-1)?.[0].actions.find(a => a.label === which);
  if (!matched) throw Error('Missing choice: ' + which);
  await act(async () => { matched.run(); });
};
function log(store: WorkoutStore, e: string, at: number) {
  store.editDraft(e, at, { weight: '70' });
  store.editDraft(e, at, { reps: '6' });
  store.toggleDone(e, at);
}

test('nothing logged: the picker swaps at once, with no question, no old effort carried and the routine untouched', async () => {
  const { store, routine, session, old } = sample();
  mockRepository.localSave(`rpe:${old.id}:0`, 6);
  await pick();
  expect(choice).not.toHaveBeenCalled();
  expect(store.entries(session.id)).toEqual([expect.objectContaining({ id: old.id, data: expect.objectContaining({ exercise: expect.stringMatching(/Leg Press/i) }) })]);
  expect(mockRepository.localGet(`rpe:${old.id}:0`)).toBeNull();
  expect(store.templateExercises(routine.id)[0].data.exercise).toBe('Squat');
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('one logged set, the second: the picker asks; Keep leaves that set, its numbers and its effort on Squat', async () => {
  const { store, routine, session, old } = sample();
  mockRepository.localSave(`rpe:${old.id}:0`, 6);
  mockRepository.localSave(`rpe:${old.id}:1`, 8);
  log(store, old.id, 1);
  const set = { ...store.sets(old.id)[0], data: { ...store.sets(old.id)[0].data } };
  await pick();
  const asked = choice.mock.calls.at(-1)![0];
  expect(asked.title).toBe('Keep your logged sets?');
  expect(asked.message).toMatch(/^You logged 1 set of Squat\. Keep it there and start .*Leg Press.* fresh, in this workout only\.$/i);
  expect(asked.cancel).toBe('Cancel');
  expect(asked.actions.map(a => [a.label, !!a.destructive])).toEqual([['Keep logged sets', false], ['Discard 1 logged set', true]]);
  // Nothing has changed while the question is up, and the sheet stays open behind it.
  expect(store.entries(session.id)).toHaveLength(1);
  expect(router.back).not.toHaveBeenCalled();
  await answer('Keep logged sets');
  const reopened = new WorkoutStore(mockRepository), [prior, replacement] = reopened.entries(session.id);
  expect(prior.id).toBe(old.id);
  expect(prior.data.exercise).toBe('Squat');
  expect(reopened.sets(prior.id)[0]).toMatchObject({ id: set.id, data: { ...set.data, position: 0 } });
  expect(mockRepository.localGet(`rpe:${old.id}:0`)).toBe(8);
  expect(mockRepository.localGet(`rpe:${old.id}:1`)).toBeNull();
  expect(replacement.id).not.toBe(old.id);
  expect(replacement.data.exercise).toMatch(/Leg Press/i);
  expect(reopened.sets(replacement.id)).toHaveLength(0);
  expect(mockRepository.localGet(`rpe:${replacement.id}:0`)).toBeUndefined();
  expect(reopened.templateExercises(routine.id)[0].data.exercise).toBe('Squat');
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('Discard removes only this exercise’s logged sets, and no others', async () => {
  const { store, routine, session, old } = sample();
  const other = store.addExercise(session.id, 'Bench Press', 2);
  log(store, old.id, 0);
  log(store, other.id, 0);
  await pick();
  await answer('Discard 1 logged set');
  expect(store.sets(old.id)).toHaveLength(0);
  expect(store.entries(session.id).find(e => e.id === old.id)!.data.exercise).toMatch(/Leg Press/i);
  expect(store.sets(other.id)).toHaveLength(1);
  expect(store.templateExercises(routine.id)[0].data.exercise).toBe('Squat');
});

test('Cancel writes nothing', async () => {
  const { store, session, old } = sample();
  log(store, old.id, 0);
  const before = mockRepository.getRevision(), sets = store.sets(old.id);
  await pick();
  // The system sheet's Cancel runs none of the actions.
  expect(mockRepository.getRevision()).toBe(before);
  expect(store.sets(old.id)).toEqual(sets);
  expect(store.entries(session.id)).toHaveLength(1);
  expect(router.back).not.toHaveBeenCalled();
});

test('a stale Discard refuses to touch a set logged after the question was asked', async () => {
  const { store, routine, session, old } = sample();
  log(store, old.id, 0);
  await pick();
  await act(async () => { log(store, old.id, 1); });
  await answer('Discard 1 logged set');
  expect(store.sets(old.id)).toHaveLength(2);
  expect(store.entries(session.id)).toHaveLength(1);
  expect(store.entries(session.id)[0].data.exercise).toBe('Squat');
  expect(store.templateExercises(routine.id)[0].data.exercise).toBe('Squat');
  toldStale();
});

test('a stale Keep refuses too: the answer covers only the sets the question showed', async () => {
  const { store, session, old } = sample();
  log(store, old.id, 0);
  await pick();
  await act(async () => { log(store, old.id, 1); });
  await answer('Keep logged sets');
  expect(store.entries(session.id)).toHaveLength(1);
  expect(store.entries(session.id)[0].data.exercise).toBe('Squat');
  expect(store.sets(old.id)).toHaveLength(2);
  toldStale();
});

test('a finished workout’s correction is unchanged: no question, the sets move with the name', async () => {
  const { store, session, old } = sample();
  log(store, old.id, 0);
  const started = Number(session.data.started_at);
  store.finish(session.id, { startedAt: started, finishedAt: started + 60_000, notes: '' }, started + 120_000);
  await pick();
  expect(choice).not.toHaveBeenCalled();
  expect(store.entries(session.id)).toHaveLength(1);
  expect(store.sets(old.id)).toHaveLength(1);
});

test('Discard clears every effort on the exercise, starts its slots blank and ends a rest timer on it', async () => {
  const { store, session, old } = sample();
  log(store, old.id, 0);
  expect(store.timer()?.entryId).toBe(old.id);
  mockRepository.localSave(`rpe:${old.id}:0`, 7);
  mockRepository.localSave(`rpe:${old.id}:1`, 8);
  // Effort left past the drafts (a slot since removed) would show again on a set added later.
  mockRepository.localSave(`rpe:${old.id}:5`, 9);
  await pick();
  await answer('Discard 1 logged set');
  const now = new WorkoutStore(mockRepository);
  expect(now.entries(session.id)).toHaveLength(1);
  expect(now.sets(old.id)).toHaveLength(0);
  expect(now.drafts(old.id)).toEqual([{ weight: '', reps: '' }, { weight: '', reps: '' }]);
  for (const i of [0, 1, 5]) expect(mockRepository.localGet(`rpe:${old.id}:${i}`) ?? null).toBeNull();
  expect(now.timer()).toBeNull();
  await act(async () => { for (let i = 0; i < 4; i++) now.addSet(old.id); });
  expect(mockRepository.localGet(`rpe:${old.id}:5`) ?? null).toBeNull();
});

test('nothing logged: effort past the drafts is cleared too, so Add set starts blank', () => {
  const { store, old } = sample();
  mockRepository.localSave(`rpe:${old.id}:3`, 9);
  store.replaceExercise(old.id, 'Leg Press', 'swap');
  expect(mockRepository.localGet(`rpe:${old.id}:3`)).toBeNull();
});

test('Keep clears effort past the kept sets, beyond the drafts too', async () => {
  const { store, old } = sample();
  log(store, old.id, 0);
  mockRepository.localSave(`rpe:${old.id}:0`, 7);
  mockRepository.localSave(`rpe:${old.id}:4`, 9);
  await pick();
  await answer('Keep logged sets');
  expect(mockRepository.localGet(`rpe:${old.id}:0`)).toBe(7);
  expect(mockRepository.localGet(`rpe:${old.id}:4`)).toBeNull();
});

describe('the workout changes while the question is up: the store refuses, and the sheet says so and closes', () => {
  test('finished', async () => {
    const { store, session, old } = sample();
    log(store, old.id, 0);
    await pick();
    const started = Number(session.data.started_at);
    await act(async () => { store.finish(session.id, { startedAt: started, finishedAt: started + 60_000, notes: '' }, started + 120_000); });
    for (const which of ['Keep logged sets', 'Discard 1 logged set']) {
      await answer(which);
      expect(store.entries(session.id)).toHaveLength(1);
      expect(store.entries(session.id)[0].data.exercise).toBe('Squat');
      expect(store.sets(old.id)).toHaveLength(1);
    }
    expect(toast).toHaveBeenLastCalledWith('Workout changed. Reopen the swap.', { color: 'warning' });
  });
  test('renamed', async () => {
    const { store, session, old } = sample();
    log(store, old.id, 0);
    await pick();
    await act(async () => { mockRepository.save('entries', { ...old.data, exercise: 'Front Squat' }, old.id); });
    await answer('Keep logged sets');
    expect(store.entries(session.id)).toHaveLength(1);
    expect(store.entries(session.id)[0].data.exercise).toBe('Front Squat');
    expect(store.sets(old.id)).toHaveLength(1);
    toldStale();
  });
  test('swapped from somewhere else', async () => {
    const { store, session, old } = sample();
    log(store, old.id, 0);
    const logged = store.sets(old.id).map(x => x.id);
    await pick();
    await act(async () => { store.replaceExercise(old.id, 'Hack Squat', 'swap', { sourceExercise: 'Squat', loggedSetIds: logged, keepLogged: false }); });
    await answer('Keep logged sets');
    expect(store.entries(session.id)).toHaveLength(1);
    expect(store.entries(session.id)[0].data.exercise).toBe('Hack Squat');
    toldStale();
  });
});

test('Keep in a superset: the group\'s slot moves to the new exercise, and the logged sets leave the group', async () => {
  const { store, session, old } = sample();
  const other = store.addExercise(session.id, 'Bench Press', 2);
  store.linkSuperset([old.id, other.id]);
  const group = store.supersetGroup(store.entries(session.id)[0]);
  log(store, old.id, 0);
  await pick();
  await answer('Keep logged sets');
  const now = new WorkoutStore(mockRepository), entries = now.entries(session.id);
  const replacement = entries.find(e => e.id !== old.id && e.id !== other.id)!;
  expect(replacement.data.exercise).toMatch(/Leg Press/i);
  expect(now.supersetGroup(replacement)).toBe(group);
  expect(now.supersetGroup(entries.find(e => e.id === other.id)!)).toBe(group);
  expect(now.supersetGroup(entries.find(e => e.id === old.id)!)).toBeNull();
  expect(now.sets(old.id)).toHaveLength(1);
});

describe('one side logged of a unilateral set counts as logged work', () => {
  function half(store: WorkoutStore, e: string, at: number) {
    store.setUnilateral(e, true);
    store.editDraft(e, at, { weight: '70', reps: '6' });
    store.toggleSide(e, at, 'left');
  }
  test('the picker asks, and Keep leaves the half set on Squat, finished later as a row with that side only', async () => {
    const { store, routine, session, old } = sample();
    half(store, old.id, 1);
    mockRepository.localSave(`rpe:${old.id}:1`, 8);
    await pick();
    const asked = choice.mock.calls.at(-1)![0];
    expect(asked.message).toMatch(/^You logged 1 set of Squat\./);
    expect(asked.actions.map(a => a.label)).toEqual(['Keep logged sets', 'Discard 1 logged set']);
    await answer('Keep logged sets');
    const now = new WorkoutStore(mockRepository), [prior, replacement] = now.entries(session.id);
    expect(prior.id).toBe(old.id);
    expect(prior.data.exercise).toBe('Squat');
    expect(now.drafts(old.id)).toEqual([expect.objectContaining({ weight: '70', reps: '6', half: 'left' })]);
    expect(now.drafts(old.id)[0].setId).toBeUndefined();
    expect(now.hasLogged(old.id)).toBe(true);
    expect(now.isUnilateral(old.id)).toBe(true);
    expect(mockRepository.localGet(`rpe:${old.id}:0`)).toBe(8);
    expect(replacement.data.exercise).toMatch(/Leg Press/i);
    expect(now.drafts(replacement.id)).toEqual([{ weight: '', reps: '' }]);
    expect(now.templateExercises(routine.id)[0].data.exercise).toBe('Squat');
    const started = Number(session.data.started_at);
    now.finish(session.id, { startedAt: started, finishedAt: started + 60_000, notes: '' }, started + 120_000);
    expect(now.sets(old.id)).toEqual([expect.objectContaining({ data: expect.objectContaining({ position: 0, left_reps: 6 }) })]);
  });
  test('Discard throws the half set away and starts the exercise blank', async () => {
    const { store, session, old } = sample();
    half(store, old.id, 0);
    await pick();
    await answer('Discard 1 logged set');
    const now = new WorkoutStore(mockRepository);
    expect(now.entries(session.id)).toHaveLength(1);
    expect(now.entries(session.id)[0].data.exercise).toMatch(/Leg Press/i);
    expect(now.drafts(old.id)).toEqual([{ weight: '', reps: '' }, { weight: '', reps: '' }]);
    expect(now.hasLogged(old.id)).toBe(false);
    expect(now.timer()).toBeNull();
  });
  test('a full set and a half set are both counted and both kept', async () => {
    const { store, session, old } = sample();
    half(store, old.id, 1);
    store.editDraft(old.id, 0, { weight: '70', reps: '6', rightWeight: '70', rightReps: '6' });
    store.toggleSide(old.id, 0, 'left');
    store.toggleSide(old.id, 0, 'right');
    await pick();
    expect(choice.mock.calls.at(-1)![0].actions.map(a => a.label)).toEqual(['Keep logged sets', 'Discard 2 logged sets']);
    await answer('Keep logged sets');
    const now = new WorkoutStore(mockRepository);
    expect(now.entries(session.id)).toHaveLength(2);
    expect(now.sets(old.id)).toHaveLength(1);
    expect(now.drafts(old.id).map(d => d.half)).toEqual([undefined, 'left']);
  });
  test('a half set logged while the question is up makes the answer stale', async () => {
    const { store, session, old } = sample();
    log(store, old.id, 0);
    await pick();
    await act(async () => { half(store, old.id, 1); });
    await answer('Discard 1 logged set');
    expect(store.entries(session.id)[0].data.exercise).toBe('Squat');
    expect(store.drafts(old.id)[1].half).toBe('left');
    toldStale();
  });
  test('a swap with no question (the logger\'s own picker) keeps a half set on the old exercise too', () => {
    const { store, session, old } = sample();
    half(store, old.id, 0);
    const r = store.replaceExercise(old.id, 'Leg Press', 'swap');
    expect(r.id).not.toBe(old.id);
    expect(store.entries(session.id).map(e => e.data.exercise)).toEqual(['Squat', 'Leg Press']);
    expect(store.drafts(old.id)).toEqual([expect.objectContaining({ half: 'left', weight: '70', reps: '6' })]);
  });
});
