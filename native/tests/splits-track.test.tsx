// The Split tile's track switches the day (Insight Mockup v40, Will Dec 17 "Tap the track"): a tap on a day makes it the
// one up, the day it replaces waits on a ring and comes next, a tap on that ring puts it back, and the Today card follows
// with the day's muscles and "X waits and comes next". Made-up sample data only.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useEffect, type PropsWithChildren } from 'react';
import { ThemeProvider, useTheme } from '../src/design/theme-provider';
import { WorkoutStore } from '../src/data/workout/store';
import { FRAMES } from '../src/features/tiles/geometry';
import type { TileRenderProps, TileSize } from '../src/features/tiles/types';
import { presetFor, SplitStore } from '../src/features/splits/store';
import { unswapToday, swapToday, waitingIndex, splitToday, type SplitDef, type SplitState } from '../src/features/splits/model';
import { SplitTile, splitTileLabel } from '../src/features/splits/tile';
import { alpha } from '../src/components/kit-style';
import { tilePage } from '../src/features/tiles/registry';
import { TileFrame } from '../src/features/tiles/tile-frame';
import { TodayCard } from '../src/features/workout/tiles/today-card';
import { showToast } from '../src/features/shell/toast';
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
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const toast = showToast as jest.Mock;
const props = (size: TileSize, id: string, colors: TileRenderProps['colors'], mode: TileRenderProps['mode']): TileRenderProps => {
  const f = FRAMES[size];
  return { page: 'training', id, size, style: 'A', options: {}, frame: f, body: { w: f.w - 32, h: f.h - 32 }, colors, tint: colors.training, mode, reduceMotion: true, editing: false, preview: false };
};
function Tile({ size = 'L' }: { size?: TileSize }) { const { colors, mode } = useTheme(); return <SplitTile {...props(size, 'split', colors, mode)} />; }
function Today() { const { colors, mode } = useTheme(); return <TodayCard {...props('L', 'session', colors, mode)} />; }
/** Upper Lower, rotating in order: Upper A is up. */
function upperLower() {
  mockRepository = memoryRepository();
  const store = new SplitStore(mockRepository as never), ul = presetFor(store, 'ul')!;
  store.choose({ key: 'ul', name: ul.preset.name, mode: 'rotate', perWeek: 4, days: ul.drafts, start: 0 });
  return store;
}
/** The toast's text and its Undo. */
const lastToast = () => { const [text, o] = toast.mock.calls.at(-1)!; return { text: text as string, undo: o?.action?.onAction as (() => void) | undefined }; };
beforeEach(() => { jest.clearAllMocks(); });

describe('the model', () => {
  const def: SplitDef = { key: 'x', name: 'X', mode: 'rotate', perWeek: 4, week: [], since: '2026-12-01',
    days: [{ routineId: 'a', name: 'A' }, { routineId: 'b', name: 'B' }, { routineId: 'c', name: 'C' }] } as never;
  const s0: SplitState = { ptr: 0, carry: null, seq: 0, checked: null, day: null, swap: null, skipped: false } as never;
  const today = '2026-12-17';
  test('a swap leaves the day it replaced waiting, and taking it back puts things as they were', () => {
    const s1 = swapToday(def, s0, today, 2);
    expect(s1).toMatchObject({ swap: 2, carry: 0 });
    expect(waitingIndex(def, s1, splitToday(def, s1, { today, live: null, doneToday: false }), today)).toBe(0);
    expect(unswapToday(def, s1, today)).toMatchObject({ swap: null, carry: null, ptr: 0 });
  });
  test('a day already waiting keeps waiting when a swap is taken back', () => {
    const waiting = { ...s0, carry: 1 };
    const s1 = swapToday(def, waiting, today, 2);
    expect(s1).toMatchObject({ swap: 2, carry: 1 });
    expect(unswapToday(def, s1, today)).toMatchObject({ swap: null, carry: 1 });
  });
  test('nothing waits without a swap, and a swap on another day is not taken back', () => {
    expect(waitingIndex(def, s0, splitToday(def, s0, { today, live: null, doneToday: false }), today)).toBe(-1);
    const old = { ...swapToday(def, s0, '2026-12-16', 2) };
    expect(unswapToday(def, old, today)).toBe(old);
  });
});

