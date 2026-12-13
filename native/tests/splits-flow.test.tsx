// Workout splits on Training (Insight Mockup v21): the first-time picker, a preset set up and used, the tracker at each
// size, the Change menu (swap, skip, freestyle, train today), and a split day loading its exercises into the logger.
// Made-up sample data only.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { router } from 'expo-router';
import { ThemeProvider, useTheme } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import { FRAMES } from '../src/features/tiles/geometry';
import type { TileRenderProps, TileSize } from '../src/features/tiles/types';
import { SplitStore } from '../src/features/splits/store';
import { SplitTile } from '../src/features/splits/tile';
import { currentJump, SplitLibrarySheet, SplitNewSheet, SplitSetupSheet } from '../src/features/splits/sheets';
import { SplitScreen } from '../src/features/splits/screen';
import { SplitDayScreen } from '../src/features/splits/day';
import { SplitPickSheet, SplitSheet } from '../src/features/splits/split-sheets';
import { SplitAddSheet, SplitSwapSheet } from '../src/features/splits/pickers';
import { chooseNote, splitNotes } from '../src/features/splits/notes';
import { SplitStrip } from '../src/features/splits/strip';
import { SplitEditExtra } from '../src/features/splits/edit-extra';
import { splitMenu, startSplitDay, swapSheet } from '../src/features/splits/menu';
import { actionSheet } from '../src/features/workout/action-sheet';
import { showToast } from '../src/features/shell/toast';
import { tilePage } from '../src/features/tiles/registry';
import { defaultLayout } from '../src/features/tiles/model';
import { PlanStore } from '../src/features/plans/store';
import { TrainingData } from '../src/features/workout/training-data';
import '../src/features/workout/tiles';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissAll: jest.fn(), canDismiss: () => true, canGoBack: () => true },
  useIsFocused: () => true, useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
}));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));
jest.mock('../src/features/workout/action-sheet', () => ({ actionSheet: jest.fn() }));
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const sheet = actionSheet as jest.Mock, toast = showToast as jest.Mock, push = router.push as jest.Mock;
/** The labels and actions of the last action sheet. */
const lastSheet = () => sheet.mock.calls.at(-1)![0] as { title: string; message?: string; actions: { label: string; run: () => void }[] };
const run = (label: string) => { const a = lastSheet().actions.find(x => x.label === label); if (!a) throw Error(`No ${label} in ${lastSheet().actions.map(x => x.label)}`); a.run(); };

function Tile({ size, preview = false }: { size: TileSize; preview?: boolean }) {
  const { colors, mode } = useTheme(), f = FRAMES[size];
  const p: TileRenderProps = { page: 'training', id: 'split', size, style: 'A', options: {}, frame: f, body: { w: f.w - 32, h: f.h - 32 },
    colors, tint: colors.training, mode, reduceMotion: true, editing: false, preview };
  return <SplitTile {...p} />;
}
const fresh = () => { mockRepository = memoryRepository(); return new SplitStore(mockRepository as never); };
/** Upper Lower, chosen through its setup sheet. */
async function chooseUpperLower() {
  const store = fresh();
  const view = await render(<SplitSetupSheet presetKey="ul" />, { wrapper });
  await fireEvent.press(screen.getByTestId('split-use'));
  await view.unmount();
  return store;
}
beforeEach(() => { jest.clearAllMocks(); jest.useRealTimers(); });

