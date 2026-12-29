import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { ActionSheetIOS, Alert, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { ThemeProvider } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import { TrainingLogger } from '../src/features/workout/logger/screen';
import { barLine } from '../src/features/workout/logger/details';
import { addWarmups, barFor, checkSet, deleteSet, discardSession, exerciseDetails, exLabel, exMuscles, loggerView, plateText, removeExercise, rpeKey, stepWeight } from '../src/features/workout/logger/model';
import { DEFAULT_PREFS, SETTINGS_PREFS_KEY, withPref } from '../src/features/settings/prefs';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }, useIsFocused: () => true, useLocalSearchParams: () => ({}) }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), notificationAsync: jest.fn(), ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;

/** Made-up sample: last week's squat at 225 × 5 with RPE 8, then today's workout with squat and a lunge. */
function sample() {
  mockRepository = memoryRepository();
  const store = new WorkoutStore(mockRepository);
  const past = store.start(undefined, Date.now() - 7 * 86_400_000);
  const old = store.addExercise(past.id, 'Squat', 2);
  for (const i of [0, 1]) { store.editDraft(old.id, i, { weight: '225', reps: '5' }); store.toggleDone(old.id, i); mockRepository.localSave(rpeKey(old.id, i), 8); }
  store.finish(past.id, { startedAt: Date.now() - 7 * 86_400_000, finishedAt: Date.now() - 7 * 86_400_000 + 3_600_000, notes: '' });
  const session = store.start();
  const squat = store.addExercise(session.id, 'Squat', 2), lunge = store.addExercise(session.id, 'Dumbbell Walking Lunge', 2);
  return { store, session, squat, lunge };
}

