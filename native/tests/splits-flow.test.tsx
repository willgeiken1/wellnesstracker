// Workout splits on Training (Insight Mockup v21): the first-time picker, a preset set up and used, the tracker at each
// size, the Change menu (swap, skip, freestyle, train today), and a split day loading its exercises into the logger.
// Made-up sample data only.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { TextInput } from 'react-native';
import { router } from 'expo-router';
import { ThemeProvider, useTheme } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import { FRAMES } from '../src/features/tiles/geometry';
import type { TileRenderProps, TileSize } from '../src/features/tiles/types';
import { SplitStore } from '../src/features/splits/store';
import { openSplit, SplitTile, splitTileLabel } from '../src/features/splits/tile';
import { TodayCard } from '../src/features/workout/tiles/today-card';
import { openSession, sessionTileLabel } from '../src/features/workout/tiles/session-label';
import { TileGrid } from '../src/features/tiles/tile-grid';
import { resetTileStores, type TileStorage } from '../src/features/tiles';
import { currentJump, SplitLibrarySheet, SplitNewSheet, SplitSetupSheet } from '../src/features/splits/sheets';
import { SplitScreen } from '../src/features/splits/screen';
import { SplitDayScreen } from '../src/features/splits/day';
import { lastLine } from '../src/features/splits/a-ui';
import { SplitPickSheet, SplitSheet } from '../src/features/splits/split-sheets';
import { SplitAddSheet, SplitSwapSheet } from '../src/features/splits/pickers';
import { chooseNote, splitNotes } from '../src/features/splits/notes';
import { SplitStrip } from '../src/features/splits/strip';
import { dayMuscles, weekdayOfToday } from '../src/features/splits/ui';
import { SplitEditExtra } from '../src/features/splits/edit-extra';
import { startSplitDay, swapSheet, todayActions } from '../src/features/splits/menu';
import { actionSheet } from '../src/features/workout/action-sheet';
import { showToast } from '../src/features/shell/toast';
import { tilePage } from '../src/features/tiles/registry';
import { exLabel } from '../src/features/workout/logger/model';
import { defaultLayout } from '../src/features/tiles/model';
import { PlanStore } from '../src/features/plans/store';
import { TrainingData, nextPlanDay } from '../src/features/workout/training-data';
import { startTraining } from '../src/features/workout/start-workout';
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
/** Change today's actions, as the Today card's tray offers them (mockup v35, inline). */
const today = () => todayActions(mockRepository as never, true);
const doToday = (label: string) => { const a = today().find(x => x.label === label); if (!a) throw Error(`No ${label} in ${today().map(x => x.label)}`); a.run(); };

function Tile({ size, preview = false }: { size: TileSize; preview?: boolean }) {
  const { colors, mode } = useTheme(), f = FRAMES[size];
  const p: TileRenderProps = { page: 'training', id: 'split', size, style: 'A', options: {}, frame: f, body: { w: f.w - 32, h: f.h - 32 },
    colors, tint: colors.training, mode, reduceMotion: true, editing: false, preview };
  return <SplitTile {...p} />;
}
function Today({ size = 'L', motion = false }: { size?: TileSize; motion?: boolean }) {
  const { colors, mode } = useTheme(), f = FRAMES[size];
  const p: TileRenderProps = { page: 'training', id: 'session', size, style: 'A', options: {}, frame: f, body: { w: f.w - 32, h: f.h - 32 },
    colors, tint: colors.training, mode, reduceMotion: !motion, editing: false, preview: false };
  return <TodayCard {...p} />;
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

describe('one day for today: the split, the Today card, Home and the Plan days tile', () => {
  // In Set weekdays a day with no weekday stays out of the plan store, yet today can be switched to it on the track. The
  // Today card then named the plan's next day instead (CI, Dec 21: on a Monday the test above cleared Monday's day, Upper A,
  // switched to it, and the card said Lower A). Every weekday, at a minute past midnight and a minute to, on the phone's
  // own date: whatever the split says today is, the plan's next day is the same.
  test('switching today to any day, on every weekday, at both ends of the day', async () => {
    const store = await chooseUpperLower();
    store.setMode('weekdays');
    for (let k = 0; k < 7; k++) for (const [h, m] of [[0, 1], [23, 59]]) {
      const now = new Date(2026, 11, 21 + k, h, m);
      const wd = weekdayOfToday(store.view(now)!.today);
      // Today's weekday has nothing on it, so the day picked below has no weekday of its own today.
      store.setWeekday(wd, -1);
      for (let to = 0; to < store.view(now)!.days.length; to++) {
        if (!store.trackPick(to, now)) continue;
        const v = store.view(now)!, say = `${now.toString()} -> day ${to}`;
        const id = v.now.kind === 'planned' || v.now.kind === 'rest' ? v.days[v.now.focus]?.routineId : undefined;
        if (!id) continue;
        expect([say, nextPlanDay(store.repo as never, now)?.routineId]).toEqual([say, id]);
        expect([say, new TrainingData(store.repo as never, now.getTime()).plan().next?.routineId]).toEqual([say, id]);
      }
      store.setWeekday(wd, 0);
    }
  });
  test('the day switched to, with no weekday of its own, starts as a split day and counts once finished', async () => {
    const store = await chooseUpperLower();
    store.setMode('weekdays');
    // Upper A loses its weekdays, so the plan no longer lists it, and today is switched to it.
    const id = store.view()!.days[0].routineId;
    store.view()!.def.week.forEach((d, wd) => { if (d === 0) store.setWeekday(wd, -1); });
    const to = store.view()!.days.findIndex(d => d.routineId === id);
    expect(store.view()!.def.week.includes(to)).toBe(false);
    expect(store.trackPick(to)).not.toBeNull();
    const next = new TrainingData(mockRepository as never).plan().next!;
    expect(next.routineId).toBe(id);
    const session = startTraining(mockRepository as never, next.routineId, () => {})!;
    expect(mockRepository.localGet<number>(`plans:session:${session.id}`)).toBeGreaterThan(0);
    mockRepository.save('sessions', { ...store.workout.active()!.data, finished_at: Date.now() }, session.id);
    const after = store.view()!;
    expect(after.now.kind).toBe('done');
    expect(after.week.done).toBe(1);
  });
  // Dec 21 (reported in a test setup): with no weekday set at all the plan lists no days, so the card fell back to the first
  // template and Start began Upper A with Lower A picked for today. In both modes, every day picked is the day Start begins.
  for (const mode of ['rotate', 'weekdays'] as const) test(`Start on the Today card begins the day picked, ${mode}, no weekdays set`, async () => {
    for (let to = 0; to < 4; to++) {
      const store = await chooseUpperLower();
      store.setMode(mode);
      store.view()!.def.week.forEach((d, wd) => { if (d >= 0) store.setWeekday(wd, -1); });
      const day = store.view()!.days[to];
      if (day.rest || !store.trackPick(to)) continue;
      const view = await render(<Today />, { wrapper });
      await fireEvent.press(screen.getByText(/^Start/));
      const live = store.workout.active()!;
      expect([day.name, live.data.routine_id]).toEqual([day.name, day.routineId]);
      // It counts for the split: finished, today is done.
      mockRepository.save('sessions', { ...live.data, finished_at: Date.now() }, live.id);
      expect([day.name, store.view()!.now.kind]).toEqual([day.name, 'done']);
      await view.unmount();
    }
  });
});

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
    // Let the switch spring settle before submitting the form.
    jest.useFakeTimers();
    try {
      await fireEvent.press(screen.getByTestId('split-new-suggest'));
      await act(async () => { jest.advanceTimersByTime(1000); });
    } finally {
      jest.useRealTimers();
    }
    expect(screen.getByText('Each day starts with suggestions you can change.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create split'));
    const v = new SplitStore(mockRepository as never).view()!;
    expect(v.def).toMatchObject({ key: 'custom', name: 'My two days', mode: 'rotate' });
    expect(v.days.map(d => [d.name, d.focus])).toEqual([['Chest day', ['Chest']], ['Day 2', []]]);
    expect(v.days[0].exercises.map(e => e.name)).toEqual(['Bench Press', 'Incline Dumbbell Press']);
    expect(v.days[1].exercises).toEqual([]);
  });
});

