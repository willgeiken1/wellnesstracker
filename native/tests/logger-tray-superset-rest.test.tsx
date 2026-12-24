// The exercise tray's Superset and Rest (mockup v36, Will Dec 15): Superset opens its partners right in the tray, and Rest
// opens a short sheet with a stepper for that one exercise.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { ActionSheetIOS } from 'react-native';
import { router } from 'expo-router';
import { ThemeProvider } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import { TrainingLogger } from '../src/features/workout/logger/screen';
import { RestEditSheet, stepRest } from '../src/features/workout/sheets/rest-edit';
import { ShellToast } from '../src/features/shell/toast';
import { trNames } from '../src/features/workout/tr';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }, useIsFocused: () => true, useLocalSearchParams: () => ({}) }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), notificationAsync: jest.fn(), ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const shown = { includeHiddenElements: false };

/** Made-up workout: today's squat, lunge and bench press, plus any more names given. */
function workout(...more: string[]) {
  mockRepository = memoryRepository();
  const store = new WorkoutStore(mockRepository), session = store.start();
  const [squat, lunge, bench, ...rest] = ['Squat', 'Dumbbell Walking Lunge', 'Bench Press', ...more].map(n => store.addExercise(session.id, n, 2));
  return { store, squat, lunge, bench, rest };
}
const groupOf = (store: WorkoutStore, id: string) => store.supersetGroup(store.repo.get('entries', id)!);
const open = async () => { await render(<TrainingLogger />, { wrapper }); await act(async () => {}); };
const options = (name = 'Squat') => fireEvent.press(screen.getByRole('button', { name: `Exercise options for ${name}` }));
/** An action closes the tray first, then runs. */
const settle = () => act(() => new Promise<void>(r => setTimeout(r, 300)));
const more = (name = 'Squat') => screen.getByRole('button', { name: `Exercise options for ${name}` });

beforeEach(() => { (router.push as jest.Mock).mockClear(); (router.back as jest.Mock).mockClear(); });

test('names join as a sentence says them', () => {
  expect(trNames([])).toBe('');
  expect(trNames(['Squat'])).toBe('Squat');
  expect(trNames(['Squat', 'Row'])).toBe('Squat and Row');
  expect(trNames(['Squat', 'Row', 'Press'])).toBe('Squat, Row and Press');
});

