// The /training/picker route: the workout logger's Add exercise opens the design's exercise picker (search, muscle and
// equipment chips, Recent, round ticks, Add), and what is picked goes into the workout shown. Adding to a split day keeps
// the split editor's own sheet. Made-up sample data only.
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { router } from 'expo-router';
import ExercisePickerRoute from '../src/app/training/picker';
import { ThemeProvider } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import { SplitStore } from '../src/features/splits/store';
import { SplitSetupSheet } from '../src/features/splits/sheets';
import { startSplitDay } from '../src/features/splits/menu';
import { splitNotes } from '../src/features/splits/notes';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>;
let mockParams: Record<string, string> = {};
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissAll: jest.fn(), canDismiss: () => true, canGoBack: () => true },
  Stack: { Screen: () => null },
  useIsFocused: () => true, useLocalSearchParams: () => mockParams, useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
}));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));
jest.mock('../src/features/workout/action-sheet', () => ({ actionSheet: jest.fn() }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
beforeEach(() => { jest.clearAllMocks(); mockParams = {}; });

test("the logger's Add exercise opens the design's picker, and the picks go into that workout", async () => {
  mockRepository = memoryRepository();
  const store = new WorkoutStore(mockRepository);
  const session = store.start();
  store.addExercise(session.id, 'Squat', 2);
  mockParams = { mode: 'add', session: session.id };
  await render(<ExercisePickerRoute />, { wrapper });
  // The design's picker, not the split editor's grouped list.
  expect(screen.getByPlaceholderText('Search exercises')).toBeTruthy();
  expect(screen.queryByTestId('split-picker-search')).toBeNull();
  await fireEvent.changeText(screen.getByPlaceholderText('Search exercises'), 'curl');
  const curls = screen.getAllByRole('button', { name: /curl/i });
  await fireEvent.press(curls[0]);
  await fireEvent.press(curls[1]);
  await fireEvent.press(screen.getByText('Add (2)'));
  expect(store.entries(session.id)).toHaveLength(3);
  expect(router.back).toHaveBeenCalled();
});

test('with no mode it adds to the workout running now', async () => {
  mockRepository = memoryRepository();
  const store = new WorkoutStore(mockRepository);
  const session = store.start();
  await render(<ExercisePickerRoute />, { wrapper });
  await fireEvent.changeText(screen.getByPlaceholderText('Search exercises'), 'leg press');
  await fireEvent.press(screen.getAllByRole('button', { name: /^Leg press/i })[0]);
  await fireEvent.press(screen.getByText('Add (1)'));
  expect(store.entries(session.id).map(e => String(e.data.exercise))).toEqual([expect.stringMatching(/leg press/i)]);
});

test("in a split day's workout an added exercise is for today only, as the split editor's sheet marked it", async () => {
  mockRepository = memoryRepository();
  const split = new SplitStore(mockRepository as never);
  const setup = await render(<SplitSetupSheet presetKey="ul" />, { wrapper });
  await fireEvent.press(screen.getByTestId('split-use'));
  await setup.unmount();
  const day = split.view()!.days[0];
  startSplitDay(split.workout.repo, day.routineId);
  const session = split.workout.active()!;
  mockParams = { mode: 'add', session: session.id };
  await render(<ExercisePickerRoute />, { wrapper });
  await fireEvent.changeText(screen.getByPlaceholderText('Search exercises'), 'leg press');
  await fireEvent.press(screen.getAllByRole('button', { name: /^Leg press/i })[0]);
  await fireEvent.press(screen.getByText('Add (1)'));
  const added = split.workout.entries(session.id).at(-1)!;
  expect(String(added.data.exercise)).toMatch(/leg press/i);
  expect(splitNotes(split.workout.repo, session.id)[added.id]).toEqual({ kind: 'add', choice: 'today' });
  expect(split.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(String(added.data.exercise));
});

test("adding to a split day keeps the split editor's own sheet", async () => {
  mockRepository = memoryRepository();
  const split = new SplitStore(mockRepository as never);
  const setup = await render(<SplitSetupSheet presetKey="ul" />, { wrapper });
  await fireEvent.press(screen.getByTestId('split-use'));
  await setup.unmount();
  mockParams = { mode: 'routine', routine: split.view()!.days[0].routineId };
  await render(<ExercisePickerRoute />, { wrapper });
  expect(screen.getByTestId('split-picker-search')).toBeTruthy();
  // The split editor's own sheet: "Add exercises" to the day it was opened from (mockup v33).
  expect(screen.getByText('Add exercises')).toBeTruthy();
  expect(screen.getByText('to Upper A')).toBeTruthy();
});

test('a name the library lacks exactly can still be created beside longer matches, and goes into the workout', async () => {
  mockRepository = memoryRepository();
  const store = new WorkoutStore(mockRepository);
  const session = store.start();
  mockParams = { mode: 'add', session: session.id };
  await render(<ExercisePickerRoute />, { wrapper });
  await fireEvent.changeText(screen.getByPlaceholderText('Search exercises'), 'cable cur');
  expect(screen.getAllByRole('button', { name: /^Cable curl/i }).length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByRole('button', { name: 'Create “Cable cur”' }));
  expect(store.entries(session.id).map(e => String(e.data.exercise))).toEqual(['Cable cur']);
});