describe('the first-time picker', () => {
  test('the Split tile is first on Training and joins saved layouts once', () => {
    const cfg = tilePage('training');
    expect(defaultLayout(cfg)[0]).toMatchObject({ id: 'split', size: 'L' });
    expect(cfg.arrivals).toEqual([{ id: 'split', rev: 1, size: 'L' }]);
    expect(cfg.tiles.find(d => d.id === 'split')).toMatchObject({ head: false, sizes: ['S', 'M', 'L'], group: 'Today', icon: 'sp-split' });
  });
  test('at L it swipes through the six presets and Build your own; a card opens its setup', async () => {
    fresh();
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText('Choose your split')).toBeTruthy();
    expect(screen.getByText('Swipe to find one that fits your week. You can change it anytime.')).toBeTruthy();
    // Full body is also its card's kind of day, so its name shows twice.
    for (const name of ['Push Pull Legs', 'Upper Lower', 'Full body', 'Arnold split', 'Bro split', 'PHUL', 'Build your own']) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    // Each card: the kinds of day, its sessions a week as numbered pips (never weekdays), how often each muscle comes round.
    expect(screen.getByText('Push · Pull · Legs')).toBeTruthy();
    expect(screen.getAllByText('Each muscle 2× a week').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Monday|Mon\b/)).toBeNull();
    await fireEvent.press(screen.getByTestId('split-card-ul'));
    expect(push).toHaveBeenCalledWith({ pathname: '/training/split-setup', params: { key: 'ul' } });
    await fireEvent.press(screen.getByTestId('split-build-own'));
    expect(push).toHaveBeenLastCalledWith('/training/split-new');
  });
  test('at S and M it asks in a line and opens New split', async () => {
    fresh();
    for (const size of ['S', 'M'] as const) {
      const view = await render(<Tile size={size} />, { wrapper });
      await fireEvent.press(screen.getByRole('button', { name: 'Choose a split' }));
      expect(push).toHaveBeenLastCalledWith({ pathname: '/training/split-sheet', params: { view: 'new' } });
      await view.unmount();
    }
  });
  test('the setup sheet: rotate by default, its days with their exercises, and Use makes it your split', async () => {
    fresh();
    await render(<SplitSetupSheet presetKey="ul" />, { wrapper });
    expect(screen.getByText('Upper body and lower body on alternating days, four a week.')).toBeTruthy();
    expect(screen.getByText('Train any day. Finishing a day moves the next one up. A skipped day waits for your next session.')).toBeTruthy();
    expect(screen.getByText(/^Bench Press, Barbell Row, Overhead Press/)).toBeTruthy();
    // Set weekdays shows the weekday buttons and each day's weekdays.
    await fireEvent.press(screen.getByText('Set weekdays'));
    expect(screen.getByText('4 days a week. Miss one and it waits for your next session.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-weekday-2'));
    expect(screen.getByText('5 days a week. Miss one and it waits for your next session.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Rotate in order'));
    await fireEvent.press(screen.getByTestId('split-use'));
    const v = new SplitStore(mockRepository as never).view()!;
    expect(v.def).toMatchObject({ key: 'ul', name: 'Upper Lower', mode: 'rotate', perWeek: 4 });
    expect(v.days.map(d => d.name)).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
    expect(v.days[0].exercises.map(e => e.name).slice(0, 2)).toEqual(['Bench Press', 'Barbell Row']);
    expect(v.days[0].exercises[0]).toMatchObject({ sets: 4, repMin: 5, repMax: 8 });
    expect(router.dismissAll).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Upper Lower is your split. Upper A is up today.', expect.objectContaining({ color: 'training' }));
    // The plan store reads the same days, so Up next and This week name them too.
    expect(new PlanStore(mockRepository as never).read().days.map(d => d.routineId)).toEqual(v.days.map(d => d.routineId));
    expect(new TrainingData(mockRepository as never).plan().next?.name).toBe('Upper A');
  });
  test('Start with picks the first day', async () => {
    fresh();
    await render(<SplitSetupSheet presetKey="fb" />, { wrapper });
    await fireEvent.press(screen.getByRole('button', { name: 'Full body B' }));
    await fireEvent.press(screen.getByTestId('split-use'));
    const v = new SplitStore(mockRepository as never).view()!;
    expect(v.days[v.now.focus].name).toBe('Full body B');
  });
  test('Build your own: days, their muscles and suggested exercises', async () => {
    fresh();
    await render(<SplitNewSheet />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-new-scratch'));
    await fireEvent.changeText(screen.getByTestId('split-new-name'), 'My two days');
    await fireEvent.press(screen.getByTestId('split-new-days-less'));
    await fireEvent.changeText(screen.getByTestId('split-new-day-0'), 'Chest day');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Chest' })[0]);
    await fireEvent.press(screen.getByTestId('split-new-suggest'));
    expect(screen.getByText('Each day starts with suggestions you can change.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create split'));
    const v = new SplitStore(mockRepository as never).view()!;
    expect(v.def).toMatchObject({ key: 'custom', name: 'My two days', mode: 'rotate' });
    expect(v.days.map(d => [d.name, d.focus])).toEqual([['Chest day', ['Chest']], ['Day 2', []]]);
    expect(v.days[0].exercises.map(e => e.name)).toEqual(['Bench Press', 'Incline Dumbbell Press']);
    expect(v.days[1].exercises).toEqual([]);
  });
});

