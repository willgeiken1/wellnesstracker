// A workout left open (Mockup v45): Insight asks what to do with it when it opens, and its tile says the day it was in place
// of a running clock. Nothing is ended without a tap. Made-up workouts only.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ActionSheetIOS, Alert, AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { ThemeProvider, useTheme } from '../src/design/theme-provider';
import { LEFT_OPEN_AFTER_MS, WorkoutStore } from '../src/data/workout/store';
import { FRAMES } from '../src/features/tiles/geometry';
import type { TileSize } from '../src/features/tiles/types';
import { setCovered } from '../src/features/privacy-lock/covered';
import { LeftOpenPrompt, askLeftOpen, resetLeftOpenForTests } from '../src/features/workout/left-open-prompt';
import { SessionTile } from '../src/features/workout/tiles/today';
import { openSession, sessionTileLabel } from '../src/features/workout/tiles/session-label';
import { TrainingData } from '../src/features/workout/training-data';
import { trainingMinutes } from '../src/features/home/hero/data';
import { scoreDays } from '../src/features/score/days';
import { localDay } from '../src/core/workout/rules';
import { showToast } from '../src/features/shell/toast';
import { loggerShows } from '../src/features/workout/logger/on-screen';
import StartWorkout from '../src/app/workout/start';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>, mockPath = '/';
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true }, usePathname: () => mockPath,
  useIsFocused: () => true, useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
  Redirect: ({ href }: { href: unknown }) => { const { Text } = jest.requireActual('react-native'); return <Text>{JSON.stringify(href)}</Text>; },
}));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));

const MIN = 60_000, START = new Date(2026, 10, 20, 17, 4).getTime(), LATER = START + 133 * 60 * MIN;
type Sheet = Parameters<typeof ActionSheetIOS.showActionSheetWithOptions>;
let sheet: jest.SpyInstance<void, Sheet>, onApp: ((s: string) => void)[] = [];
const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const shown = () => sheet.mock.calls.at(-1)![0];
const tap = async (label: string) => { const [o, pick] = sheet.mock.calls.at(-1)!; await act(async () => { pick(o.options.indexOf(label)); }); };
const wait = (ms = 5000) => act(async () => { jest.advanceTimersByTime(ms); });
/** A signed-in person's phone, with Legs A started at 5:04 PM and `logged` sets, one every eight minutes. */
function leftOpen(logged = 3) {
  mockRepository = Object.assign(memoryRepository(), { owner: 'guest', device: 'synthetic' });
  jest.setSystemTime(START);
  const store = new WorkoutStore(mockRepository), s = store.start(undefined, START);
  mockRepository.save('sessions', { ...s.data, name: 'Legs A' }, s.id);
  const e = store.addExercise(s.id, 'Squat', 4);
  for (let i = 0; i < logged; i++) {
    jest.setSystemTime(START + (i + 1) * 8 * MIN);
    store.editDraft(e.id, i, { weight: '135', reps: '5' }); store.toggleDone(e.id, i, Date.now());
  }
  jest.setSystemTime(LATER);
  resetLeftOpenForTests();
  return { store, id: s.id, entry: e.id };
}
const mount = () => render(<LeftOpenPrompt repository={mockRepository} access />, { wrapper });

function Tile({ size }: { size: TileSize }) {
  const { colors, mode } = useTheme(), f = FRAMES[size];
  return <SessionTile page="training" id="session" size={size} style="A" options={{}} frame={f} body={{ w: f.w - 32, h: f.h - 32 }} colors={colors} tint={colors.training} mode={mode} reduceMotion editing={false} preview={false} />;
}