describe('Superset in the exercise tray', () => {
  test('opens its partners under it without closing the tray, and a fresh tray starts with them closed', async () => {
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    try {
      workout();
      await open();
      await options();
      expect(screen.queryByText('Alternate sets with the exercise you pick. Rest comes after each round.')).toBeNull();
      const row = () => screen.getByTestId('tray-superset');
      expect(row().props.accessibilityState).toMatchObject({ expanded: false });
      await fireEvent.press(screen.getByRole('button', { name: 'Superset with another exercise' }));
      expect(sheet).not.toHaveBeenCalled();
      // The tray stays open, the row says it is expanded and asks for a pick, and every other exercise is offered.
      expect(more().props.accessibilityState).toMatchObject({ expanded: true });
      expect(row().props.accessibilityState).toMatchObject({ expanded: true });
      expect(screen.getByText('Pick the exercise to alternate with')).toBeTruthy();
      expect(screen.getByText('Alternate sets with the exercise you pick. Rest comes after each round.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Superset with Dumbbell walking lunge', ...shown })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Superset with Bench press', ...shown })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Superset with Squat' })).toBeNull();
      // A second tap folds them away again.
      await fireEvent.press(row());
      expect(screen.queryByTestId('tray-partners')).toBeNull();
      // Closing the tray closes them: opened fresh, it starts with them closed.
      await fireEvent.press(row());
      expect(screen.getByTestId('tray-partners')).toBeTruthy();
      await options();
      expect(more().props.accessibilityState).toMatchObject({ expanded: false });
      await settle();
      await options();
      expect(screen.queryByTestId('tray-partners')).toBeNull();
      expect(row().props.accessibilityState).toMatchObject({ expanded: false });
    } finally { sheet.mockRestore(); }
  });

  test('picking a partner closes the tray, links them and says so; a pair then reads Add to superset, and three hides it', async () => {
    const { store, squat, lunge, bench } = workout();
    await open();
    await options();
    await fireEvent.press(screen.getByTestId('tray-superset'));
    await fireEvent.press(screen.getByRole('button', { name: 'Superset with Dumbbell walking lunge' }));
    // The tray closes first, then the link is made.
    expect(more().props.accessibilityState).toMatchObject({ expanded: false });
    expect(groupOf(store, squat.id)).toBeNull();
    await settle();
    expect(groupOf(store, squat.id)).not.toBeNull();
    expect(groupOf(store, lunge.id)).toBe(groupOf(store, squat.id));
    expect(screen.getByText('Squat is a superset with Dumbbell walking lunge')).toBeTruthy();

    await options();
    expect(screen.getByText('Add to superset')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add another exercise to this superset' })).toBeTruthy();
    expect(screen.getByText('Superset with Dumbbell walking lunge', { exact: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tray-superset'));
    // Only the exercise not already in the superset is offered.
    expect(screen.queryByRole('button', { name: 'Superset with Dumbbell walking lunge' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Superset with Bench press' }));
    await settle();
    expect([lunge, bench].map(e => groupOf(store, e.id))).toEqual([groupOf(store, squat.id), groupOf(store, squat.id)]);
    expect(screen.getByText('Squat is a superset with Dumbbell walking lunge and Bench press')).toBeTruthy();
    expect(screen.getByText(/^Superset with Dumbbell walking lunge and Bench press · rest/)).toBeTruthy();
    // Three is the most: Superset is gone from the tray, Unlink stays.
    await options();
    expect(screen.queryByTestId('tray-superset')).toBeNull();
    expect(screen.getByTestId('tray-unlink')).toBeTruthy();
  });

  test("a partner's own pair comes along when the three fit, and the partner shows it is in one", async () => {
    const { store, squat, lunge, bench } = workout();
    store.linkSuperset([lunge.id, bench.id]);
    await open();
    await options();
    await fireEvent.press(screen.getByTestId('tray-superset'));
    expect(screen.getByText('In a superset with Bench press')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Superset with Dumbbell walking lunge' }));
    await settle();
    expect(new Set([squat, lunge, bench].map(e => groupOf(store, e.id))).size).toBe(1);
    expect(groupOf(store, squat.id)).not.toBeNull();
  });

  test('when four would not fit, the partner leaves its pair and joins; its old partner is left on its own', async () => {
    const { store, squat, lunge, bench, rest: [row] } = workout('Seated Cable Row');
    store.linkSuperset([squat.id, lunge.id]);
    store.linkSuperset([bench.id, row.id]);
    await open();
    await options();
    await fireEvent.press(screen.getByTestId('tray-superset'));
    await fireEvent.press(screen.getByRole('button', { name: 'Superset with Bench press' }));
    await settle();
    expect([lunge, bench].map(e => groupOf(store, e.id))).toEqual([groupOf(store, squat.id), groupOf(store, squat.id)]);
    expect(groupOf(store, row.id)).toBeNull();
  });

  test('Unlink takes it out of the superset, says with whom, and Undo puts the superset back as it was', async () => {
    const { store, squat, lunge, bench } = workout();
    store.linkSuperset([squat.id, lunge.id, bench.id]);
    const was = groupOf(store, squat.id);
    await open();
    await options();
    expect(screen.getByText('Superset with Dumbbell walking lunge and Bench press', { exact: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Unlink superset' }));
    await settle();
    // The other two stay a superset of their own.
    expect(groupOf(store, squat.id)).toBeNull();
    expect(groupOf(store, lunge.id)).not.toBeNull();
    expect(groupOf(store, bench.id)).toBe(groupOf(store, lunge.id));
    expect(screen.getByText('Squat is no longer a superset with Dumbbell walking lunge and Bench press')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(groupOf(store, squat.id)).not.toBeNull();
    expect([lunge, bench].map(e => groupOf(store, e.id))).toEqual([groupOf(store, squat.id), groupOf(store, squat.id)]);
    expect(was).not.toBeNull();
  });

  test('Unlink of a pair leaves both on their own', async () => {
    const { store, squat, lunge } = workout();
    store.linkSuperset([squat.id, lunge.id]);
    await open();
    await options();
    await fireEvent.press(screen.getByRole('button', { name: 'Unlink superset' }));
    await settle();
    expect([squat, lunge].map(e => groupOf(store, e.id))).toEqual([null, null]);
    expect(screen.getByText('Squat is no longer a superset with Dumbbell walking lunge')).toBeTruthy();
  });

  test("the tray's Rest opens the short rest sheet for that exercise", async () => {
    const { squat } = workout();
    await open();
    await options();
    await fireEvent.press(screen.getByTestId('tray-rest'));
    await settle();
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/training/rest-edit', params: { entry: squat.id } });
  });
});

describe('the rest sheet for one exercise', () => {
  const sheet = async (entry?: string) => {
    await render(<><RestEditSheet entry={entry} /><ShellToast bottom={0} /></>, { wrapper });
    await act(async () => {});
  };
  const clock = () => screen.getByTestId('rest-edit-clock');
  const less = () => screen.getByRole('button', { name: '15 seconds less' });
  const plus = () => screen.getByRole('button', { name: '15 seconds more' });

  test('steps by 15 seconds between 0:15 and 10:00, each button off at its end', async () => {
    expect([stepRest(90, 1), stepRest(15, -1), stepRest(600, 1), stepRest(720, -1)]).toEqual([105, 15, 600, 600]);
    const { squat } = workout();
    await sheet(squat.id);
    expect(screen.getByText('Rest')).toBeTruthy();
    expect(screen.getByText('Squat')).toBeTruthy();
    expect(screen.getByText('After each set of Squat. Kept for Squat in every workout.')).toBeTruthy();
    expect(clock()).toHaveTextContent('1:30');
    expect(clock().props.accessibilityValue).toEqual({ text: '1:30' });
    for (let i = 0; i < 5; i++) await fireEvent.press(less());
    expect(clock()).toHaveTextContent('0:15');
    expect(less()).toBeDisabled();
    await fireEvent.press(less());
    expect(clock()).toHaveTextContent('0:15');
    expect(plus()).not.toBeDisabled();
    for (let i = 0; i < 40; i++) await fireEvent.press(plus());
    expect(clock()).toHaveTextContent('10:00');
    expect(plus()).toBeDisabled();
    // VoiceOver steps it with a swipe on the clock.
    await fireEvent(clock(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(clock()).toHaveTextContent('9:45');
  });

  test('an accessibility increment cannot shorten a saved rest above the editor limit', async () => {
    const { store, squat } = workout();
    store.setRest('Squat', { seconds: 720, style: 'unwind' });
    await sheet(squat.id);
    expect(plus()).toBeDisabled();
    expect(clock()).toHaveTextContent('12:00');
    await fireEvent(clock(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(clock().props.accessibilityValue).toEqual({ text: '12:00' });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(store.rest('Squat')).toEqual({ seconds: 720, style: 'unwind' });
  });

  test('Done keeps the new rest for that exercise in every workout, closes and says so', async () => {
    const { store, squat } = workout();
    await sheet(squat.id);
    await fireEvent.press(less());
    await fireEvent.press(less());
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(store.rest('Squat').seconds).toBe(60);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Rest for Squat is 1:00')).toBeTruthy();
  });

  test('Cancel closes without saving', async () => {
    const { store, squat } = workout();
    await sheet(squat.id);
    await fireEvent.press(plus());
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(store.rest('Squat').seconds).toBe(90);
  });

  test('in a superset its line says rest comes after each round', async () => {
    const { store, squat, lunge } = workout();
    store.linkSuperset([squat.id, lunge.id]);
    await sheet(squat.id);
    expect(screen.getByText('After each round of the superset. Kept for Squat in every workout.')).toBeTruthy();
  });

  test('with no exercise it says where to open it from, with only Close', async () => {
    workout();
    await sheet('gone');
    expect(screen.getByText('No exercise')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });
});