describe('the tracker', () => {
  test('L: the split, Up next front and centre with its muscles, Then, and this week as an ordered strip', async () => {
    await chooseUpperLower();
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText('Upper Lower')).toBeTruthy();
    expect(screen.getByText('Rotate in order · 4 a week')).toBeTruthy();
    expect(screen.getByText('Up next')).toBeTruthy();
    expect(screen.getAllByText('Upper A').length).toBeGreaterThan(0);
    expect(screen.getByText('Chest')).toBeTruthy();
    expect(screen.getAllByText('Lower A').length).toBeGreaterThan(0);
    expect(screen.getByText(/^Then /)).toBeTruthy();
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText('0 of 4 sessions')).toBeTruthy();
    expect(screen.getByLabelText('0 of 4 this week')).toBeTruthy();
    // Rotate in order never names a weekday.
    expect(screen.queryByText(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/)).toBeNull();
    // Start loads the day's exercises into the logger, and the tile follows the workout going now.
    await fireEvent.press(screen.getByRole('button', { name: 'Start Upper A' }));
    expect(push).toHaveBeenLastCalledWith('/workout');
    expect(screen.getByText('In progress')).toBeTruthy();
  });
  test('M and S: the day and numbered circles; S has the Change glyph alone', async () => {
    await chooseUpperLower();
    let view = await render(<Tile size="M" />, { wrapper });
    expect(screen.getByText('Up next')).toBeTruthy();
    expect(screen.getByText('Chest · Back · Shoulders · Biceps · Triceps')).toBeTruthy();
    expect(screen.getByText('Change')).toBeTruthy();
    for (const n of ['1', '2', '3', '4']) expect(screen.getByText(n)).toBeTruthy();
    expect(screen.queryByText(/^Then /)).toBeNull();
    await view.unmount();
    view = await render(<Tile size="S" />, { wrapper });
    expect(screen.getByText('Upper A')).toBeTruthy();
    expect(screen.queryByText('Change')).toBeNull();
    expect(screen.getByRole('button', { name: 'Change today or your split' })).toBeTruthy();
    await view.unmount();
  });
  test('Set weekdays: Monday to Sunday with today marked', async () => {
    const store = await chooseUpperLower();
    store.setMode('weekdays');
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText(/^Set weekdays · 4 a week$/)).toBeTruthy();
    expect(screen.getByText('0 of 4 split days done')).toBeTruthy();
    for (const l of ['M', 'T', 'W', 'F', 'S']) expect(screen.getAllByText(l).length).toBeGreaterThan(0);
  });
});