beforeEach(() => {
  jest.useFakeTimers(); jest.clearAllMocks(); mockPath = '/'; onApp = []; setCovered(false);
  sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, f: (s: string) => void) => { onApp.push(f); return { remove: () => { onApp = onApp.filter(x => x !== f); } }; }) as never);
  AppState.currentState = 'active';
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('Insight asks when it opens', () => {
  test('once the launch cover has gone, with the day, the time and the last set', async () => {
    leftOpen(); await mount();
    await wait(900); expect(sheet).not.toHaveBeenCalled();
    await wait(); expect(sheet).toHaveBeenCalledTimes(1);
    expect(shown()).toMatchObject({ title: 'Legs A is still open', message: 'Started Fri, Nov 20 at 5:04 PM. 3 sets logged, the last at 5:28 PM.',
      options: ['Finish at last set', 'Keep going', 'Discard workout', 'Not now'], cancelButtonIndex: 3, destructiveButtonIndex: [2] });
  });
  test('not with no workout, one that is going, or one already ended', async () => {
    mockRepository = Object.assign(memoryRepository(), { owner: 'guest', device: 'synthetic' });
    await mount(); await wait(); expect(askLeftOpen()).toBe(false);
    const { store, id } = leftOpen();
    store.keepGoing(id); await mount(); await wait();
    store.finish(id, { startedAt: START, finishedAt: START + MIN, notes: '' }); await mount(); await wait();
    expect(sheet).not.toHaveBeenCalled();
  });
  test('Finish at last set saves it at 24 minutes and says so', async () => {
    const { store, id, entry } = leftOpen(); await mount(); await wait();
    await tap('Finish at last set');
    expect(mockRepository.get('sessions', id)!.data).toMatchObject({ day: '2026-11-20', duration_ms: 24 * MIN, finished_at: START + 24 * MIN });
    expect(store.sets(entry)).toHaveLength(3);
    expect(showToast).toHaveBeenCalledWith('Legs A saved · Fri, Nov 20, 24 min', { color: 'training' });
  });
  test('Keep going opens it with its clock at 24 minutes', async () => {
    const { store, id } = leftOpen(); await mount(); await wait();
    const at = Date.now(); await tap('Keep going');
    expect(store.active()?.id).toBe(id);
    expect(at - Number(store.active()!.data.started_at)).toBe(24 * MIN);
    expect(router.push).toHaveBeenCalledWith('/workout');
  });
  test('Discard workout asks again, and only then removes it', async () => {
    const { store, id, entry } = leftOpen(); await mount(); await wait();
    await tap('Discard workout'); await wait(300);
    expect(shown()).toMatchObject({ title: 'Discard this workout?', options: ['Discard workout', 'Keep it'] });
    await tap('Keep it');
    expect(store.leftOpen()?.id).toBe(id); expect(store.sets(entry)).toHaveLength(3);
    expect(askLeftOpen()).toBe(true); await tap('Discard workout'); await wait(300); await tap('Discard workout');
    expect(store.leftOpen()).toBeUndefined(); expect(store.sets(entry)).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith('Workout discarded', { color: 'training' });
  });
  test('Not now changes nothing, and coming straight back does not ask again', async () => {
    const { store, id, entry } = leftOpen(); const before = mockRepository.get('sessions', id)!.data;
    await mount(); await wait(); await tap('Not now');
    expect(mockRepository.get('sessions', id)!.data).toEqual(before); expect(store.sets(entry)).toHaveLength(3);
    await act(async () => { onApp.forEach(f => f('active')); }); await wait();
    expect(sheet).toHaveBeenCalledTimes(1);
    await wait(LEFT_OPEN_AFTER_MS); await act(async () => { onApp.forEach(f => f('active')); }); await wait();
    expect(sheet).toHaveBeenCalledTimes(2);
  });
  test('a workout from days before the update stays whole until Discard workout is tapped twice', async () => {
    const { store, id } = leftOpen(2);
    const rows = () => JSON.stringify((['sessions', 'entries', 'sets'] as const).map(table => mockRepository.list(table, true)));
    const before = rows(); expect(JSON.parse(before)[2]).toHaveLength(2);
    // Opening Insight, drawing its tile, coming back days later, and every way out of the question but the second Discard.
    await mount(); await render(<Tile size="M" />, { wrapper }); await wait(); expect(sheet).toHaveBeenCalledTimes(1); expect(rows()).toBe(before);
    await tap('Not now'); expect(rows()).toBe(before);
    await wait(72 * 60 * MIN); await act(async () => { onApp.forEach(f => f('active')); }); await wait();
    expect(sheet).toHaveBeenCalledTimes(2); expect(rows()).toBe(before);
    await tap('Discard workout'); await wait(300); expect(rows()).toBe(before);
    await tap('Keep it'); await wait(); expect(rows()).toBe(before); expect(store.leftOpen()?.id).toBe(id);
    askLeftOpen(); await tap('Discard workout'); await wait(300); await tap('Discard workout');
    expect(rows()).not.toBe(before); expect(store.unfinishedSessions()).toHaveLength(0);
  });
  test('opening Insight again asks again', async () => {
    leftOpen(); const first = await mount(); await wait(); await first.unmount();
    await wait(MIN); resetLeftOpenForTests(); await mount(); await wait();
    expect(sheet).toHaveBeenCalledTimes(2);
  });
  test('a workout from another phone that comes down after Insight opened, once all of it is here', async () => {
    const { store, id } = leftOpen(), full = mockRepository;
    const s = store.unfinishedSessions()[0]!;
    mockRepository = Object.assign(memoryRepository(), { owner: 'guest', device: 'other' });
    const at = (syncing: boolean) => <LeftOpenPrompt repository={mockRepository} access syncing={syncing} />;
    const view = await render(at(false), { wrapper });
    await view.rerender(at(true)); await wait();
    // The workout is down, its sets aren't yet: asking now would say none was logged.
    mockRepository = full; Object.assign(mockRepository, { device: 'other' }); expect(s.device_id).not.toBe('other');
    await view.rerender(at(true)); await wait(); expect(sheet).not.toHaveBeenCalled();
    await view.rerender(at(false)); await wait(); expect(sheet).toHaveBeenCalledTimes(1);
    expect(shown().message).toContain('3 sets logged');
    // Later syncs, while Insight is in use, don't ask.
    mockRepository.localSave(`leftOpenAsked:${id}`, 1);
    await view.rerender(at(true)); await view.rerender(at(false)); await wait(); expect(sheet).toHaveBeenCalledTimes(1);
  });
  test('its own workout while a sync is still running', async () => {
    leftOpen(); await render(<LeftOpenPrompt repository={mockRepository} access syncing />, { wrapper });
    await wait(); expect(sheet).toHaveBeenCalledTimes(1);
  });
  test('after Face ID, not over it; and not while setting up', async () => {
    leftOpen(); setCovered(true); await mount(); await wait();
    expect(sheet).not.toHaveBeenCalled();
    await act(async () => { setCovered(false); }); await wait(); expect(sheet).toHaveBeenCalledTimes(1);
    leftOpen(); mockPath = '/onboarding'; await mount(); await wait();
    expect(sheet).toHaveBeenCalledTimes(1);
  });
  test('on Android, where only three buttons show, Back or a tap outside is Not now', async () => {
    const { store, id } = leftOpen(), os = jest.replaceProperty(Platform, 'OS', 'android'), alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await mount(); await wait(); os.restore();
    const [title, , buttons, options] = alert.mock.calls[0]!;
    expect(title).toBe('Legs A is still open');
    expect(buttons!.slice(0, 3).map(b => b.text)).toEqual(['Finish at last set', 'Keep going', 'Discard workout']);
    expect(options).toMatchObject({ cancelable: true }); expect(store.wasLeftOpen(id)).toBe(true);
  });
  test('with no set logged it offers no last set to finish at', async () => {
    leftOpen(0); await mount(); await wait();
    expect(shown()).toMatchObject({ message: 'Started Fri, Nov 20 at 5:04 PM. No sets logged.', options: ['Keep going', 'Discard workout', 'Not now'] });
  });
  test('with its logger open, ending it leaves the logger, and the sheet over it too', async () => {
    const one = leftOpen(); let away = loggerShows(one.id); mockPath = '/workout'; await mount(); await wait();
    await tap('Finish at last set'); expect(router.back).toHaveBeenCalledTimes(1); expect(router.dismissTo).not.toHaveBeenCalled(); away();
    const two = leftOpen(); away = loggerShows(two.id); mockPath = '/training/picker'; await mount(); await wait();
    await tap('Finish at last set'); expect(router.back).toHaveBeenCalledTimes(1); expect(router.dismissTo).toHaveBeenCalledWith('/workouts'); away();
  });
  test('while another workout is being edited, Keep going opens this one and ending it leaves that screen alone', async () => {
    const { id } = leftOpen(), away = loggerShows('another'); mockPath = '/workout'; await mount(); await wait();
    await tap('Keep going'); expect(router.push).toHaveBeenCalledWith('/workout'); expect(router.back).not.toHaveBeenCalled();
    away(); const here = loggerShows(id); jest.mocked(router.push).mockClear(); await wait(LEFT_OPEN_AFTER_MS);
    expect(askLeftOpen()).toBe(true); await tap('Keep going'); expect(router.push).not.toHaveBeenCalled(); here();
  });
  test('a choice made after another phone ended it does nothing', async () => {
    const { store, id } = leftOpen(); await mount(); await wait();
    store.finishAtLastSet(id); await tap('Keep going');
    expect(mockRepository.get('sessions', id)!.data.finished_at).toBe(START + 24 * MIN);
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('the workout tile', () => {
  test.each(['S', 'M', 'L'] as const)('%s shows the day and the sets, with no clock, and asks', async size => {
    leftOpen(); await mount(); await wait();
    await render(<Tile size={size} />, { wrapper });
    expect(screen.getByText('Left open')).toBeTruthy(); expect(screen.getByText('Fri, Nov 20')).toBeTruthy();
    expect(screen.queryByText(/^\d+:\d\d(:\d\d)?$/)).toBeNull(); expect(screen.queryByText(/In progress|Live|Resume/)).toBeNull();
    if (size !== 'S') expect(screen.getByText('24')).toBeTruthy();
    if (size === 'L') expect(screen.getByText('5:04 PM to 5:28 PM')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Finish up Legs A')); expect(sheet).toHaveBeenCalledTimes(2);
    expect(sessionTileLabel.get()).toBe('Legs A, left open on Fri, Nov 20, 3 of 4 sets done. Finish up Legs A');
    openSession(); expect(sheet).toHaveBeenCalledTimes(3);
  });
  test('nothing counts it as training today, or as the workout going', async () => {
    const { store, id } = leftOpen(), day = '2026-11-20', today = localDay(new Date(LATER)), data = new TrainingData(mockRepository, LATER);
    expect(data.live()).toBeNull(); expect(data.todayMin()).toBe(0);
    expect(trainingMinutes(store, [day, today], new Date(LATER))).toEqual([0, 0]);
    expect(scoreDays({ store, days: [today], steps: null, sleepHours: null, foods: [{ logged: false } as never], now: new Date(LATER) })[0].training ?? 0).toBe(0);
    expect(data.leftOpen()).toMatchObject({ id, day, startedAt: START, lastAt: START + 24 * MIN, min: 24, done: 3, total: 4 });
  });
  test('Progress and the day score read it by the time now, not by the midnight Progress draws from', async () => {
    const { store } = leftOpen(), nextDay = new Date(2026, 10, 21), today = '2026-11-21';
    jest.setSystemTime(new Date(2026, 10, 21, 8));
    expect(store.active()).toBeUndefined();
    expect(scoreDays({ store, days: [today], steps: null, sleepHours: null, foods: [{ logged: false } as never], now: nextDay })[0].training ?? 0).toBe(0);
    expect(trainingMinutes(store, [today], nextDay)).toEqual([0]);
  });
  test('a workout that is going still shows its clock and Resume', async () => {
    const { store, id } = leftOpen(); store.keepGoing(id);
    await render(<Tile size="L" />, { wrapper });
    expect(screen.getByText('In progress')).toBeTruthy(); expect(screen.getByText('24:00')).toBeTruthy();
  });
});

describe('insight://workout/start, where the Lock Screen card goes', () => {
  test('starts nothing when no workout is going', async () => {
    leftOpen(); await render(<StartWorkout />, { wrapper });
    expect(screen.getByText('"/workouts"')).toBeTruthy(); expect(mockRepository.list('sessions')).toHaveLength(1);
  });
  test('opens the one that is going', async () => {
    const { store, id } = leftOpen(); store.keepGoing(id); await render(<StartWorkout />, { wrapper });
    expect(screen.getByText('{"pathname":"/workout","params":{}}')).toBeTruthy();
  });
});