describe('the track on the Split tile', () => {
  test('a tap on another day makes it today, the day it replaced waits on a ring, and the toast says so with Undo', async () => {
    const store = upperLower();
    await render(<Tile />, { wrapper });
    expect(screen.getByText('Tap a day to switch')).toBeTruthy();
    expect(screen.queryByTestId('split-station-waits')).toBeNull();
    await fireEvent.press(screen.getByTestId('split-station-2'));
    const v = store.view()!;
    expect(v.now).toMatchObject({ kind: 'planned', focus: 2 });
    expect(v.waits).toBe(0);
    expect(lastToast().text).toBe('Upper B is next. Upper A waits.');
    // The next session after Upper B is Upper A, then the order carries on.
    expect(v.now.then.slice(0, 2)).toEqual([0, 1]);
    expect(new TrainingData(mockRepository as never).plan().next?.name).toBe('Upper B');
    // Undo puts it back.
    expect(screen.getByTestId('split-station-waits')).toBeTruthy();
    await act(async () => { lastToast().undo!(); });
    expect(screen.queryByTestId('split-station-waits')).toBeNull();
    expect(store.view()!.now).toMatchObject({ kind: 'planned', focus: 0 });
    expect(store.view()!.waits).toBe(-1);
  });
  test('the ring shows on the day that waits, and a tap on it puts that day back', async () => {
    const store = upperLower();
    store.trackPick(1);
    await render(<Tile />, { wrapper });
    expect(within(screen.getByTestId('split-station-0')).getByTestId('split-station-waits')).toBeTruthy();
    expect(splitTileLabel.get()).toBe('Edit Upper Lower. Rotates in order · 4 days. Lower A, today. Upper A waits and comes next');
    await fireEvent.press(screen.getByTestId('split-station-0'));
    expect(store.view()!.now).toMatchObject({ kind: 'planned', focus: 0 });
    expect(store.view()!.waits).toBe(-1);
    expect(lastToast().text).toBe('Back to Upper A');
  });
  test('a second switch keeps the first day waiting, and a tap on the day already up changes nothing', () => {
    const store = upperLower();
    store.trackPick(1);
    expect(store.trackPick(1)).toBeNull();
    store.trackPick(3);
    expect(store.view()!.now).toMatchObject({ kind: 'planned', focus: 3 });
    expect(store.view()!.waits).toBe(0);
  });
  test('VoiceOver switches through the tile\'s actions, one per training day not up', async () => {
    const store = upperLower();
    await render(<Tile />, { wrapper });
    expect(splitTileLabel.more!().map(a => a.label)).toEqual(['Switch to Lower A', 'Switch to Upper B', 'Switch to Lower B']);
    await act(async () => { splitTileLabel.run!('track-1'); });
    expect(within(screen.getByTestId('split-station-0')).getByTestId('split-station-waits')).toBeTruthy();
    expect(store.view()!.now.focus).toBe(1);
  });
  test('a rest day takes no tap, and with a workout going the track is the tile\'s picture again', async () => {
    const store = upperLower();
    store.setRest(1, true);
    let view = await render(<Tile />, { wrapper });
    expect(store.trackPick(1)).toBeNull();
    await fireEvent.press(screen.getByTestId('split-station-1'));
    expect(store.view()!.now.focus).toBe(0);
    await view.unmount();
    new WorkoutStore(mockRepository as never).start(store.view()!.days[0].routineId);
    view = await render(<Tile />, { wrapper });
    expect(store.view()!.now.kind).toBe('live');
    expect(screen.queryByText('Tap a day to switch')).toBeNull();
    expect(store.trackPick(2)).toBeNull();
    expect(splitTileLabel.more!()).toEqual([]);
    await view.unmount();
  });
  test('Set weekdays keeps the week as a picture: no switch', async () => {
    const store = upperLower();
    store.setMode('weekdays');
    await render(<Tile />, { wrapper });
    expect(screen.queryByText('Tap a day to switch')).toBeNull();
    expect(splitTileLabel.more!()).toEqual([]);
  });
});

describe('the Today card after a switch', () => {
  test('names the day\'s muscles and the day that waits', async () => {
    const store = upperLower();
    await render(<Today />, { wrapper });
    expect(screen.getByText('Chest, back, shoulders')).toBeTruthy();
    expect(screen.queryByTestId('today-card-waits')).toBeNull();
    await act(async () => { store.trackPick(1); });
    expect(screen.getByText('Lower A')).toBeTruthy();
    expect(screen.getByText('Upper A waits and comes next')).toBeTruthy();
  });
});

describe('the tile\'s colour', () => {
  /** The Split tile as the page draws it, with a colour of its own picked under Colour (or none); `seen` keeps the theme. */
  const seen: { colors: TileRenderProps['colors'] | null } = { colors: null };
  function Framed({ tint }: { tint?: string }) {
    const { colors, mode } = useTheme(), cfg = tilePage('training'), def = cfg.tiles.find(d => d.id === 'split')!;
    useEffect(() => { seen.colors = colors; });
    return <TileFrame cfg={cfg} def={def} entry={{ size: 'L', style: 'A', options: tint ? { tint } : {} }} colors={colors} mode={mode} reduceMotion />;
  }
  test('the Edit pill takes Training\'s colour, and the colour picked for the tile in its place', async () => {
    upperLower();
    const view = await render(<Framed />, { wrapper });
    const training = alpha(seen.colors!.training, 0.14), water = alpha(seen.colors!.water, 0.14);
    expect(training).not.toBe(water);
    expect(screen.getByTestId('split-edit', { includeHiddenElements: true })).toHaveStyle({ backgroundColor: training });
    await view.rerender(<Framed tint="water" />);
    expect(screen.getByTestId('split-edit', { includeHiddenElements: true })).toHaveStyle({ backgroundColor: water });
  });
});
