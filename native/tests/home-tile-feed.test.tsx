import { act, render, screen, within } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { memoryRepository } from './workout-repository';
import { useAuth } from '../src/auth/provider';
import { TileGrid, resetTileStores } from '../src/features/tiles';
import { tileEdit } from '../src/features/tiles/store';
import { implementTileFeed, tileFeed } from '../src/features/tiles/registry';
import { HomeTileFeed } from '../src/features/home/tiles/feed';
import { registerHomeTiles } from '../src/features/home/tiles/register';
import { homeTileState, setHomeTileState } from '../src/features/home/tiles/state';
import { useFocused } from '../src/features/home/use-focused';
import { useHealthDays } from '../src/features/health/use-health-days';
import Home from '../src/app/(tabs)/index';
import '../src/features/workout/tiles';

jest.mock('../src/features/home/use-focused', () => ({ useFocused: jest.fn(() => true) }));
jest.mock('../src/auth/provider', () => ({ ...jest.requireActual('../src/auth/provider'), useAuth: jest.fn() }));
jest.mock('../src/features/health/use-health-days', () => ({ useHealthDays: jest.fn(() => null) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true } }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/features/health/apple', () => ({ appleHealth: () => null }));
jest.mock('../src/features/health/oura-client', () => ({ oura: () => null }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  const id = (v: unknown) => v;
  const ease = Object.assign(() => 0, { bezier: () => id, inOut: () => id, ease: id, linear: id, out: () => id });
  return {
    __esModule: true,
    default: { View: RN.View, ScrollView: RN.ScrollView, Text: RN.Text, createAnimatedComponent: id },
    Easing: ease,
    cancelAnimation: () => {}, interpolate: (_v: number, _i: number[], o: number[]) => o[o.length - 1],
    measure: () => null, runOnJS: (f: unknown) => f, runOnUI: (f: unknown) => f, scrollTo: () => {},
    useAnimatedRef: () => React.useRef(null), useAnimatedStyle: (f: () => unknown) => f(),
    useFrameCallback: () => ({ setActive: () => {}, isActive: false, callbackId: 0 }),
    useScrollOffset: () => ({ value: 0 }), useSharedValue: (v: unknown) => React.useRef({ value: v }).current,
    withDelay: (_d: number, v: unknown) => v, withRepeat: (v: unknown) => v, withSequence: (...v: unknown[]) => v[v.length - 1], withTiming: id, withSpring: id, useAnimatedProps: (f: () => unknown) => f(),
  };
});
jest.mock('react-native-gesture-handler', () => {
  const RN = jest.requireActual('react-native');
  const gesture = () => ({});
  return { GestureDetector: ({ children }: { children: unknown }) => children, GestureHandlerRootView: RN.View,
    usePanGesture: gesture, useTapGesture: gesture, useLongPressGesture: gesture };
});
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));

/* A Home tile placed on another tab stays live there: the page holding it keeps Home's tile data current while Home is not
   in front (or not open at all). Made-up sample data only. */
registerHomeTiles();
const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;
const settle = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const today = () => new Date().toLocaleDateString('en-CA');
function account(demo = false) {
  const repo = memoryRepository();
  jest.mocked(useAuth).mockReturnValue({ repository: repo, pending: 0, syncStatus: 'idle', demo } as ReturnType<typeof useAuth>);
  return repo;
}
const calendar = () => within(screen.getByLabelText('Training tiles')).getByRole('button', { name: /^Workout calendar/ });
const workouts = () => (homeTileState()?.data.nt?.month.this.count ?? -1);

beforeEach(() => { resetTileStores(); tileEdit.end(); setHomeTileState(null); jest.mocked(useFocused).mockReturnValue(true); jest.mocked(useHealthDays).mockClear(); });

test('Home registers a feed for its tiles on other tabs', () => {
  expect(tileFeed('home')).toBe(HomeTileFeed);
});

test('Home\'s Workout calendar on Training shows a workout logged there, with Home never opened', async () => {
  const repo = account();
  repo.localSave('tiles-training', { v: 1, rev: 1, tiles: [['home:calendar', 'M', 'A'], ['goal', 'S']] });
  await render(<TileGrid page="training" />, { wrapper });
  await settle();
  expect(calendar()).toBeTruthy();
  expect(workouts()).toBe(0);
  await act(async () => { repo.save('cardio_sessions', { day: today(), kind: 'run', duration_ms: 30 * 60_000, distance_m: null, notes: '' }); });
  await settle();
  expect(workouts()).toBe(1);
});

test('while the page holding the tile is not in front, its feed leaves Home\'s tile data alone', async () => {
  const repo = account();
  repo.localSave('tiles-training', { v: 1, rev: 1, tiles: [['home:calendar', 'M', 'A']] });
  jest.mocked(useFocused).mockReturnValue(false);
  await render(<TileGrid page="training" />, { wrapper });
  await settle();
  expect(homeTileState()).toBeNull();
});

test('a page with no Home tile runs no Home feed, and Home\'s own grid never mounts one beside the screen\'s', async () => {
  const repo = account();
  const spy = jest.fn(() => null);
  implementTileFeed('home', spy);
  try {
    repo.localSave('tiles-training', { v: 1, rev: 1, tiles: [['goal', 'S']] });
    await render(<TileGrid page="training" />, { wrapper });
    await settle();
    expect(spy).not.toHaveBeenCalled();
    expect(useHealthDays).not.toHaveBeenCalled();
    expect(homeTileState()).toBeNull();
    repo.localSave('tiles-home', { v: 1, rev: 1, tiles: [['calendar', 'M', 'A'], ['protein', 'S']] });
    resetTileStores();
    await render(<Home />, { wrapper });
    await settle();
    expect(spy).not.toHaveBeenCalled();
    expect(homeTileState()).not.toBeNull();
  } finally { implementTileFeed('home', HomeTileFeed); }
});

test('sample data on Training follows Home\'s rule: only the app\'s sample account gets example readings', async () => {
  // The test repository is in the sample namespace; without the app's own sample flag nothing is made up.
  const repo = account(false);
  repo.localSave('tiles-training', { v: 1, rev: 1, tiles: [['home:vo2', 'M', 'A']] });
  await render(<TileGrid page="training" />, { wrapper });
  await settle();
  expect(homeTileState()?.data.nt?.vo2).toBeNull();
});

test('the sample account\'s Home tile on Training shows the example readings, as on Home', async () => {
  const repo = account(true);
  repo.localSave('tiles-training', { v: 1, rev: 1, tiles: [['home:vo2', 'M', 'A']] });
  await render(<TileGrid page="training" />, { wrapper });
  await settle();
  expect(homeTileState()?.data.nt?.vo2?.vals.length).toBeGreaterThan(0);
});