describe('logger model', () => {
  test('warm-ups put ahead of the working sets move each RPE with its own set', () => {
    const { store, squat } = sample();
    mockRepository.localSave(rpeKey(squat.id, 0), 8);
    addWarmups(store, squat.id, 2);
    expect(store.drafts(squat.id).length).toBe(4);
    expect(mockRepository.localGet(rpeKey(squat.id, 0))).toBeNull();
    expect(mockRepository.localGet(rpeKey(squat.id, 2))).toBe(8);
    // Adding warm-ups a second time changes nothing, ratings included.
    addWarmups(store, squat.id, 2);
    expect(mockRepository.localGet(rpeKey(squat.id, 2))).toBe(8);
  });
  test("a one-side set counts by its weaker side in today's details, as earlier workouts do", () => {
    const { store, session, squat } = sample();
    store.setUnilateral(squat.id, true);
    store.editDraft(squat.id, 0, { weight: '225', reps: '5', rightWeight: '185', rightReps: '5' });
    store.toggleDone(squat.id, 0);
    const e = loggerView(store, session).exercises.find(x => x.entry.id === squat.id)!;
    const d = exerciseDetails(store, session, e);
    const today = d.trend.find(t => t.today)!, before = d.trend.filter(t => !t.today).at(-1)!;
    expect(today.v).toBeLessThan(before.v);
  });
  test("the details bar shows today's best set once it beats the best before today, as in the design", () => {
    const { store, session, squat } = sample();
    const line = () => {
      const e = loggerView(store, session).exercises.find(x => x.entry.id === squat.id)!;
      return barLine(exerciseDetails(store, session, e), e);
    };
    // Nothing logged today: the best before.
    expect(line()).toBe('Best 225 × 5 · est. 1-rep max 263');
    // A lighter set today leaves the best before in place.
    store.editDraft(squat.id, 0, { weight: '185', reps: '5' }); store.toggleDone(squat.id, 0);
    expect(line()).toBe('Best 225 × 5 · est. 1-rep max 263');
    // A set that beats it is today's line.
    store.editDraft(squat.id, 1, { weight: '235', reps: '5' }); store.toggleDone(squat.id, 1);
    expect(line()).toBe('Today 235 × 5 · est. 1-rep max 274');
  });
  test('library names read in sentence case and muscles name the main groups', () => {
    expect(exLabel('Romanian Deadlift')).toBe('Romanian deadlift');
    expect(exLabel('My Odd Lift')).toBe('My Odd Lift');
    expect(exMuscles('Squat')).toMatch(/^Quads/);
  });
  test('plates and the focus steppers follow the mockup', () => {
    expect(plateText(225, 'lb')).toBe('2 × 45 each side, 45 lb bar');
    expect(plateText(45, 'lb')).toBe('Just the 45 lb bar');
  });
  test('plates use the bar chosen in Settings unless the exercise has its own', () => {
    const { store } = sample();
    expect(barFor(store, 'Squat', 'lb')).toBe(45);
    mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'work.bar', '35'));
    expect(barFor(store, 'Squat', 'lb')).toBe(35);
    expect(plateText(135, 'lb', barFor(store, 'Squat', 'lb'))).toContain('35 lb bar');
    store.preferences().saveMachine('Squat', { text: '', bar_weight: 25 }, 'lb');
    expect(barFor(store, 'Squat', 'lb')).toBe(25);
    expect(stepWeight(100, 'lb', 1)).toBe(105);
    expect(stepWeight(50, 'lb', -1)).toBe(47.5);
    expect(stepWeight(40, 'kg', 1)).toBe(41.25);
  });
  test('checking a blank set logs the suggested numbers and last time’s RPE, and counts it', () => {
    const { store, session, squat } = sample();
    let view = loggerView(store, session);
    const e = view.exercises[0], s = e.sets[0];
    expect([s.weightHint, s.repsHint, s.lastRpe]).toEqual(['230', '5', 8]); // last time went well, so the hint moves up one step
    expect(view.current).toEqual({ entryId: squat.id, index: 0 });
    expect(checkSet(store, e, s)).toBe('done');
    expect(store.sets(squat.id)).toHaveLength(1);
    expect(store.repo.localGet(rpeKey(squat.id, 0))).toBe(8);
    view = loggerView(store, session);
    expect([view.done, view.total, view.volume]).toEqual([1, 4, 1150]);
    expect(view.exercises[0].best).toEqual({ w: 230, r: 5, rpe: 8 });
    expect(checkSet(store, view.exercises[0], view.exercises[0].sets[0])).toBe('undone');
    expect(store.sets(squat.id)).toHaveLength(0);
  });
  test('a heavier set than any before is the PR', () => {
    const { store, session, squat } = sample();
    store.editDraft(squat.id, 0, { weight: '235', reps: '5' });
    const e = loggerView(store, session).exercises[0];
    checkSet(store, e, e.sets[0]);
    expect(loggerView(store, session).exercises[0].sets[0].pr).toBe(true);
  });
  test("an earlier warm-up never hides a working set's record", () => {
    mockRepository = memoryRepository();
    const store = new WorkoutStore(mockRepository);
    const past = store.start(undefined, Date.now() - 7 * 86_400_000), old = store.addExercise(past.id, 'Squat', 2);
    store.editDraft(old.id, 0, { weight: '60', reps: '20', tag: 'warmup' }); store.toggleDone(old.id, 0);
    store.editDraft(old.id, 1, { weight: '75', reps: '5' }); store.toggleDone(old.id, 1);
    store.finish(past.id, { startedAt: Date.now() - 7 * 86_400_000, finishedAt: Date.now() - 7 * 86_400_000 + 3_600_000, notes: '' });
    const now = store.start(), sq = store.addExercise(now.id, 'Squat', 1);
    store.editDraft(sq.id, 0, { weight: '80', reps: '5' });
    const e = loggerView(store, now).exercises[0];
    checkSet(store, e, e.sets[0]);
    expect(loggerView(store, now).exercises[0].sets[0].pr).toBe(true);
  });
  test('a one-side set is a record only when its weaker side beats the best before', () => {
    mockRepository = memoryRepository();
    const store = new WorkoutStore(mockRepository);
    const log = (start: number | undefined, left: string, right: string) => {
      const s = store.start(undefined, start), e = store.addExercise(s.id, 'Bulgarian Split Squat', 1);
      store.setUnilateral(e.id, true);
      store.editDraft(e.id, 0, { weight: left, reps: '10', rightWeight: right, rightReps: '10' });
      return { s, e };
    };
    const past = log(Date.now() - 7 * 86_400_000, '55', '45');
    store.toggleDone(past.e.id, 0);
    store.finish(past.s.id, { startedAt: Date.now() - 7 * 86_400_000, finishedAt: Date.now() - 7 * 86_400_000 + 3_600_000, notes: '' });
    const now = log(undefined, '55', '45');
    const e = loggerView(store, now.s).exercises[0];
    checkSet(store, e, e.sets[0]);
    const view = loggerView(store, now.s).exercises[0];
    expect(view.sets[0].pr).toBe(false);
    expect(view.best).toMatchObject({ w: 45, r: 10 });
    store.editDraft(now.e.id, 0, { rightWeight: '50' });
    expect(loggerView(store, now.s).exercises[0].sets[0].pr).toBe(true);
  });
  test('a set without numbers or history is not checked off', () => {
    const { store, session } = sample();
    const e = loggerView(store, session).exercises[1];
    expect(checkSet(store, e, e.sets[0])).toBe('invalid');
    expect(store.sets(e.entry.id)).toHaveLength(0);
  });
  test('Undo puts back a deleted set and a removed exercise', () => {
    const { store, session, squat } = sample();
    const e = loggerView(store, session).exercises[0];
    checkSet(store, e, e.sets[0]);
    const undoSet = deleteSet(store, squat.id, 0);
    expect(store.sets(squat.id)).toHaveLength(0);
    undoSet();
    expect(store.sets(squat.id)).toHaveLength(1);
    expect(store.repo.localGet(rpeKey(squat.id, 0))).toBe(8);
    const undoExercise = removeExercise(store, squat.id);
    expect(store.entries(session.id)).toHaveLength(1);
    undoExercise();
    expect(store.entries(session.id)).toHaveLength(2);
    expect(store.sets(squat.id)).toHaveLength(1);
  });
  test('Undo after removing one of a superset of two puts the superset back', () => {
    const { store, session, squat, lunge } = sample();
    store.linkSuperset([squat.id, lunge.id]);
    const group = store.supersetGroup(store.repo.get('entries', squat.id)!);
    const undo = removeExercise(store, lunge.id);
    expect(store.supersetGroup(store.repo.get('entries', squat.id)!)).toBeNull();
    undo();
    expect(store.entries(session.id).map(e => store.supersetGroup(e))).toEqual([group, group]);
  });
  test('discarding removes the session, its exercises and sets', () => {
    const { store, session, squat } = sample();
    const e = loggerView(store, session).exercises[0];
    checkSet(store, e, e.sets[0]);
    discardSession(store, session.id);
    expect(store.active()).toBeUndefined();
    expect(store.sets(squat.id)).toHaveLength(0);
    expect(store.history()).toHaveLength(1);
  });
});

