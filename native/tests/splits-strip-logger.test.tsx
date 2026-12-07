// The quiet strip in the workout (split-editor-final `.keep`): an exercise added or swapped in a split day's workout
// shows a strip under its card, never a pop-up. Update keeps it in the day, Undo puts it back, the X lets it go.
// Made-up sample data only.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { TrainingLogger } from '../src/features/workout/logger/screen';
import { presetFor, SplitStore } from '../src/features/splits/store';
import { startSplitDay } from '../src/features/splits/menu';
import { noteSwap, splitNotes } from '../src/features/splits/notes';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }, useIsFocused: () => true, useLocalSearchParams: () => ({}) }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), notificationAsync: jest.fn(), ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;

/** Upper A going, its first exercise swapped for today. */
function workoutWithASwap() {
  mockRepository = memoryRepository();
  const store = new SplitStore(mockRepository as never);
  const { preset, drafts } = presetFor(store, 'ul')!;
  store.choose({ key: preset.key, name: preset.name, mode: 'rotate', perWeek: preset.perWeek, days: drafts });
  const day = store.view()!.days[0];
  startSplitDay(mockRepository as never, day.routineId);
  const session = store.workout.active()!;
  const bench = store.workout.entries(session.id).find(e => e.data.exercise === 'Bench Press')!;
  const added = store.workout.replaceExercise(bench.id, 'Dumbbell Bench Press', 'swap');
  noteSwap(mockRepository as never, session.id, bench.id, added.id, 'Bench Press');
  return { store, day, session, added };
}

test('the strip sits in the workout; Update keeps it in the day, Undo puts it back, and the X lets it go', async () => {
  const { store, day, session, added } = workoutWithASwap();
  await render(<TrainingLogger />, { wrapper });
  await act(async () => {});
  expect(screen.getByText('Today only')).toBeTruthy();
  expect(screen.getByText('In place of Bench press.')).toBeTruthy();
  expect(screen.getByText('Save to Upper A for next time')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('split-strip-split'));
  expect(store.rowsOf(day.routineId)[0].exercise).toBe('Dumbbell Bench Press');
  await act(async () => {});
  expect(screen.getByText('Upper A updated')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('split-strip-undo'));
  expect(store.rowsOf(day.routineId)[0].exercise).toBe('Bench Press');
  expect(screen.getByText('Today only')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('split-strip-today'));
  expect(screen.queryByTestId('split-strip')).toBeNull();
  expect(splitNotes(mockRepository as never, session.id)[added.id]).toMatchObject({ choice: 'today', dismissed: true });
  // Kept for today only: the exercise stays in the workout and the day is unchanged.
  expect(store.workout.entries(session.id).map(e => String(e.data.exercise))).toContain('Dumbbell Bench Press');
  expect(store.rowsOf(day.routineId)[0].exercise).toBe('Bench Press');
});

test('two exercises swapped: each keeps its own line, and saving one leaves the other for today only', async () => {
  const { store, day, session, added } = workoutWithASwap();
  const second = store.workout.entries(session.id).find(e => e.id !== added.id && store.rowsOf(day.routineId).some(r => r.exercise === e.data.exercise))!;
  const from = String(second.data.exercise);
  const next = store.workout.replaceExercise(second.id, 'Arnold Press', 'swap');
  noteSwap(mockRepository as never, session.id, second.id, next.id, from);
  await render(<TrainingLogger />, { wrapper });
  await act(async () => {});
  expect(screen.getAllByTestId('split-strip')).toHaveLength(2);
  await fireEvent.press(screen.getAllByTestId('split-strip-split')[0]);
  await act(async () => {});
  expect(screen.getAllByTestId('split-strip')).toHaveLength(2);
  expect(screen.getByText('Upper A updated')).toBeTruthy();
  expect(screen.getAllByText('Today only')).toHaveLength(1);
});