describe('the Today card', () => {
  test('L: Today, the day, its first three exercises with what each came to last, how many more, and Start', async () => {
    const store = await chooseUpperLower();
    const v = store.view()!, day = v.days[v.now.focus];
    await render(<Today />, { wrapper });
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText(day.name)).toBeTruthy();
    expect(screen.getByText(new RegExp(`^${day.exercises.length} exercises · about \\d+ min$`))).toBeTruthy();
    const list = within(screen.getByTestId('today-card-exercises'));
    for (const e of day.exercises.slice(0, 3)) expect(list.getByText(exLabel(e.name))).toBeTruthy();
    // Nothing logged yet, so each says New; the rest are counted, not listed.
    expect(list.getAllByText('New')).toHaveLength(3);
    if (day.exercises.length > 3) {
      expect(list.queryByText(exLabel(day.exercises[3].name))).toBeNull();
      expect(list.getByText(`and ${day.exercises.length - 3} more`)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: `Start ${day.name}` })).toBeTruthy();
    expect(screen.queryByText('Nothing in progress')).toBeNull();
  });
  test('a new day that lands on today, or a switch on the track, redraws the same card in place with motion on', async () => {
    const store = await chooseUpperLower();
    store.setMode('weekdays');
    const wd = weekdayOfToday(store.view()!.today);
    store.setWeekday(wd, -1);
    await render(<><Today motion /><SplitScreen /></>, { wrapper });
    const card = screen.getByTestId('today-card');
    expect(within(card).getByText('Rest day')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-add-day'));
    if (store.view()!.def.week[wd] < 0) await act(() => { store.setWeekday(wd, store.view()!.days.length - 1); });
    const added = store.view()!.days.at(-1)!;
    expect(within(card).getByText(added.name)).toBeTruthy();
    expect(screen.getByTestId('today-card')).toBe(card);
    await act(() => { store.addExercises(added.routineId, ['Bench press']); });
    await act(() => { store.trackPick(0); });
    expect(screen.getByRole('button', { name: `Start ${store.view()!.days[0].name}` })).toBeTruthy();
    expect(screen.getByTestId('today-card')).toBe(card);
  });
  test('a name changed on its own saves when the page closes mid-edit: the split, a day, and the split sheet', async () => {
    const store = await chooseUpperLower();
    // Done or back while still typing never blurs the field.
    let view = await render(<SplitScreen />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-name'), 'Winter split');
    expect(store.view()!.def.name).not.toBe('Winter split');
    await view.unmount();
    expect(store.view()!.def.name).toBe('Winter split');
    const routine = store.view()!.days[0].routineId;
    view = await render(<SplitDayScreen routineId={routine} />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-day-name'), 'Chest and back');
    await view.unmount();
    expect(store.view()!.days[0].name).toBe('Chest and back');
    view = await render(<SplitSheet />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-sheet-name'), 'Cut block');
    await view.unmount();
    expect(store.view()!.def.name).toBe('Cut block');
    // Nothing changed, nothing written: the same name and an emptied field keep the name.
    view = await render(<SplitScreen />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-name'), '   ');
    await view.unmount();
    expect(store.view()!.def.name).toBe('Cut block');
  });
  test('a name typed mid-edit never lands on another split or day: one picked mid-edit, or a day removed mid-edit', async () => {
    jest.useFakeTimers();
    const store = await chooseUpperLower();
    let view = await render(<SplitSheet start={{ t: 'new', step: 'tpl' }} />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-tpl-ppl'));
    await fireEvent.press(screen.getByText('Use Push Pull Legs, 3 days'));
    await view.unmount();
    // Typing the split's name, then picking the other saved split: the one picked keeps its own name.
    view = await render(<SplitSheet />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-sheet-name'), 'Cut block');
    await fireEvent.press(screen.getByTestId('split-use-1'));
    await view.unmount();
    expect(store.view()!.def.name).toBe('Upper Lower');
    expect(store.splits().map(x => x.name)).not.toContain('Cut block');
    // The same on the split's page.
    view = await render(<SplitScreen />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-name'), 'Winter split');
    await act(async () => { store.switchTo(store.splits()[1].id); });
    await view.unmount();
    expect(store.view()!.def.name).toBe('Push Pull Legs');
    expect(store.splits().map(x => x.name)).not.toContain('Winter split');
    // Typing a day's name, then Remove from split: the day that moves into its place keeps its name.
    const before = store.view()!.days.map(d => d.name);
    view = await render(<SplitDayScreen routineId={store.view()!.days[0].routineId} />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-day-name'), 'Chest and back');
    await fireEvent.press(screen.getByTestId('split-remove-day'));
    await view.unmount();
    expect(store.view()!.days.map(d => d.name)).toEqual(before.slice(1));
  });
  test('a rest day says so, names the next day and offers it anyway, with no exercises listed', async () => {
    const store = await chooseUpperLower();
    store.setRest(store.view()!.now.focus, true);
    const v = store.view()!;
    expect(v.now.kind).toBe('rest');
    await render(<Today />, { wrapper });
    expect(screen.getByText('Rest day')).toBeTruthy();
    expect(screen.queryByTestId('today-card-exercises')).toBeNull();
    const next = new TrainingData(mockRepository as never).plan().next!;
    expect(screen.getByText(`Next up: ${next.name}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: `Train ${next.name} anyway` })).toBeTruthy();
  });
  test('the whole tile says what the card shows, and a tap starts the day as Start does', async () => {
    const store = await chooseUpperLower();
    const v = store.view()!, day = v.days[v.now.focus], n = day.exercises.length;
    await render(<Today />, { wrapper });
    const said = day.exercises.slice(0, 3).map(e => `${exLabel(e.name)}, new`).join('; ');
    expect(sessionTileLabel.get()).toBe(`Today, ${day.name}, ${n} exercises, about ${new TrainingData(mockRepository as never).estimate(new TrainingData(mockRepository as never).plan().next!)} minutes. Chest, back, shoulders. ${said}.${n > 3 ? ` and ${n - 3} more.` : ''} Start ${day.name}`);
    expect(sessionTileLabel.whole).toBe(true);
    expect(sessionTileLabel.action!()).toBe(`Start ${day.name}`);
    push.mockClear();
    await act(async () => { openSession(); });
    expect(new WorkoutStore(mockRepository as never).active()?.data.name).toBe(day.name);
    expect(push).toHaveBeenCalledWith('/workout');
  });
  test('on the page the tile is one button with those words in place of "Workout in progress. Resume workout"', async () => {
    await chooseUpperLower();
    resetTileStores();
    const data: Record<string, unknown> = {};
    const storage = { owner: 'today-owner', localGet: <T,>(k: string) => data[k] as T | undefined, localSave: (k: string, x: unknown) => { data[k] = x; } } as TileStorage;
    await render(<TileGrid page="training" storage={storage} />, { wrapper });
    expect(screen.queryByLabelText(/^Workout in progress\. /)).toBeNull();
    const tile = screen.getByLabelText(/^Today, Upper A, \d+ exercises, about \d+ minutes\. .* Start Upper A$/);
    push.mockClear();
    await fireEvent.press(tile);
    expect(new WorkoutStore(mockRepository as never).active()?.data.name).toBe('Upper A');
    expect(push).toHaveBeenCalledWith('/workout');
    // Going now, it reads as the workout and resumes it.
    await act(async () => {});
    expect(sessionTileLabel.get()).toMatch(/^Upper A in progress, 0 of \d+ sets done\. Resume Upper A$/);
    push.mockClear();
    await fireEvent.press(screen.getByLabelText(/^Upper A in progress/));
    expect(push).toHaveBeenCalledWith('/workout');
  });
  test('a rest day reads as today\'s rest, and the tap trains the next day anyway', async () => {
    const store = await chooseUpperLower();
    store.setRest(store.view()!.now.focus, true);
    const next = new TrainingData(mockRepository as never).plan().next!;
    await render(<Today />, { wrapper });
    expect(screen.getByText('Today')).toBeTruthy();
    expect(sessionTileLabel.get()).toBe(`Today, rest day. Next up: ${next.name}. Train ${next.name} anyway`);
    expect(sessionTileLabel.action!()).toBe(`Train ${next.name} anyway`);
    await act(async () => { openSession(); });
    expect(new WorkoutStore(mockRepository as never).active()?.data.name).toBe(next.name);
  });
  test('M keeps the short form', async () => {
    await chooseUpperLower();
    await render(<Today size="M" />, { wrapper });
    expect(screen.getByText('Nothing in progress')).toBeTruthy();
    expect(screen.queryByTestId('today-card')).toBeNull();
    expect(sessionTileLabel.get()).toMatch(/^Nothing in progress\. Upper A, Today · \d+ exercises · about \d+ min\. Start Upper A$/);
  });
});

describe('the tracker', () => {
  test('L: the split and how it runs, Edit, a station for each day with today marked, then back to the first, and nothing after', async () => {
    await chooseUpperLower();
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText('Upper Lower')).toBeTruthy();
    expect(screen.getByText('Your split')).toBeTruthy();
    expect(screen.getByText('Rotates in order · 4 days')).toBeTruthy();
    // A station for each day, in order; then back to the first.
    for (let i = 0; i < 4; i++) expect(screen.getByTestId(`split-station-${i}`)).toBeTruthy();
    for (const n of ['Upper A', 'Lower A', 'Upper B', 'Lower B']) expect(screen.getByText(n)).toBeTruthy();
    expect(screen.getByText('Then back to Upper A')).toBeTruthy();
    // As drawn, the card ends with that line: the week count lives on the editor, not here.
    expect(screen.queryByLabelText(/of \d+ this week/)).toBeNull();
    // Rotate in order never names a weekday, and nothing here plans sets or reps.
    expect(screen.queryByText(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/)).toBeNull();
    expect(screen.queryByText(/\bsets?\b|\breps?\b|\d+\s*×\s*\d+/i)).toBeNull();
    // VoiceOver reads the tile as one button (the host's): the track's days switch by touch and by the tile's actions
    // (splits-track.test), never as buttons of their own, and Edit is its label.
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('Edit', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Change today')).toBeNull();
  });
  test('the whole tile opens the editor, and VoiceOver reads it as Edit with the split\'s name and today', async () => {
    await chooseUpperLower();
    const view = await render(<Tile size="M" />, { wrapper });
    openSplit();
    expect(push).toHaveBeenLastCalledWith('/training/plan');
    expect(splitTileLabel.get()).toBe('Edit Upper Lower. Rotates in order · 4 days. Upper A, today');
    await view.unmount();
  });
  test('M and S: the stations, and no buttons of their own', async () => {
    await chooseUpperLower();
    let view = await render(<Tile size="M" />, { wrapper });
    expect(screen.getByText('Rotates in order · 4 days')).toBeTruthy();
    expect(screen.getByTestId('split-station-0')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText(/^Then back to /)).toBeNull();
    await view.unmount();
    view = await render(<Tile size="S" />, { wrapper });
    expect(screen.getByText('Upper A')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    await view.unmount();
  });
  test('a rest day is a station with a moon, and keeps its place', async () => {
    const store = await chooseUpperLower();
    store.setRest(1, true);
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText('Rotates in order · 3 days and a rest')).toBeTruthy();
    // Lower A keeps its name and place as a rest day; the training days are numbered 1 to 3 around it.
    expect(screen.getByText('Lower A')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.queryByText('4')).toBeNull();
  });
  test('Set weekdays: Monday to Sunday with today marked', async () => {
    const store = await chooseUpperLower();
    store.setMode('weekdays');
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText(/^Set weekdays · 4 a week$/)).toBeTruthy();
    for (let k = 0; k < 7; k++) expect(screen.getByTestId(`split-station-${k}`)).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('Change today', () => {
  test('a planned day: swap, skip and freestyle, each a tile with a short title', async () => {
    const store = await chooseUpperLower();
    expect(today().map(a => a.label)).toEqual(['Swap for another day', 'Skip Upper A, do it next time', 'Freestyle instead']);
    expect(today().map(a => a.short)).toEqual(['Swap day', 'Skip', 'Freestyle']);
    // Skip: the day waits and is the next session.
    doToday('Skip Upper A, do it next time');
    expect(toast).toHaveBeenLastCalledWith('Upper A waits for tomorrow', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    let v = store.view()!;
    expect(v.now).toMatchObject({ kind: 'skipped', focus: 0 });
    // Skipped: Train today puts it back on, Change next day and Freestyle today stay offered.
    expect(today().map(a => a.label)).toEqual(['Train today: Upper A', 'Change next day', 'Freestyle today']);
    expect(today().map(a => a.short)).toEqual(['Train today', 'Change next', 'Freestyle']);
    doToday('Train today: Upper A');
    expect(toast).toHaveBeenLastCalledWith('Upper A is on for today', expect.anything());
    v = store.view()!;
    expect(v.now).toMatchObject({ kind: 'planned', focus: 0 });
  });
  test('Undo puts a skip back', async () => {
    const store = await chooseUpperLower();
    doToday('Skip Upper A, do it next time');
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
    doToday('Freestyle instead');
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
    expect(today().map(a => a.label)).toEqual(['Resume Upper A', 'Change next day (Lower A)']);
    expect(today().map(a => a.short)).toEqual(['Resume', 'Change next']);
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
  test('the page: rename in place, the days in order with today marked, and a day opens', async () => {
    const store = await chooseUpperLower();
    await render(<SplitScreen />, { wrapper });
    expect(screen.getByDisplayValue('Upper Lower')).toBeTruthy();
    expect(screen.getByText('Rotates in order · 4 days')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('split-name'), 'My Upper Lower');
    await fireEvent(screen.getByTestId('split-name'), 'submitEditing');
    expect(store.view()!.def.name).toBe('My Upper Lower');
    expect(screen.getByRole('button', { name: /^Upper A, Today, / })).toBeTruthy();
    // Today sits by the name (mockup v35); only the day that is up carries it.
    expect(screen.getByTestId('split-day-0-today')).toBeTruthy();
    expect(screen.queryByTestId('split-day-1-today')).toBeNull();
    await act11y(/^Lower A, /, 'activate');
    expect(push).toHaveBeenLastCalledWith({ pathname: '/training/split-day', params: { id: store.view()!.days[1].routineId } });
    // Planning shows no sets or reps.
    expect(screen.queryByText(/\d+\s*sets?\b|\d+\s*×\s*\d+|\breps?\b/i)).toBeNull();
  });
  test('days: delete one and the others stay, Undo, move, rest, and add a day and a rest day', async () => {
    const store = await chooseUpperLower();
    const names = () => store.view()!.days.map(d => d.rest ? 'Rest' : d.name);
    const exercises = () => store.view()!.days.filter(d => !d.rest).map(d => [d.name, d.exercises.map(e => e.name)]);
    const before = exercises();
    await render(<SplitScreen />, { wrapper });
    await act11y(/^Upper B, /, 'del');
    await act11y(/^Lower B, /, 'del');
    expect(names()).toEqual(['Upper A', 'Lower A']);
    // The days left keep every exercise.
    expect(exercises()).toEqual(before.filter(([n]) => n === 'Upper A' || n === 'Lower A'));
    expect(toast).toHaveBeenLastCalledWith('Removed Lower B', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(names()).toEqual(['Upper A', 'Lower A', 'Lower B']);
    await act11y(/^Lower B, /, 'moveUp');
    expect(names()).toEqual(['Upper A', 'Lower B', 'Lower A']);
    await act11y(/^Lower B, /, 'rest');
    expect(names()).toEqual(['Upper A', 'Rest', 'Lower A']);
    expect(toast).toHaveBeenLastCalledWith('Lower B is a rest day', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(names()).toEqual(['Upper A', 'Lower B', 'Lower A']);
    await fireEvent.press(screen.getByTestId('split-add-rest'));
    expect(names().at(-1)).toBe('Rest');
    expect(toast).toHaveBeenLastCalledWith('Added a rest day', expect.anything());
    await fireEvent.press(screen.getByTestId('split-add-day'));
    expect(names()).toHaveLength(5);
    expect(toast).toHaveBeenLastCalledWith('Added a day', expect.anything());
    // Adding a day stays on the editor.
    expect(push).not.toHaveBeenCalled();
  });
  test('how it runs: rotate with sessions a week, or set weekdays with a sheet for each weekday', async () => {
    const store = await chooseUpperLower();
    await render(<SplitScreen />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-per-week-more'));
    expect(store.view()!.def.perWeek).toBe(5);
    await fireEvent.press(screen.getByTestId('split-mode-weekdays'));
    expect(store.view()!.def.mode).toBe('weekdays');
    expect(screen.queryByTestId('split-per-week')).toBeNull();
    await fireEvent.press(screen.getByTestId('sx-wd-0'));
    expect(screen.getByText('What should Monday train?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-cell-rest'));
    expect(store.view()!.def.week[0]).toBe(-1);
    // Another weekday while it is open: the same sheet, now about Tuesday.
    await fireEvent.press(screen.getByTestId('sx-wd-1'));
    expect(screen.getByText('What should Tuesday train?')).toBeTruthy();
    expect(screen.getAllByTestId('split-cell')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('split-cell-2'));
    expect(store.view()!.def.week[1]).toBe(2);
    await fireEvent.press(screen.getByTestId('split-mode-rotate'));
    expect(store.view()!.def.mode).toBe('rotate');
  });
  // Will, Dec 10, on the split editor's old swipe: "when i swipe to delete a day or workout it just kinda disappears". Its
  // rows use the shared SwipeRow now, whose actions sit under the row, out of VoiceOver's way until the row is open.
  test("the split editor's rows swipe with the shared swipe: its actions sit under the row, hidden until it opens", async () => {
    await chooseUpperLower();
    await render(<SplitScreen />, { wrapper });
    const del = screen.getByTestId('split-day-0-del', { includeHiddenElements: true });
    expect(del.props.accessibilityLabel).toBe('Remove');
    expect(screen.queryByTestId('split-day-0-del')).toBeNull();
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
  test('a day that is not today reads its number in the order, as the day page in v35 does', async () => {
    const store = await chooseUpperLower();
    const v = store.view()!, at = v.days.findIndex((d, i) => i > 0 && !d.rest);
    const n = v.days.slice(0, at + 1).filter(d => !d.rest).length;
    await render(<SplitDayScreen routineId={v.days[at].routineId} />, { wrapper });
    expect(screen.getByText(new RegExp(`^Day ${n} · \\d+ exercises · about \\d+ min$`))).toBeTruthy();
    expect(screen.queryByText(/Tomorrow|In \d+ days/)).toBeNull();
  });
  test('an exercise row in v35: last result as weight, unit and reps, the Unilateral tag by the name, a Training bar while open', async () => {
    expect(lastLine({ weight: 70, reps: 10, unit: 'lb' })).toBe('70 lb × 10');
    expect(lastLine({ weight: 0, reps: 12, unit: 'kg' })).toBe('BW × 12');
    expect(lastLine(undefined)).toBe('New');
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId, rows = store.workout.templateExercises(routine);
    store.workout.repo.localSave(`routineUnilateral:${rows[1].id}`, true);
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    expect(screen.getByTestId('split-ex-1-uni')).toBeTruthy();
    expect(screen.queryByTestId('split-ex-0-uni')).toBeNull();
    expect(screen.queryByTestId('split-ex-0-open')).toBeNull();
    await act11y(new RegExp(`^${exLabel(rows[0].data.exercise as string)}, `), 'activate');
    expect(screen.getByTestId('split-ex-0-open')).toBeTruthy();
    expect(screen.getAllByText('Unilateral')).toHaveLength(2); // the tag, and the open row's switch
  });
  test('a day: rename it, last results not sets, one side, remove with Undo, and delete the day', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId, rows = () => store.workout.templateExercises(routine);
    const ids = rows().map(r => r.id), one = rows().find(r => r.data.exercise !== 'Bench Press')!;
    store.workout.repo.localSave(`routineUnilateral:${one.id}`, true);
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    expect(screen.getByDisplayValue('Upper A')).toBeTruthy();
    expect(screen.getByText(/^Today · 6 exercises · about \d+ min$/)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('split-day-name'), 'Push');
    await fireEvent(screen.getByTestId('split-day-name'), 'submitEditing');
    expect(store.view()!.days[0].name).toBe('Push');
    // Each exercise shows its last result (none yet: New), never planned sets or reps.
    expect(screen.getAllByText('New').length).toBe(6);
    expect(screen.queryByText(/\d+\s*sets?\b|\d+\s*×\s*\d+\s*[–-]/i)).toBeNull();
    expect(screen.getByText('Unilateral')).toBeTruthy();
    // A tap opens the row: the Unilateral switch (as in mockup v35: "Log each side on its own"), swap, remove.
    await act11y(/^Bench press, /, 'activate');
    expect(screen.getByText('Log each side on its own')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-one-0'));
    const bench = rows().find(r => r.data.exercise === 'Bench Press')!;
    expect(store.workout.repo.localGet(`routineUnilateral:${bench.id}`)).toBe(true);
    await fireEvent.press(screen.getByTestId('split-one-0'));
    await fireEvent.press(screen.getByTestId('split-ex-0-xdel'));
    expect(rows().map(r => String(r.data.exercise))).not.toContain('Bench Press');
    expect(toast).toHaveBeenLastCalledWith('Removed Bench press', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    // Undo puts every exercise back as it was, one side at a time included.
    expect(rows().map(r => r.id)).toEqual(ids);
    expect(store.workout.repo.localGet(`routineUnilateral:${one.id}`)).toBe(true);
    await act11y(/^Barbell row, /, 'moveUp');
    expect(rows().map(r => String(r.data.exercise)).slice(0, 2)).toEqual(['Barbell Row', 'Bench Press']);
    await fireEvent.press(screen.getByTestId('split-remove-day'));
    expect(router.back).toHaveBeenCalled();
    expect(store.view()!.days.map(d => d.name)).toEqual(['Lower A', 'Upper B', 'Lower B']);
    expect(toast).toHaveBeenLastCalledWith('Removed Push', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
  });
  test('a rest day: its place kept, its exercises kept for later, and back to training', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[1].routineId, kept = store.view()!.days[1].exercises.map(e => e.name);
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-rest-toggle'));
    expect(store.view()!.days[1].rest).toBe(true);
    expect(screen.getByTestId('split-rest-art')).toBeTruthy();
    expect(screen.queryByTestId('split-day-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('split-make-training'));
    expect(store.view()!.days[1].rest).toBe(false);
    expect(store.view()!.days[1].exercises.map(e => e.name)).toEqual(kept);
  });
  test('an added rest day made a training day keeps its page open on the new day, and Undo brings the rest day back', async () => {
    const store = await chooseUpperLower();
    const { index } = store.addDayWithUndo(true, '');
    const restId = store.view()!.days[index].routineId;
    expect(restId.startsWith('rest:')).toBe(true);
    await render(<SplitDayScreen routineId={restId} />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-make-training'));
    const trained = store.view()!.days[index];
    expect(trained.rest).toBe(false);
    expect(trained.routineId).not.toBe(restId);
    expect(screen.queryByTestId('split-rest-art')).toBeNull();
    expect(screen.getByTestId('split-day-name')).toBeTruthy();
    const undo = (toast.mock.calls.at(-1)![1] as { action: { onAction: () => void } }).action;
    await act(async () => { undo.onAction(); });
    expect(store.view()!.days[index].routineId).toBe(restId);
    expect(screen.getByTestId('split-rest-art')).toBeTruthy();
  });
  test('Swap on a day: same muscle first, a tap on another exercise moves the open sheet to it, and Undo', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    await act11y(/^Bench press, /, 'swap');
    expect(screen.getByText('Swap Bench press')).toBeTruthy();
    expect(screen.getByText('Suggested for chest')).toBeTruthy();
    const sheetHost = screen.getByTestId('split-sheet-swap');
    // With Swap open, tapping another exercise swaps that one instead, in the same sheet.
    await act11y(/^Barbell row, /, 'activate');
    expect(screen.getByText('Swap Barbell row')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Barbell row, / }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.queryByText('Swap Bench press')).toBeNull();
    expect(screen.getByTestId('split-sheet-swap')).toBe(sheetHost);
    await fireEvent.press(within(screen.getByTestId('split-swap-suggested')).getAllByRole('button')[0]);
    const now = store.view()!.days[0].exercises[1].name;
    expect(now).not.toBe('Barbell Row');
    expect(toast.mock.calls.at(-1)![0]).toMatch(/^Swapped Barbell row for /);
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(store.view()!.days[0].exercises[1].name).toBe('Barbell Row');
  });
  test('Add on a day: pick several, search and filter, already in it is not offered', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    await render(<SplitDayScreen routineId={routine} />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-add-exercise-0'));
    expect(screen.getByText('to Upper A')).toBeTruthy();
    expect(screen.getByTestId('split-add-Bench Press')).toBeDisabled();
    expect(screen.getByTestId('split-add-go')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('split-filter-Legs'));
    expect(screen.queryByTestId('split-add-Bench Press')).toBeNull();
    await fireEvent.press(screen.getAllByRole('checkbox').find(n => !n.props.accessibilityState?.disabled)!);
    await fireEvent.press(screen.getByTestId('split-filter-All'));
    await fireEvent.changeText(screen.getByTestId('split-picker-search'), 'cable fly');
    await fireEvent.press(screen.getAllByRole('checkbox', { name: /Cable/ })[0]);
    expect(screen.getByText('Add 2 exercises')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-add-go'));
    expect(store.view()!.days[0].exercises).toHaveLength(8);
    expect(toast).toHaveBeenLastCalledWith('Added 2 exercises', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(store.view()!.days[0].exercises).toHaveLength(6);
  });
  test('the sheets on their own (a route): Swap and Add for a day', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    let view = await render(<SplitSwapSheet routine={routine} index="0" />, { wrapper });
    expect(screen.getByText('Swap Bench press')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('split-swap-suggested')).getAllByRole('button')[0]);
    expect(store.view()!.days[0].exercises[0].name).not.toBe('Bench Press');
    expect(router.back).toHaveBeenCalled();
    await view.unmount();
    view = await render(<SplitAddSheet routine={routine} />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('split-picker-search'), 'cable fly');
    await fireEvent.press(screen.getAllByRole('checkbox', { name: /Cable/ })[0]);
    await fireEvent.press(screen.getByTestId('split-add-go'));
    expect(store.view()!.days[0].exercises).toHaveLength(7);
    await view.unmount();
  });
  test('mid-workout: an added or swapped exercise is for today, and the strip keeps it in the day, undoes, or goes away', async () => {
    const store = await chooseUpperLower();
    const day = store.view()!.days[0], repo = store.workout.repo;
    startSplitDay(repo, day.routineId);
    const session = store.workout.active()!;
    let view = await render(<SplitAddSheet session={session.id} />, { wrapper });
    expect(screen.getByText('to today’s workout')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('split-picker-search'), 'cable fly');
    await fireEvent.press(screen.getAllByRole('checkbox', { name: /Cable/ })[0]);
    await fireEvent.press(screen.getByTestId('split-add-go'));
    await view.unmount();
    const added = store.workout.entries(session.id).at(-1)!, name = String(added.data.exercise);
    expect(splitNotes(repo, session.id)[added.id]).toEqual({ kind: 'add', choice: 'today' });
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(name);
    view = await render(<SplitStrip repo={repo} sessionId={session.id} entryId={added.id} names={[name]} day={day.name} note={splitNotes(repo, session.id)[added.id]} />, { wrapper });
    // Tagged Today only on the line under it, with a quiet Save to the day for next time (no bright button, no pop-up).
    expect(screen.getByText('Today only')).toBeTruthy();
    expect(screen.getByText('Upper A itself stays as it is.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save to Upper A for next time' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-strip-split'));
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).toContain(name);
    await view.rerender(<SplitStrip repo={repo} sessionId={session.id} entryId={added.id} names={[name]} day={day.name} note={splitNotes(repo, session.id)[added.id]} />);
    expect(screen.getByText('Upper A updated')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-strip-undo'));
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(name);
    expect(splitNotes(repo, session.id)[added.id]).toMatchObject({ choice: 'today' });
    await view.rerender(<SplitStrip repo={repo} sessionId={session.id} entryId={added.id} names={[name]} day={day.name} note={splitNotes(repo, session.id)[added.id]} />);
    // The X keeps it for today and the strip goes; the day is untouched.
    await fireEvent.press(screen.getByTestId('split-strip-today'));
    expect(splitNotes(repo, session.id)[added.id]).toMatchObject({ choice: 'today', dismissed: true });
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(name);
    await view.unmount();
    // A swap: today only, then Update the day puts the new one where the old one was.
    const bench = store.workout.entries(session.id).find(e => e.data.exercise === 'Bench Press')!;
    view = await render(<SplitSwapSheet entry={bench.id} />, { wrapper });
    expect(screen.getByText(/ · today$/)).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('split-swap-suggested')).getAllByRole('button')[0]);
    await view.unmount();
    const swapped = store.workout.entries(session.id).find(e => e.id === bench.id)!, to = String(swapped.data.exercise);
    expect(to).not.toBe('Bench Press');
    const benchRow = store.rowsOf(day.routineId)[0].id, benchWas = store.rowsOf(day.routineId)[0];
    expect(splitNotes(repo, session.id)[bench.id]).toEqual({ kind: 'swap', from: 'Bench Press', choice: 'today', row: benchRow, before: benchWas });
    expect(store.rowsOf(day.routineId)[0].exercise).toBe('Bench Press');
    await render(<SplitStrip repo={repo} sessionId={session.id} entryId={bench.id} names={[to]} day={day.name} note={splitNotes(repo, session.id)[bench.id]} />, { wrapper });
    expect(screen.getByText('Today only')).toBeTruthy();
    expect(screen.getByText('In place of Bench press.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-strip-split'));
    expect(store.rowsOf(day.routineId)[0].exercise).toBe(to);
    // Swapped again before any set: what was saved to the day stays saved; the new one is today only, in its place.
    const savedRow = store.rowsOf(day.routineId)[0].id, savedWas = store.rowsOf(day.routineId)[0];
    const again = await render(<SplitSwapSheet entry={bench.id} />, { wrapper });
    await fireEvent.press(within(screen.getByTestId('split-swap-suggested')).getAllByRole('button').find(n => !String(n.props.accessibilityLabel ?? '').startsWith(exLabel(to)) && !String(n.props.accessibilityLabel ?? '').startsWith('Bench'))!);
    await again.unmount();
    const third = String(store.workout.entries(session.id).find(e => e.id === bench.id)!.data.exercise);
    expect([to, 'Bench Press']).not.toContain(third);
    expect(splitNotes(repo, session.id)[bench.id]).toEqual({ kind: 'swap', from: to, choice: 'today', row: savedRow, before: savedWas });
    expect(store.rowsOf(day.routineId)[0].exercise).toBe(to);
    chooseNote(repo, session.id, bench.id, 'split');
    expect(store.rowsOf(day.routineId)[0].exercise).toBe(third);
    expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain(to);
  });
  test('Your splits: switch, delete one not in use with Undo, and a new one from a template or from scratch', async () => {
    const store = await chooseUpperLower();
    const view = await render(<SplitScreen />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-new'));
    expect(screen.getByText('Start from a template, then make it yours.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-tpl-size-ppl-6'));
    await fireEvent.press(screen.getByTestId('split-tpl-use-ppl'));
    expect(store.view()!.def.name).toBe('Push Pull Legs');
    expect(store.view()!.days).toHaveLength(6);
    expect(toast).toHaveBeenLastCalledWith('Started Push Pull Legs', expect.anything());
    await fireEvent.press(screen.getByTestId('split-new'));
    await fireEvent.press(screen.getByTestId('split-scratch'));
    expect(store.view()!.def.name).toBe('My split');
    expect(store.view()!.days.map(d => d.name)).toEqual(['Day 1']);
    expect(store.splits()).toHaveLength(3);
    // Switching keeps every split; deleting one not in use asks nothing and offers Undo.
    const ul = store.splits().findIndex(x => x.name === 'Upper Lower');
    await fireEvent.press(screen.getByTestId(`split-use-${ul}`));
    expect(store.view()!.def.name).toBe('Upper Lower');
    const ppl = store.splits().findIndex(x => x.name === 'Push Pull Legs');
    await fireEvent.press(screen.getByTestId(`split-del-${ppl}`));
    expect(store.splits().map(x => x.name)).not.toContain('Push Pull Legs');
    await act(() => (toast.mock.calls.at(-1)![1].action.onAction as () => void)());
    expect(store.splits().map(x => x.name)).toContain('Push Pull Legs');
    // The split in use has no delete.
    expect(screen.queryByTestId(`split-del-${store.splits().findIndex(x => x.active)}`)).toBeNull();
    await view.unmount();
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
    await fireEvent.press(screen.getByRole('button', { name: 'Change split' }));
    jest.advanceTimersByTime(400);
    expect(push).toHaveBeenLastCalledWith('/training/split-library');
    jest.useRealTimers();
  });
  test('the day in progress carries Today in the Days list, and each day lists all its muscles capitalised (mockup v42)', async () => {
    const store = await chooseUpperLower();
    const day = store.view()!.days[2];
    startSplitDay(store.workout.repo, day.routineId);
    expect(store.view()!.now).toMatchObject({ kind: 'live', focus: 2 });
    await render(<SplitScreen />, { wrapper });
    expect(screen.getByTestId('split-day-2-today')).toBeTruthy();
    expect(screen.queryByTestId('split-day-0-today')).toBeNull();
    const muscles = dayMuscles(store, day.exercises.map(e => e.name));
    // More than three, every one capitalised: the old line stopped at three and lowercased the rest.
    expect(muscles.length).toBeGreaterThan(3);
    expect(screen.getAllByText(muscles.join(', ')).length).toBeGreaterThan(0);
  });
});

describe('the review: actions without gestures, how it runs, and the batch line', () => {
  test('Days move in place: no Manage button or mode, no reorder hints, a handle on every day, and Move earlier or later as actions', async () => {
    const store = await chooseUpperLower();
    const view = await render(<SplitScreen />, { wrapper });
    // Will, Dec 13: reorder by dragging the handles right there; no separate Manage screen, button or mode.
    expect(screen.queryByText('Manage')).toBeNull();
    expect(screen.queryByTestId('split-manage')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage days' })).toBeNull();
    expect(screen.queryByText('Hold to reorder')).toBeNull();
    expect(screen.queryByText(/Tap Manage/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move .* (earlier|later)$/ })).toBeNull();
    for (const i of [0, 1, 2, 3]) expect(screen.getByTestId(`split-day-${i}-grip`, { includeHiddenElements: true })).toBeTruthy();
    // VoiceOver: the first can't go earlier and the last can't go later; the others move by their row's own actions.
    const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
    const names = (name: string) => (row(name).props.accessibilityActions as { name: string }[]).map(x => x.name);
    expect(names('Upper A')).not.toContain('moveUp');
    expect(names('Lower B')).not.toContain('moveDown');
    await fireEvent(row('Upper A'), 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } });
    expect(store.view()!.days.map(d => d.name)).toEqual(['Lower A', 'Upper A', 'Upper B', 'Lower B']);
    // Removing stays on the row: its swipe action (also a VoiceOver action), with Undo.
    await fireEvent(row('Lower B'), 'accessibilityAction', { nativeEvent: { actionName: 'del' } });
    expect(store.view()!.days.map(d => d.name)).toEqual(['Lower A', 'Upper A', 'Upper B']);
    expect(toast).toHaveBeenLastCalledWith('Removed Lower B', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    expect(screen.queryByTestId('split-day-3')).toBeNull();
    await act(async () => { toast.mock.calls.at(-1)![1].action.onAction(); });
    expect(row('Lower B')).toBeTruthy();
    expect(store.view()!.days.map(d => d.name)).toEqual(['Lower A', 'Upper A', 'Upper B', 'Lower B']);
    // Sessions a week is a pace: removing days never changes it.
    expect(store.view()!.def.perWeek).toBe(4);
    await view.unmount();
  });
  test('renaming: a tap anywhere on the name row, the pencil included, starts editing the name in place', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    for (const [ui, id] of [[<SplitScreen key="s" />, 'split-name'], [<SplitDayScreen key="d" routineId={routine} />, 'split-day-name']] as const) {
      const view = await render(ui, { wrapper });
      const focus = jest.spyOn(TextInput.prototype as unknown as { focus: () => void }, 'focus');
      focus.mockClear();
      // The whole row (the pencil and the space beside the name) takes the tap and focuses the field.
      expect(within(screen.getByTestId(`${id}-row`)).getByTestId(id)).toBeTruthy();
      await fireEvent.press(screen.getByTestId(`${id}-row`));
      expect(focus).toHaveBeenCalledTimes(1);
      await view.unmount();
    }
  });
  test('a refused Undo says so and keeps the newer change', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId;
    const undo = store.swapExercise(routine, 0, 'Dumbbell Bench Press');
    store.removeExercise(routine, 0);
    const { undoToast } = jest.requireActual('../src/features/splits/ui') as typeof import('../src/features/splits/ui');
    undoToast('Swapped', undo);
    toast.mock.calls.at(-1)![1].action.onAction();
    expect(toast).toHaveBeenLastCalledWith('Not undone. That was changed again since.', expect.objectContaining({ color: 'warning' }));
  });
  test('how it runs says what a missed day does, and switching modes keeps the weekdays set', async () => {
    const store = await chooseUpperLower();
    const view = await render(<SplitScreen />, { wrapper });
    expect(screen.getByTestId('split-miss-line').props.children).toMatch(/^Miss a day and it waits/);
    await fireEvent.press(screen.getByTestId('split-mode-weekdays'));
    expect(screen.getByTestId('split-miss-line').props.children).toMatch(/Your weekdays stay as you set them/);
    await act(async () => { store.setWeekday(6, 1); });
    const week = store.def()!.week.slice();
    await act(async () => { store.setMode('rotate'); });
    expect(screen.getByTestId('split-miss-line').props.children).toMatch(/^Miss a day and it waits/);
    await act(async () => { store.setMode('weekdays'); });
    expect(screen.getByTestId('split-miss-line').props.children).toMatch(/Your weekdays stay as you set them/);
    expect(store.def()!.week).toEqual(week);
    await view.unmount();
  });
  test('Change today opens inside the Today card: tiles, then Change split; Done or an action closes it', async () => {
    jest.useFakeTimers();
    const store = await chooseUpperLower();
    const view = await render(<SplitScreen />, { wrapper });
    const btn = () => screen.getByTestId('split-change');
    const tray = () => screen.getByTestId('split-today-tray', { includeHiddenElements: true });
    expect(btn().props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId('split-today-skip')).toBeNull();
    await fireEvent.press(btn());
    expect(sheet).not.toHaveBeenCalled();
    expect(btn().props.accessibilityState).toMatchObject({ expanded: true });
    expect(tray().props.accessibilityElementsHidden).toBe(false);
    expect(screen.getByRole('button', { name: 'Skip Upper A, do it next time' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Swap for another day' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change split' })).toBeTruthy();
    // Editing the split is this screen: the tray does not offer it again.
    expect(screen.queryByRole('button', { name: 'Edit Upper Lower' })).toBeNull();
    // A second tap closes it, and the closed tray is hidden from VoiceOver.
    await fireEvent.press(btn());
    expect(btn().props.accessibilityState).toMatchObject({ expanded: false });
    expect(tray().props.accessibilityElementsHidden).toBe(true);
    // An action closes the tray first, then runs.
    await fireEvent.press(btn());
    await fireEvent.press(screen.getByTestId('split-today-skip'));
    expect(btn().props.accessibilityState).toMatchObject({ expanded: false });
    expect(store.view()!.now).toMatchObject({ kind: 'planned' });
    await act(() => { jest.advanceTimersByTime(300); });
    expect(store.view()!.now).toMatchObject({ kind: 'skipped' });
    await fireEvent.press(btn());
    await fireEvent.press(screen.getByTestId('split-today-split'));
    await act(() => { jest.advanceTimersByTime(300); });
    // Mockup v42: Change split opens the Change split library, not the split's own sheet.
    expect(push).toHaveBeenLastCalledWith('/training/split-library');
    await view.unmount();
    jest.useRealTimers();
  });
  test('Set weekdays with no day on today: the row reads Today, Rest day, and Change today still offers the rest-day actions', async () => {
    const store = await chooseUpperLower();
    store.setMode('weekdays');
    const v0 = store.view()!, wd = (new Date(`${v0.today}T12:00:00`).getDay() + 6) % 7;
    store.setWeekday(wd, -1);
    const v = store.view()!;
    expect(v.now.kind).toBe('rest');
    expect(v.now.focus).toBeGreaterThanOrEqual(0);
    const view = await render(<SplitScreen />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-change'));
    const next = v.days[v.now.focus].name;
    expect(screen.getByRole('button', { name: `Train today: ${next}` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change next day' })).toBeTruthy();
    expect(screen.getByTestId('split-today-name')).toHaveTextContent('Rest day');
    await view.unmount();
  });
  test('a day: exercises move in place with no Manage, remove from the open row, and Remove the day apart from Make it a rest day', async () => {
    const store = await chooseUpperLower();
    const routine = store.view()!.days[0].routineId, labels = () => store.rowsOf(routine).map(r => exLabel(r.exercise)), [first, second] = labels();
    const view = await render(<SplitDayScreen routineId={routine} />, { wrapper });
    expect(screen.getByRole('button', { name: 'Remove Upper A from the split' })).toBeTruthy();
    expect(screen.getByText('Make it a rest day')).toBeTruthy();
    expect(screen.queryByTestId('split-ex-manage')).toBeNull();
    expect(screen.queryByText('Manage')).toBeNull();
    expect(screen.queryByText('Hold to reorder')).toBeNull();
    expect(screen.getByTestId('split-ex-0-grip', { includeHiddenElements: true })).toBeTruthy();
    const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}\\b`) });
    await fireEvent(row(first), 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } });
    expect(labels().slice(0, 2)).toEqual([second, first]);
    // Tapping a row still opens it, and its Remove takes it out with Undo.
    await fireEvent(row(first), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    await fireEvent.press(screen.getByTestId('split-ex-1-xdel'));
    expect(labels()).not.toContain(first);
    expect(toast).toHaveBeenLastCalledWith(`Removed ${first}`, expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    await view.unmount();
  });
  test('several added at once share one line that names how many, and saves them all', async () => {
    const store = await chooseUpperLower();
    const day = store.view()!.days[0], repo = store.workout.repo;
    startSplitDay(repo, day.routineId);
    const session = store.workout.active()!;
    const view = await render(<SplitAddSheet session={session.id} />, { wrapper });
    for (const q of ['cable fly', 'face pull']) {
      await fireEvent.changeText(screen.getByTestId('split-picker-search'), q);
      await fireEvent.press(screen.getAllByRole('checkbox', { name: new RegExp(q, 'i') })[0]);
    }
    await fireEvent.press(screen.getByTestId('split-add-go'));
    await view.unmount();
    const added = store.workout.entries(session.id).slice(-2), notes = splitNotes(repo, session.id);
    expect(notes[added[0].id].batch).toBeTruthy();
    expect(notes[added[0].id].batch).toBe(notes[added[1].id].batch);
    await render(<SplitStrip repo={repo} sessionId={session.id} entryId={added[1].id} names={added.map(e => String(e.data.exercise))} day={day.name} note={notes[added[1].id]} />, { wrapper });
    expect(screen.getByText('2 exercises')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save 2 exercises to Upper A' }));
    const rows = store.rowsOf(day.routineId).map(r => r.exercise);
    for (const e of added) expect(rows).toContain(String(e.data.exercise));
  });
});