/** Tap a weight or reps box, then type digits on the number pad. */
async function typeIn(label: string, digits: string) {
  await fireEvent.press(screen.getByLabelText(label));
  const pad = within(screen.getByTestId('number-pad'));
  for (const d of digits) await fireEvent.press(pad.getByRole('button', { name: d }));
}
const padKey = (name: string) => within(screen.getByTestId('number-pad')).getByRole('button', { name });

describe('logger screen', () => {
  test('a unilateral exercise has a Left and a Right row per set, each with its own weight, reps and check', async () => {
    const { store, squat } = sample();
    store.setUnilateral(squat.id, true);
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    // Squat works the legs, so the rows are named by leg.
    // Every set has its two rows.
    expect(screen.getAllByText('Left leg').length).toBe(store.drafts(squat.id).length);
    expect(screen.getAllByText('Right leg').length).toBe(store.drafts(squat.id).length);
    expect(screen.getByLabelText('Squat, set 1, Left leg, weight in pounds')).toBeTruthy();
    // The pad stays open as focus moves from box to box; whatever was typed in the last box is kept when a side is logged.
    await typeIn('Squat, set 1, Left leg, weight in pounds', '50');
    await typeIn('Squat, set 1, Left leg, reps', '10');
    await typeIn('Squat, set 1, Right leg, weight in pounds', '45');
    await typeIn('Squat, set 1, Right leg, reps', '8');
    expect(screen.getByTestId('number-pad')).toBeTruthy();
    // Each side is checked off on its own, like a set: the left first, then the right finishes the set.
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    expect(store.sets(squat.id)).toHaveLength(0);
    expect(store.drafts(squat.id)[0]).toMatchObject({ half: 'left', rightWeight: '45', rightReps: '8' });
    expect(screen.queryByTestId('number-pad')).toBeNull();
    await fireEvent.press(screen.getByTestId('set-0-0-right-check'));
    const set = store.sets(squat.id)[0].data;
    expect(set.left_reps).toBe(10);
    expect(set.right_reps).toBe(8);
    expect(Number(set.right_weight_kg)).toBeLessThan(Number(set.left_weight_kg));
  });
  test('a logged side keeps its values when its box is cleared on the pad, as a logged set does; the other side can still clear', async () => {
    const { store, squat } = sample();
    store.setUnilateral(squat.id, true);
    store.editDraft(squat.id, 0, { weight: '50', reps: '10', rightWeight: '45' });
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    expect(store.drafts(squat.id)[0]).toMatchObject({ half: 'left', weight: '50', reps: '10' });
    await fireEvent.press(screen.getByLabelText('Squat, set 1, Left leg, weight in pounds'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(screen.getByTestId('pad-reps'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(screen.getByLabelText('Squat, set 1, Right leg, weight in pounds'));
    expect(store.drafts(squat.id)[0]).toMatchObject({ half: 'left', weight: '50', reps: '10' });
    // The side still to log goes back to its suggestion, as an unlogged set does.
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(screen.getByTestId('pad-rightReps'));
    expect(store.drafts(squat.id)[0].rightWeight).toBe('');
  });
  test('the number pad logs a unilateral exercise a side at a time, each with its own numbers', async () => {
    const { store, squat } = sample();
    store.setUnilateral(squat.id, true);
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await fireEvent.press(screen.getByLabelText('Squat, set 1, Left leg, reps'));
    expect(screen.getByTestId('pad-reps').props.accessibilityState.selected).toBe(true);
    expect(within(screen.getByTestId('number-pad')).getByText(/, Left leg$/)).toBeTruthy();
    await fireEvent.press(padKey('Add 1'));
    // A side ends at its reps, as a set does: the pad's Log logs the left side.
    expect(padKey('Done')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pad-log'));
    expect(store.sets(squat.id)).toHaveLength(0);
    expect(store.drafts(squat.id)[0]).toMatchObject({ half: 'left', reps: '6' });
    expect(screen.queryByTestId('number-pad')).toBeNull();
    // The right side starts from the left side's numbers.
    await fireEvent.press(screen.getByLabelText('Squat, set 1, Right leg, reps'));
    expect(within(screen.getByTestId('number-pad')).getByText(/, Right leg$/)).toBeTruthy();
    await fireEvent.press(padKey('Take off 1'));
    await fireEvent.press(padKey('Take off 1'));
    await fireEvent.press(screen.getByTestId('pad-log'));
    const set = store.sets(squat.id)[0].data;
    expect(set.left_reps).toBe(6);
    expect(set.right_reps).toBe(4);
    expect(screen.queryByTestId('number-pad')).toBeNull();
  });
  const options = () => fireEvent.press(screen.getByRole('button', { name: 'Exercise options for Squat' }));
  /** An action closes the tray first, then runs. */
  const settle = () => act(() => new Promise<void>(r => setTimeout(r, 300)));
  test('an exercise can be made unilateral before anything is logged, and back, with a switch in its tray', async () => {
    const { store, squat } = sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await options();
    const uni = screen.getByRole('switch', { name: 'Unilateral' });
    expect(uni.props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(uni);
    expect(store.isUnilateral(squat.id)).toBe(true);
    expect(screen.getByLabelText('Squat, set 1, Right leg, weight in pounds')).toBeTruthy();
    // The switch flips in place: the tray stays open.
    expect(screen.getByRole('button', { name: 'Exercise options for Squat' }).props.accessibilityState).toMatchObject({ expanded: true });
    await fireEvent.press(screen.getByRole('switch', { name: 'Unilateral' }));
    expect(store.isUnilateral(squat.id)).toBe(false);
    // Once a side is logged the choice is fixed, so the tray no longer offers it.
    await act(async () => {
      store.setUnilateral(squat.id, true);
      store.editDraft(squat.id, 0, { weight: '200', reps: '5' }); store.toggleSide(squat.id, 0, 'left');
    });
    expect(screen.queryByTestId('tray-uni')).toBeNull();
  });
  test('an exercise’s own bar and step setup opens from its tray and is saved for later workouts', async () => {
    const { store } = sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await options();
    await fireEvent.press(screen.getByTestId('tray-bar'));
    await settle();
    await fireEvent.changeText(screen.getByLabelText('Bar weight (lb)'), '35');
    await fireEvent.press(screen.getByRole('button', { name: 'Save setup' }));
    expect(store.preferences().machine('Squat').bar_weight).toBe(35);
    expect(barFor(store, 'Squat', 'lb')).toBe(35);
    expect(screen.queryByLabelText('Bar weight (lb)')).toBeNull();
  });
  test('two exercises can be made a superset from the exercise tray, shown on the open card, and unlinked', async () => {
    const { store, squat, lunge } = sample();
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions');
    try {
      await render(<TrainingLogger />, { wrapper });
      await act(async () => {});
      await options();
      // The partners open right in the tray (mockup v36), not in a sheet.
      await fireEvent.press(screen.getByRole('button', { name: 'Superset with another exercise' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Superset with Dumbbell walking lunge' }));
      await settle();
      expect(sheet).not.toHaveBeenCalled();
      const group = store.supersetGroup(store.repo.get('entries', squat.id)!);
      expect(group).not.toBeNull();
      expect(store.supersetGroup(store.repo.get('entries', lunge.id)!)).toBe(group);
      expect(screen.getByText(/^Superset with Dumbbell walking lunge · rest/)).toBeTruthy();
      await options();
      await fireEvent.press(screen.getByRole('button', { name: 'Unlink superset' }));
      await settle();
      expect(store.supersetGroup(store.repo.get('entries', squat.id)!)).toBeNull();
      expect(store.supersetGroup(store.repo.get('entries', lunge.id)!)).toBeNull();
    } finally { sheet.mockRestore(); }
  });
  test('the exercise ⋯ opens its actions inside the card, grouped, and a second tap or an action closes them', async () => {
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    try {
      const { store, squat } = sample();
      await render(<TrainingLogger />, { wrapper });
      await act(async () => {});
      const more = () => screen.getByRole('button', { name: 'Exercise options for Squat' });
      const hidden = { includeHiddenElements: false };
      expect(more().props.accessibilityState).toMatchObject({ expanded: false });
      expect(screen.queryByRole('button', { name: 'Exercise history', ...hidden })).toBeNull();
      await options();
      expect(sheet).not.toHaveBeenCalled();
      expect(more().props.accessibilityState).toMatchObject({ expanded: true });
      for (const name of ['Exercise history', 'Add a note', 'Rest for this exercise', 'Superset with another exercise', 'Swap exercise', 'Remove exercise'])
        expect(screen.getByRole('button', { name, ...hidden })).toBeTruthy();
      // Reorder is gone: the list drags in place.
      expect(screen.queryByText('Reorder exercises')).toBeNull();
      await options();
      expect(more().props.accessibilityState).toMatchObject({ expanded: false });
      expect(screen.queryByRole('button', { name: 'Exercise history', ...hidden })).toBeNull();
      await options();
      await fireEvent.press(screen.getByRole('button', { name: 'Remove exercise' }));
      expect(more().props.accessibilityState).toMatchObject({ expanded: false });
      await settle();
      expect(store.repo.get('entries', squat.id)?.deleted_at ?? 'gone').not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Exercise options for Squat' })).toBeNull();
    } finally { sheet.mockRestore(); }
  });
  test('a change to a checked-off set is saved when the field is left', async () => {
    const { store, squat } = sample();
    store.editDraft(squat.id, 0, { weight: '200', reps: '5' }); store.toggleDone(squat.id, 0);
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await typeIn('Squat, set 1, reps', '7');
    await fireEvent.press(padKey('Close number pad'));
    await act(async () => {});
    expect(store.sets(squat.id)[0].data.reps).toBe(7);
    expect(screen.getByLabelText('Squat, set 1, reps').props.accessibilityValue.text).toBe('7');
  });
  test('shows the header, progress, the open exercise with its sets, and the next one folded', async () => {
    sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Minimize workout, back to Training' })).toBeTruthy();
    expect(screen.getByTestId('finish-button')).toBeTruthy();
    expect(screen.getByTestId('logger-card-0')).toBeTruthy();
    expect(screen.getByTestId('exercise-1')).toBeTruthy();
    expect(screen.getByText(/of 4 sets/)).toBeTruthy();
    // Today's suggestion sits gray in the box until a number is typed.
    expect(screen.getByLabelText('Squat, set 1, weight in pounds').props.accessibilityValue.text).toBe('230, suggested');
    await fireEvent.press(screen.getByRole('button', { name: 'Set 1. Tap to tag it' }));
    expect(screen.getAllByRole('radio', { name: '8, last time' }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/AI/)).toBeNull();
  });
  test('the screen stays awake only while Keep screen awake is on, and follows the switch', async () => {
    sample();
    jest.mocked(useKeepAwake).mockClear();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    expect(useKeepAwake).toHaveBeenCalledWith('workout');
    jest.mocked(useKeepAwake).mockClear();
    await act(async () => { mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'work.awake', false)); });
    await fireEvent.press(screen.getByTestId('exercise-1'));
    expect(useKeepAwake).not.toHaveBeenCalled();
  });
  test('with Keep screen awake off, the logger never keeps the screen on', async () => {
    sample();
    mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'work.awake', false));
    jest.mocked(useKeepAwake).mockClear();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    expect(useKeepAwake).not.toHaveBeenCalled();
  });
  test('checking a set off saves it and starts the rest bar', async () => {
    const { store, squat } = sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    expect(store.sets(squat.id)).toHaveLength(1);
    expect(screen.getByTestId('rest-bar')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip rest' }));
    expect(screen.queryByTestId('rest-bar')).toBeNull();
  });
  test('Finish with unchecked sets asks first, then saves and opens the summary', async () => {
    const { store, session } = sample();
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((_o, cb) => cb(0));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[0]?.onPress?.());
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    await fireEvent.press(screen.getByTestId('finish-button'));
    expect(sheet.mock.calls.length + alert.mock.calls.length).toBe(1);
    expect(store.repo.get('sessions', session.id)?.data.finished_at).not.toBeNull();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/workout/summary', params: { id: session.id, just: '1' } });
    sheet.mockRestore(); alert.mockRestore();
  });
  test('switching the workout screen choices mid-workout keeps every logged set and what is being typed', async () => {
    const { store, squat } = sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    await typeIn('Squat, set 2, reps', '9');
    const choose = async (path: string, value: string) => act(async () => {
      const now = mockRepository.localGet<typeof DEFAULT_PREFS>(SETTINGS_PREFS_KEY) ?? DEFAULT_PREFS;
      mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(now, path, value));
    });
    for (const [path, value] of [['look.wk.rest', 'log'], ['look.wk.rest', 'inline'], ['look.wk.rest', 'header'], ['look.wk.info', 'stretch'],
      ['look.wk.info', 'sheet'], ['look.wk.rest', 'float'], ['look.wk.rest', 'nowhere'], ['look.wk.nav', 'swipe'], ['look.wk.nav', 'jump'],
      ['look.wk.nav', 'pages'], ['look.wk.nav', 'rail'], ['look.wk.rest', 'inline'], ['look.wk.rest', 'log'], ['look.wk.nav', 'list']] as const) {
      await choose(path, value);
      expect(store.sets(squat.id)).toHaveLength(1);
      expect(screen.getByTestId('set-0-0-check').props.accessibilityState.checked).toBe(true);
      expect(screen.getByTestId('rest-bar')).toBeTruthy();
      expect(screen.getByTestId('number-pad')).toBeTruthy();
      // The pull-up sheet is there unless the card stretches open instead.
      expect(screen.queryByTestId('details-sheet') !== null).toBe(value !== 'stretch');
    }
    await fireEvent.press(screen.getByTestId('pad-log'));
    expect(store.sets(squat.id)).toHaveLength(2);
    expect(store.sets(squat.id)[1].data.reps).toBe(9);
  });
  test('each way of moving between exercises reaches the next one and logs from it', async () => {
    const { store, squat, lunge } = sample();
    const look = async (value: string) => act(async () => { mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'look.wk.nav', value)); });
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    // Swipe sideways: a dot per exercise; the lunge's card is there to log from.
    await look('swipe');
    expect(screen.getByRole('tab', { name: 'Squat', selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Dumbbell walking lunge' }));
    expect(screen.getByRole('tab', { name: 'Dumbbell walking lunge', selected: true })).toBeTruthy();
    expect(screen.getByText('2 of 2')).toBeTruthy();
    // Tap a list to jump: the whole list, then back to the squat.
    await look('jump');
    expect(screen.getByText('Exercise 2 of 2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('logger-all-exercises'));
    expect(screen.getByTestId('logger-exercise-list')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('logger-exercise-list')).getByRole('button', { name: /^Squat, / }));
    expect(screen.getByText('Exercise 1 of 2')).toBeTruthy();
    expect(screen.queryByTestId('logger-exercise-list')).toBeNull();
    expect(screen.getByText('Up next')).toBeTruthy();
    // The list is a sheet of its own, and Close puts it away without moving.
    await fireEvent.press(screen.getByTestId('logger-all-exercises'));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('logger-exercise-list')).toBeNull();
    expect(screen.getByText('Exercise 1 of 2')).toBeTruthy();
    // Swipe up for next: the page names the next exercise and moves to it.
    await look('pages');
    expect(screen.getByText(/^Exercise 1 of 2/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('logger-next-page'));
    expect(screen.getByText(/^Exercise 2 of 2/)).toBeTruthy();
    expect(screen.getByText('Last exercise')).toBeTruthy();
    // Timeline: the lunge is open on the line; its wide Log button logs the set to do next.
    await look('rail');
    // The lunge has no history to suggest from, so its numbers are typed on the pad first.
    await typeIn('Dumbbell walking lunge, set 1, weight in pounds', '40');
    await typeIn('Dumbbell walking lunge, set 1, reps', '12');
    await fireEvent.press(screen.getByTestId('set-1-0-check'));
    expect(store.sets(lunge.id)).toHaveLength(1);
    expect(store.sets(lunge.id)[0].data.reps).toBe(12);
    await fireEvent.press(screen.getByTestId('exercise-0'));
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    expect(store.sets(squat.id)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Finish workout' })).toBeTruthy();
  });
  test('Add exercise opens the picker for the workout on screen', async () => {
    const { session } = sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    await fireEvent.press(screen.getAllByRole('button', { name: 'Add exercise' }).at(-1)!);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/training/picker', params: { mode: 'add', session: session.id } });
  });
  test('Swap sits in the exercise tray, not on the card or the folded rows, and opens the picker to replace that exercise', async () => {
    const { squat } = sample();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    expect(screen.queryByTestId('swap-0')).toBeNull();
    expect(screen.queryByTestId('swap-row-1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Swap Squat' })).toBeNull();
    await options();
    await fireEvent.press(screen.getByTestId('tray-swap'));
    expect(router.push).not.toHaveBeenCalledWith({ pathname: '/training/picker', params: { mode: 'replace', entry: squat.id } });
    await settle();
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/training/picker', params: { mode: 'replace', entry: squat.id } });
  });
});

describe('logger review fixes', () => {
  const { ScrollView, Dimensions } = require('react-native') as typeof import('react-native');
  const { num } = require('../src/features/workout/logger/parts') as typeof import('../src/features/workout/logger/parts');
  const lookTo = async (path: string, value: string) => act(async () => {
    const now = mockRepository.localGet<typeof DEFAULT_PREFS>(SETTINGS_PREFS_KEY) ?? DEFAULT_PREFS;
    mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(now, path, value));
  });
  const open = async () => { await render(<TrainingLogger />, { wrapper }); await act(async () => {}); };

  test('clearing a box on the pad clears it, so it shows its suggestion again; a logged set keeps its value', async () => {
    const { store, squat } = sample();
    store.editDraft(squat.id, 0, { weight: '50' });
    await open();
    await fireEvent.press(screen.getByLabelText('Squat, set 1, weight in pounds'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(screen.getByTestId('pad-reps'));
    expect(store.drafts(squat.id)[0].weight).toBe('');
    // Backspace starts from what the box holds, as a text field would.
    store.editDraft(squat.id, 1, { weight: '135', reps: '5' });
    await fireEvent.press(screen.getByLabelText('Squat, set 2, weight in pounds'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(screen.getByTestId('pad-reps'));
    expect(store.drafts(squat.id)[1].weight).toBe('13');
    // A logged set never ends up with an empty value.
    checkSet(store, loggerView(store, store.active()!).exercises.find(x => x.entry.id === squat.id)!, loggerView(store, store.active()!).exercises.find(x => x.entry.id === squat.id)!.sets[1]);
    await act(async () => {});
    await fireEvent.press(screen.getByLabelText('Squat, set 2, weight in pounds'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(padKey('Delete'));
    await fireEvent.press(screen.getByTestId('pad-reps'));
    expect(store.drafts(squat.id)[1].weight).toBe('13');
  });
  test('the details follow a swapped exercise, not the one before it', async () => {
    const { store, squat } = sample();
    await open();
    expect(screen.getByText(/^Best 225 × 5/)).toBeTruthy();
    await act(async () => { store.replaceExercise(squat.id, 'Barbell Curl', 'swap'); });
    expect(screen.queryByText(/^Best 225 × 5/)).toBeNull();
    expect(screen.getByText('No sets before. Your first log starts the record.')).toBeTruthy();
  });
  test('typing never reads the whole workout again; only a change to the data does', async () => {
    sample();
    await open();
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    const history = jest.spyOn(WorkoutStore.prototype, 'history');
    try {
      await typeIn('Squat, set 2, reps', '123');
      expect(history).not.toHaveBeenCalled();
    } finally { history.mockRestore(); }
  });
  test('what is typed is kept when the logger is minimized or closed', async () => {
    const { store, squat } = sample();
    await open();
    await typeIn('Squat, set 1, reps', '9');
    await fireEvent.press(screen.getByRole('button', { name: 'Minimize workout, back to Training' }));
    expect(router.back).toHaveBeenCalled();
    expect(store.drafts(squat.id)[0].reps).toBe('9');
    await typeIn('Squat, set 2, weight in pounds', '185');
    await screen.unmount();
    expect(store.drafts(squat.id)[1].weight).toBe('185');
  });
  test('the pad brings its box above it from the scroller on screen, even after the page changed', async () => {
    sample();
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: (o: object) => void }, 'scrollTo').mockImplementation(() => {});
    try {
      await lookTo('look.wk.nav', 'jump');
      await open();
      await fireEvent.scroll(screen.getByTestId('logger-exercises'), { nativeEvent: { contentOffset: { y: 500 } } });
      await fireEvent.press(screen.getByTestId('exercise-1'));
      scrollTo.mockClear();
      const pageY = Dimensions.get('window').height - 100;
      await fireEvent.press(screen.getByLabelText('Dumbbell walking lunge, set 1, weight in pounds'), { nativeEvent: { pageY } });
      await act(async () => { await new Promise(r => setTimeout(r, 60)); });
      // The new page starts at its top, so it scrolls by how far the box sits under the pad, not by that plus the old page's offset.
      const padTop = Dimensions.get('window').height - 480;
      expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ y: pageY + 40 - padTop + 24 }));
    } finally { scrollTo.mockRestore(); }
  });
  test('Undo after removing a set keeps what was typed since and closes the pad first', async () => {
    const { store, squat } = sample();
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Set 1. Tap to tag it' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove set' }));
    expect(store.drafts(squat.id)).toHaveLength(1);
    await typeIn('Squat, set 1, reps', '7');
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByTestId('number-pad')).toBeNull();
    expect(store.drafts(squat.id).map(d => d.reps)).toEqual(['', '7']);
  });
  test('the details under a tucked away sheet are hidden from VoiceOver until it comes up', async () => {
    sample();
    await open();
    const opts = { includeHiddenElements: false };
    expect(screen.queryAllByRole('button', { name: 'Close details', ...opts })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Exercise history', ...opts })).toBeNull();
    await fireEvent.press(screen.getByTestId('details-bar'));
    expect(screen.getAllByRole('button', { name: 'Close details', ...opts }).length).toBe(2);
    expect(screen.getByRole('button', { name: 'Exercise history', ...opts })).toBeTruthy();
  });
  test('a logged set is removed only after a confirmation; a set not logged yet goes at once', async () => {
    const { store, squat } = sample();
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    try {
      await open();
      await fireEvent.press(screen.getByTestId('set-0-0-check'));
      await fireEvent.press(screen.getByRole('button', { name: 'Set 1. Tap to tag it' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Remove set' }));
      expect(store.sets(squat.id)).toHaveLength(1);
      const [o, cb] = sheet.mock.calls.at(-1)!;
      expect(o).toMatchObject({ title: 'Squat, set 1', options: ['Remove set', 'Cancel'], destructiveButtonIndex: [0] });
      await act(async () => { cb(1); });
      expect(store.sets(squat.id)).toHaveLength(1);
      await act(async () => { cb(0); });
      expect(store.sets(squat.id)).toHaveLength(0);
      sheet.mockClear();
      await fireEvent.press(screen.getByTestId('add-set-0'));
      expect(store.drafts(squat.id)).toHaveLength(2);
      await fireEvent.press(screen.getByRole('button', { name: 'Set 1. Tap to tag it' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Remove set' }));
      expect(sheet).not.toHaveBeenCalled();
      expect(store.drafts(squat.id)).toHaveLength(1);
    } finally { sheet.mockRestore(); }
  });
  test('long numbers shrink to fit their box and tile, never cut off, and keep two decimals', async () => {
    expect([num(101.25), num(102.5), num(100), num(1234.5)]).toEqual(['101.25', '102.5', '100', '1,234.5']);
    const { store, squat } = sample();
    store.editDraft(squat.id, 0, { weight: '101.25' });
    await open();
    expect(screen.getByLabelText('Squat, set 1, weight in pounds').props.accessibilityValue.text).toBe('101.25');
    const box = screen.getByText('101.25').parent!;
    expect(box.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    expect(box.props.minimumFontScale).toBeGreaterThan(0);
    const tile = screen.getAllByText('225 × 5', { includeHiddenElements: true })[0];
    expect(tile.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
  });
  test('a rest started by the last set keeps its capsule with Skip beside the all done card', async () => {
    mockRepository = memoryRepository();
    const store = new WorkoutStore(mockRepository), session = store.start(), e = store.addExercise(session.id, 'Squat', 1);
    store.editDraft(e.id, 0, { weight: '100', reps: '5' });
    await open();
    await fireEvent.press(screen.getByTestId('set-0-0-check'));
    expect(screen.getByText('Every set is logged')).toBeTruthy();
    expect(screen.getByTestId('rest-bar')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip rest' }));
    expect(screen.queryByTestId('rest-bar')).toBeNull();
    expect(screen.getByText('Every set is logged')).toBeTruthy();
  });
  test('moving to another exercise one at a time tucks the pad away, keeping what was typed', async () => {
    const { store, squat, lunge } = sample();
    await lookTo('look.wk.nav', 'pages');
    await open();
    await typeIn('Squat, set 1, reps', '4');
    await fireEvent.press(screen.getByTestId('logger-next-page'));
    expect(screen.queryByTestId('number-pad')).toBeNull();
    expect(store.drafts(squat.id)[0].reps).toBe('4');
    expect(store.sets(lunge.id)).toHaveLength(0);
  });
});

describe('a workout left open while its screen was up', () => {
  const HOUR = 3_600_000;
  let now = 0;
  beforeEach(() => { jest.clearAllMocks(); now = new Date(2026, 10, 20, 17, 4).getTime(); jest.spyOn(Date, 'now').mockImplementation(() => now); });
  afterEach(() => { jest.restoreAllMocks(); });
  test('stays on the screen, shows its day in place of the clock, and Finish ends it at the last set', async () => {
    mockRepository = Object.assign(memoryRepository(), { owner: 'guest', device: 'synthetic' });
    const start = now, store = new WorkoutStore(mockRepository);
    await render(<TrainingLogger />, { wrapper });
    const session = store.active()!;
    let squat = '';
    await act(async () => { squat = store.addExercise(session.id, 'Squat', 1).id; store.editDraft(squat, 0, { weight: '135', reps: '5' }); });
    now = start + 24 * 60_000;
    await act(async () => { store.toggleDone(squat, 0, now); });
    now = start + 133 * HOUR;
    await act(async () => { mockRepository.localSave('any', 1); });
    expect(store.active()).toBeUndefined();
    expect(within(screen.getByTestId('logger-header')).getByText('Fri, Nov 20')).toBeTruthy();
    expect(screen.queryByText(/133:/)).toBeNull();
    await fireEvent.press(screen.getByTestId('finish-button'));
    expect(mockRepository.get('sessions', session.id)!.data).toMatchObject({ finished_at: start + 24 * 60_000, duration_ms: 24 * 60_000, day: '2026-11-20' });
    expect(store.sets(squat)).toHaveLength(1);
  });
});

describe('closing the open exercise (Mockup v46)', () => {
  const open = async () => { await render(<TrainingLogger />, { wrapper }); await act(async () => {}); };
  const lines = () => [0, 1].filter(i => screen.queryByTestId(`exercise-${i}`));
  beforeEach(() => { jest.clearAllMocks(); });
  test('a tap on its name leaves every exercise a line, with its progress; a tap on one opens it, one at a time', async () => {
    const { store, squat } = sample();
    store.editDraft(squat.id, 0, { weight: '225', reps: '5' }); store.toggleDone(squat.id, 0);
    await open();
    expect(screen.getByTestId('logger-card-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('close-0'));
    expect(screen.queryByTestId(/^logger-card-/)).toBeNull();
    expect(lines()).toEqual([0, 1]);
    expect(screen.getByText(/^1 of 2 sets/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exercise-1'));
    expect(screen.getByTestId('logger-card-1')).toBeTruthy(); expect(lines()).toEqual([0]);
    await fireEvent.press(screen.getByTestId('close-chevron-1', { includeHiddenElements: true }));
    expect(lines()).toEqual([0, 1]);
  });
  test('its set boxes, menu and Log do not close it', async () => {
    sample(); await open();
    await fireEvent.press(screen.getByLabelText('Squat, set 1, weight in pounds')); expect(screen.getByTestId('logger-card-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('more-0')); expect(screen.getByTestId('logger-card-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('more-0'));
    await fireEvent.press(screen.getByRole('button', { name: 'Check off Squat, set 1' })); expect(screen.getByTestId('logger-card-0')).toBeTruthy();
  });
  test('what was typed on the pad and in the note is kept, and the rest goes on', async () => {
    const { store, squat } = sample();
    store.editDraft(squat.id, 0, { weight: '225', reps: '5' }); store.toggleDone(squat.id, 0);
    mockRepository.save('entries', { ...squat.data, notes: 'Belt' }, squat.id);
    const rest = store.timer();
    await open();
    await fireEvent.changeText(screen.getByLabelText('Note for Squat'), 'Belt on the last set');
    await fireEvent.press(screen.getByLabelText('Squat, set 2, weight in pounds'));
    for (const k of ['2', '3', '5']) await fireEvent.press(padKey(k));
    await fireEvent.press(screen.getByTestId('close-0'));
    expect(store.drafts(squat.id)[1].weight).toBe('235');
    expect(mockRepository.get('entries', squat.id)!.data.notes).toBe('Belt on the last set');
    expect(store.timer()).toEqual(rest);
    await fireEvent.press(screen.getByTestId('exercise-0'));
    expect(screen.getByDisplayValue('Belt on the last set')).toBeTruthy();
  });
  test('a note changed on another phone shows here, and closing never puts the old one back', async () => {
    const { squat } = sample(), note = () => mockRepository.get('entries', squat.id)!.data.notes;
    const synced = (notes: string) => act(async () => { mockRepository.save('entries', { ...squat.data, notes }, squat.id); });
    await synced('Belt'); await open(); await synced('No belt');
    expect(screen.getByDisplayValue('No belt')).toBeTruthy();
    await fireEvent(screen.getByLabelText('Note for Squat'), 'blur'); expect(note()).toBe('No belt');
    await fireEvent.press(screen.getByTestId('close-0')); expect(note()).toBe('No belt');
    // The same once a note typed here was saved.
    await fireEvent.press(screen.getByTestId('exercise-0'));
    await fireEvent.changeText(screen.getByLabelText('Note for Squat'), 'Slow down '); await fireEvent(screen.getByLabelText('Note for Squat'), 'blur');
    expect(note()).toBe('Slow down'); await synced('Slow up'); expect(screen.getByDisplayValue('Slow up')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('close-0')); expect(note()).toBe('Slow up');
  });
  test('nothing opens by itself while it is closed, also when sets are logged elsewhere or an exercise is added', async () => {
    const { store, session, squat } = sample(); await open();
    await fireEvent.press(screen.getByTestId('close-0'));
    await act(async () => { for (const i of [0, 1]) { store.editDraft(squat.id, i, { weight: '225', reps: '5' }); store.toggleDone(squat.id, i); } store.addExercise(session.id, 'Leg Press', 2); });
    expect(screen.queryByTestId(/^logger-card-/)).toBeNull();
    expect([0, 1, 2].every(i => screen.queryByTestId(`exercise-${i}`))).toBe(true);
  });
  test('the timeline closes the same way; one exercise at a time has nothing to close', async () => {
    sample(); mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'look.wk.nav', 'rail'));
    await open();
    expect(screen.getByTestId('add-set-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exercise-0')); expect(screen.queryByTestId(/^add-set-/)).toBeNull();
    await fireEvent.press(screen.getByTestId('exercise-1')); expect(screen.getByTestId('add-set-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exercise-1'));
    await act(async () => { mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'look.wk.nav', 'pages')); });
    expect(screen.getByTestId(/^logger-card-/)).toBeTruthy(); expect(screen.queryByTestId(/^close-/)).toBeNull();
  });
  test('closing one near the end eases the list back to its end', async () => {
    sample(); await open();
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(() => {});
    try {
      const list = screen.getByTestId('logger-exercises'), size = (h: number) => fireEvent(list, 'contentSizeChange', 390, h);
      await fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } } });
      await size(1400); await fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 500 } } });
      await size(1300); expect(scrollTo).not.toHaveBeenCalled();
      await size(900); expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 200 }));
    } finally { scrollTo.mockRestore(); }
  });
});