describe('the Change menu', () => {
  test('a planned day: swap, skip, freestyle, edit and change split', async () => {
    const store = await chooseUpperLower();
    splitMenu(mockRepository as never, true);
    expect(lastSheet()).toMatchObject({ title: 'Upper Lower', message: 'Upper A today · 6 exercises' });
    expect(lastSheet().actions.map(a => a.label)).toEqual(['Swap for another day', 'Skip Upper A, do it next time', 'Freestyle instead', 'Edit Upper Lower', 'Change split']);
    // Skip: the day waits and is the next session.
    run('Skip Upper A, do it next time');
    expect(toast).toHaveBeenLastCalledWith('Upper A waits for tomorrow', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    let v = store.view()!;
    expect(v.now).toMatchObject({ kind: 'skipped', focus: 0 });
    // Skipped: Train today puts it back on, Change next day and Freestyle today stay offered.
    splitMenu(mockRepository as never, true);
    expect(lastSheet().actions.map(a => a.label)).toEqual(['Train today: Upper A', 'Change next day', 'Freestyle today', 'Edit Upper Lower', 'Change split']);
    run('Train today: Upper A');
    expect(toast).toHaveBeenLastCalledWith('Upper A is on for today', expect.anything());
    v = store.view()!;
    expect(v.now).toMatchObject({ kind: 'planned', focus: 0 });
  });
  test('Undo puts a skip back', async () => {
    const store = await chooseUpperLower();
    splitMenu(mockRepository as never, true);
    run('Skip Upper A, do it next time');
    const undo = toast.mock.calls.at(-1)![1].action.onAction as () => void;
    undo();
    expect(store.view()!.now).toMatchObject({ kind: 'planned', focus: 0 });
  });
  test('Swap: another day today, the day it replaces comes next', async () => {
    jest.useFakeTimers();
    const store = await chooseUpperLower();
    swapSheet(mockRepository as never, false, true);
    jest.runAllTimers();
    expect(lastSheet()).toMatchObject({ title: 'Today', message: 'Do this today instead of Upper A. Upper A waits and comes after it.' });
    expect(lastSheet().actions.map(a => a.label)).toEqual(['Lower A', 'Upper B', 'Lower B']);
    run('Upper B');
    expect(toast).toHaveBeenLastCalledWith('Upper B today. Upper A waits.', expect.anything());
    const v = store.view()!;
    expect(v.days[v.now.focus].name).toBe('Upper B');
    expect(v.days[v.now.then[0]].name).toBe('Upper A');
  });
  test('Change next never offers a rest day, and a rest day is never swapped in', async () => {
    jest.useFakeTimers();
    const store = await chooseUpperLower();
    store.addRestDay();
    const rest = store.view()!.days.findIndex(d => d.rest);
    expect(rest).toBeGreaterThan(0);
    swapSheet(mockRepository as never, true, true);
    jest.runAllTimers();
    expect(lastSheet().actions.map(a => a.label)).not.toContain('');
    swapSheet(mockRepository as never, false, true);
    jest.runAllTimers();
    expect(lastSheet().actions.map(a => a.label)).toEqual(['Lower A', 'Upper B', 'Lower B']);
    const before = JSON.stringify(store.view()!.state);
    store.swap(rest)();
    expect(JSON.stringify(store.view()!.state)).toBe(before);
  });
  test('Freestyle starts an empty workout that never moves the split', async () => {
    const store = await chooseUpperLower();
    splitMenu(mockRepository as never, true);
    run('Freestyle instead');
    const w = new WorkoutStore(mockRepository as never), live = w.active()!;
    expect(live.data.routine_id ?? null).toBeNull();
    expect(w.entries(live.id)).toHaveLength(0);
    expect(store.view()!.now).toMatchObject({ kind: 'live', focus: -1 });
    mockRepository.save('sessions', { ...live.data, finished_at: Date.now() }, live.id);
    expect(store.view()!.now).toMatchObject({ kind: 'planned', focus: 0 });
  });
  test('a split day loads its exercises, and finishing it moves the split on', async () => {
    const store = await chooseUpperLower();
    const v = store.view()!, day = v.days[0];
    const session = startSplitDay(mockRepository as never, day.routineId)!;
    const w = new WorkoutStore(mockRepository as never);
    expect(w.entries(session.id).map(e => String(e.data.exercise))).toEqual(day.exercises.map(e => e.name));
    splitMenu(mockRepository as never, true);
    expect(lastSheet().actions.map(a => a.label)).toEqual(['Resume Upper A', 'Change next day (Lower A)', 'Edit Upper Lower', 'Change split']);
    mockRepository.save('sessions', { ...w.active()!.data, finished_at: Date.now() }, session.id);
    const after = store.view()!;
    expect(after.now).toMatchObject({ kind: 'done' });
    expect(after.days[after.now.focus].name).toBe('Lower A');
    expect(after.week.done).toBe(1);
  });
});

describe('the Split editor: the Training page, a day, its sheets and the exercise sheets', () => {
  /** A row's own action, as VoiceOver offers it (the swipe's buttons, and Move up and Move down). */
  const act11y = (label: RegExp, action: string) => fireEvent(screen.getByRole('button', { name: label }), 'accessibilityAction', { nativeEvent: { actionName: action } });
  test('the page: the name opens its sheet, today with Start and Swap day, and the days in order', async () => {
    const store = await chooseUpperLower();
    await render(<SplitScreen />, { wrapper });
    expect(screen.getByText('Upper Lower')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-name'));
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/split-sheet', params: {} });
    expect(screen.getByTestId('split-start')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-swap-day'));
    expect(push).toHaveBeenLastCalledWith('/training/split-pick');
    // Each day is a row with its muscles; the one up next says so.
    expect(screen.getByRole('button', { name: /^Upper A, Up next, / })).toBeTruthy();
    await act11y(/^Lower A, /, 'activate');
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/split-day', params: { id: store.view()!.days[1].routineId } });
  });
  test('days: delete with Undo, duplicate, move, add a day and a rest day', async () => {
    const store = await chooseUpperLower();
    const names = () => store.view()!.days.map(d => d.rest ? 'Rest' : d.name);
    await render(<SplitScreen />, { wrapper });
    await act11y(/^Upper B, /, 'del');
    expect(names()).toEqual(['Upper A', 'Lower A', 'Lower B']);
    expect(toast).toHaveBeenLastCalledWith('Removed Upper B', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(names()).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
    await act11y(/^Lower B, /, 'moveUp');
    expect(names()).toEqual(['Upper A', 'Lower A', 'Lower B', 'Upper B']);
    await act11y(/^Upper A, /, 'dup');
    expect(names()).toHaveLength(5);
    await fireEvent.press(screen.getByTestId('split-add-rest'));
    expect(names().at(-1)).toBe('Rest');
    await fireEvent.press(screen.getByTestId('split-add-day'));
    expect(names()).toHaveLength(7);
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/split-day', params: { id: store.view()!.days.at(-1)!.routineId } });
  });
  // A swipe's delete runs only once its slide-off ends, so a second delete can start before the first changes the list. Each
  // must still remove its own row, not whatever now sits where it was (Codex review, Dec 10).
  test('a delete that lands after another one removes the row it was started on', async () => {
    const store = await chooseUpperLower();
    const names = () => store.view()!.days.map(d => d.name);
    await render(<SplitScreen />, { wrapper });
    const lowerA = screen.getByRole('button', { name: /^Lower A, / }).props.onAccessibilityAction as (e: object) => void;
    await act11y(/^Upper A, /, 'del');
    await act(() => lowerA({ nativeEvent: { actionName: 'del' } }));
    expect(names()).toEqual(['Upper B', 'Lower B']);
  });
  test('an exercise delete that lands after another one removes its own exercise', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId, names = () => store.rowsOf(routine).map(r => r.exercise);
    const [first, second, third] = names();
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    const label = (n: string) => new RegExp(`^${screen.getAllByRole('button').map(b => b.props.accessibilityLabel as string).find(l => l?.toLowerCase().startsWith(n.toLowerCase()))!.split(',')[0]}, `);
    const late = screen.getByRole('button', { name: label(second) }).props.onAccessibilityAction as (e: object) => void;
    await act11y(label(first), 'del');
    await act(() => late({ nativeEvent: { actionName: 'del' } }));
    expect(names()[0]).toBe(third);
    expect(names()).not.toContain(second);
  });
  test('a day: rename it, remove an exercise with Undo, swap and add open their sheets, and remove the day', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId, rows = () => store.workout.templateExercises(routine);
    const ids = rows().map(r => r.id), one = rows().find(r => r.data.exercise !== 'Bench Press')!;
    store.workout.repo.localSave(`routineUnilateral:${one.id}`, true);
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    expect(screen.getByText('Upper A')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-rename-day'));
    await fireEvent(screen.getByTestId('split-day-name'), 'endEditing', { nativeEvent: { text: 'Push' } });
    expect(store.view()!.days[0].name).toBe('Push');
    await act11y(/^Bench press, /, 'del');
    expect(rows().map(r => String(r.data.exercise))).not.toContain('Bench Press');
    expect(toast).toHaveBeenLastCalledWith('Removed Bench press from Push', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    // Undo puts every exercise back as it was, one side at a time included.
    expect(rows().map(r => r.id)).toEqual(ids);
    expect(store.workout.repo.localGet(`routineUnilateral:${one.id}`)).toBe(true);
    await act11y(/^Bench press, /, 'swap');
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/picker', params: { mode: 'swap', routine, index: '0' } });
    await fireEvent.press(screen.getByTestId('split-add-exercise-0'));
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/picker', params: { mode: 'routine', routine } });
    await fireEvent.press(screen.getByTestId('split-remove-day'));
    expect(store.view()!.days.map(d => d.name)).toEqual(['Lower A', 'Upper B', 'Lower B']);
  });
  test('Add to a day: its own muscles first, and each pick goes straight in', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    await render(<SplitAddSheet routine={routine} />, { wrapper });
    expect(screen.getByText('Add to Upper A')).toBeTruthy();
    expect(screen.getByText('Chest · in this day')).toBeTruthy();
    // Already in the day: ticked and not offered again.
    expect(screen.getByTestId('split-add-Bench Press')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('split-picker-search'), 'cable fly');
    const pick = screen.getAllByRole('button', { name: /Cable/ })[0];
    await fireEvent.press(pick);
    expect(store.view()!.days[0].exercises).toHaveLength(7);
    expect(router.back).not.toHaveBeenCalled();
  });
  test('Swap: closest matches first, same muscle and equipment, and Undo', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    await render(<SplitSwapSheet routine={routine} index="0" />, { wrapper });
    expect(screen.getByText('Swap Bench press')).toBeTruthy();
    expect(screen.getByText('Closest matches · Chest, Barbell')).toBeTruthy();
    expect(screen.getByText('Also works Chest')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: /Chest · Barbell/ })[0]);
    const now = store.view()!.days[0].exercises[0].name;
    expect(now).not.toBe('Bench Press');
    expect(toast.mock.calls.at(-1)![0]).toMatch(/^Swapped Bench press for /);
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(store.view()!.days[0].exercises[0].name).toBe('Bench Press');
  });
  test('mid-workout: an added or swapped exercise is for today, and one tap keeps it in the day', async () => {
    const store = await chooseUpperLower();
    const day = store.view()!.days[0], repo = store.workout.repo;
    startSplitDay(repo, day.routineId);
    const session = store.workout.active()!;
    await render(<SplitAddSheet session={session.id} />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-picker-search'), 'cable fly');
    await fireEvent.press(screen.getAllByRole('button', { name: /Cable/ })[0]);
    const added = store.workout.entries(session.id).at(-1)!, name = String(added.data.exercise);
    expect(splitNotes(repo, session.id)[added.id]).toEqual({ kind: 'add', choice: 'today' });
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(name);
    chooseNote(repo, session.id, added.id, 'split');
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).toContain(name);
    chooseNote(repo, session.id, added.id, 'today');
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(name);
    // A swap: today only, then Update the day puts the new one where the old one was.
    const bench = store.workout.entries(session.id).find(e => e.data.exercise === 'Bench Press')!;
    const view = await render(<SplitSwapSheet entry={bench.id} />, { wrapper });
    await fireEvent.press(screen.getAllByRole('button', { name: /Chest · Barbell/ })[0]);
    await view.unmount();
    const swapped = store.workout.entries(session.id).find(e => e.id === bench.id)!, to = String(swapped.data.exercise);
    expect(to).not.toBe('Bench Press');
    expect(splitNotes(repo, session.id)[bench.id]).toEqual({ kind: 'swap', from: 'Bench Press', choice: 'today' });
    expect(store.rowsOf(day.routineId)[0].exercise).toBe('Bench Press');
    await render(<SplitStrip repo={repo} sessionId={session.id} entryId={bench.id} name={to} day={day.name} note={splitNotes(repo, session.id)[bench.id]} />, { wrapper });
    expect(screen.getByText(/^Swapped from Bench press for today\. Use it in Upper A from now on\?$/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-strip-split'));
    expect(store.rowsOf(day.routineId)[0].exercise).toBe(to);
    // Swapped again before any set: the day goes back to Bench press until the new one is kept too.
    const again = await render(<SplitSwapSheet entry={bench.id} />, { wrapper });
    await fireEvent.press(screen.getAllByRole('button', { name: /Chest/ }).find(b => !String(b.props.accessibilityLabel ?? '').includes(to) && !String(b.props.accessibilityLabel ?? '').startsWith('Bench'))!);
    await again.unmount();
    const third = String(store.workout.entries(session.id).find(e => e.id === bench.id)!.data.exercise);
    expect([to, 'Bench Press']).not.toContain(third);
    expect(splitNotes(repo, session.id)[bench.id]).toEqual({ kind: 'swap', from: 'Bench Press', choice: 'today' });
    expect(store.rowsOf(day.routineId)[0].exercise).toBe('Bench Press');
    chooseNote(repo, session.id, bench.id, 'split');
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).toEqual([third, ...store.rowsOf(day.routineId).slice(1).map(r => r.exercise)]);
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(to);
  });
  test('the split sheet: switch between saved splits, and a new one from a template in its size', async () => {
    jest.useFakeTimers();
    const store = await chooseUpperLower();
    let view = await render(<SplitSheet start={{ t: 'new', step: 'tpl' }} />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-tpl-ppl'));
    await fireEvent.press(screen.getByText('Use Push Pull Legs, 3 days'));
    expect(store.view()!.def.name).toBe('Push Pull Legs');
    expect(store.view()!.days.map(d => d.name)).toEqual(['Push', 'Pull', 'Legs']);
    expect(toast.mock.calls.at(-1)![0]).toBe('Push Pull Legs is ready. Your other splits are still saved.');
    await view.unmount();
    view = await render(<SplitSheet />, { wrapper });
    expect(screen.getByText('Your splits')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-use-1'));
    expect(store.view()!.def.name).toBe('Upper Lower');
    await view.unmount();
    // The same template again gets its size in its name, so the two stay apart.
    view = await render(<SplitSheet start={{ t: 'new', step: 'tpl' }} />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-tpl-ppl'));
    await fireEvent.press(screen.getByText('6 days'));
    await fireEvent.press(screen.getByText('Use Push Pull Legs, 6 days'));
    expect(store.view()!.def.name).toBe('Push Pull Legs (6 days)');
    expect(store.view()!.days).toHaveLength(6);
  });
  test('Train a different day: the order carries on from the one picked', async () => {
    const store = await chooseUpperLower();
    await render(<SplitPickSheet />, { wrapper });
    expect(screen.getByText('Your order carries on from the day you pick.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-pick-2'));
    expect(store.view()!.now.focus).toBe(2);
    expect(toast.mock.calls.at(-1)![0]).toBe('Upper B is up next');
  });
  test('the page before a split is chosen offers a new one', async () => {
    fresh();
    await render(<SplitScreen />, { wrapper });
    expect(screen.getByText('No split yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a split' }));
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/split-sheet', params: { view: 'new' } });
  });
  test('the library marks the current split', async () => {
    await chooseUpperLower();
    await render(<SplitLibrarySheet />, { wrapper });
    expect(screen.getByText('Change split')).toBeTruthy();
    expect(screen.getByText('Current')).toBeTruthy();
  });
  // Flow Fit (mockup v33): Change split is a tall sheet with its title, close button and three jump buttons pinned.
  test('Change split jumps to a section and its jump buttons follow the list', async () => {
    await chooseUpperLower();
    await render(<SplitLibrarySheet />, { wrapper });
    const tab = (id: string) => screen.getByTestId(`split-jump-${id}`).props.accessibilityState.selected;
    expect(['your', 'build', 'presets'].map(tab)).toEqual([true, false, false]);
    for (const [id, y] of [['your', 0], ['build', 140], ['presets', 300]] as const)
      await fireEvent(screen.getByTestId(`split-section-${id}`), 'layout', { nativeEvent: { layout: { x: 0, y, width: 360, height: 100 } } });
    await fireEvent.press(screen.getByTestId('split-jump-presets'));
    expect(['your', 'build', 'presets'].map(tab)).toEqual([false, false, true]);
    await fireEvent.press(screen.getByTestId('split-library-head-close'));
    expect(router.back).toHaveBeenCalled();
  });
  test('the jump buttons mark the section that has reached the pinned title', () => {
    const order = ['your', 'build', 'presets'] as const, tops = { your: 0, build: 140, presets: 300 };
    expect(currentJump(tops, 0, false, order)).toBe('your');
    expect(currentJump(tops, 120, false, order)).toBe('build');
    expect(currentJump(tops, 290, false, order)).toBe('presets');
    expect(currentJump(tops, 40, true, order)).toBe('presets'); // the end of the list
  });
  test('Start blank from Change split has a back arrow to it, and Create split pinned at its bottom', async () => {
    fresh();
    await render(<SplitNewSheet fromLibrary />, { wrapper });
    expect(screen.getByRole('button', { name: 'Back to Change split' })).toBeTruthy();
    expect(screen.getByTestId('split-new-create')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-new-head-back'));
    expect(router.back).toHaveBeenCalled();
  });
  test('choosing a second split offers Undo, which brings the first back', async () => {
    const store = await chooseUpperLower();
    const view = await render(<SplitSetupSheet presetKey="fb" />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-use'));
    await view.unmount();
    expect(store.view()!.def.name).toBe('Full body');
    const undo = toast.mock.calls.at(-1)![1].action.onAction as () => void;
    undo();
    expect(store.view()!.def.name).toBe('Upper Lower');
    expect(new WorkoutStore(mockRepository as never).templates().map(r => String(r.data.name))).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
  });
  test('the customize sheet holds Your split with Change split and Edit days', async () => {
    jest.useFakeTimers();
    await chooseUpperLower();
    const close = jest.fn();
    await render(<SplitEditExtra close={close} />, { wrapper });
    expect(screen.getByText('4 days · Rotate in order · 4 a week')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Edit days' }));
    expect(close).toHaveBeenCalled();
    jest.advanceTimersByTime(400);
    expect(push).toHaveBeenLastCalledWith('/training/plan');
  });
});
