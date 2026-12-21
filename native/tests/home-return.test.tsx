import { act, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { memoryRepository } from './workout-repository';
import { AuthContext } from '../src/auth/provider';
import { resetTabScenes, TabScene, type SceneNavigation } from '../src/features/shell/tab-scene';
import Home from '../src/app/(tabs)/index';
import { resetTileStores } from '../src/features/tiles';
import { tileEdit } from '../src/features/tiles/store';
import * as tileState from '../src/features/home/tiles/state';
import { attributedDay, meals, saveFood } from '../src/features/food/model';

// Home in front or not, as the tab navigator reports it.
let mockInFront = true;
const mockFronts = new Set<() => void>();
const setFront = (v: boolean) => { mockInFront = v; mockFronts.forEach(l => l()); };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useIsFocused: () => require('react').useSyncExternalStore((l: () => void) => { mockFronts.add(l); return () => mockFronts.delete(l); }, () => mockInFront),
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' } }));
// A connected Apple Health that answers every read with made-up numbers; each read is counted.
const mockReads = { n: 0, by: {} as Record<string, number> };
const mockAnswer = <T,>(v: T, k = '') => () => { mockReads.n++; mockReads.by[k] = (mockReads.by[k] ?? 0) + 1; return new Promise<T>(r => setTimeout(() => r(v), 1)); };
const mockFake = {
  access: mockAnswer('asked' as const, 'access'), request: mockAnswer(undefined, 'request'), weights: mockAnswer([], 'weights'), steps: mockAnswer(8000, 'steps'), activeEnergy: mockAnswer(420, 'activeEnergy'),
  exerciseMinutes: mockAnswer(31, 'exerciseMinutes'), sleep: mockAnswer([], 'sleep'), heart: mockAnswer({ average: 50, min: 40, max: 60 }, 'heart'), water: mockAnswer(null, 'water'), mindful: mockAnswer([], 'mindful'),
  bodyFat: mockAnswer([], 'bodyFat'), vo2Max: mockAnswer(null, 'vo2Max'), workouts: mockAnswer([], 'workouts'),
};
jest.mock('../src/features/health/apple', () => ({ appleHealth: () => mockFake }));
jest.mock('../src/features/health/oura-client', () => ({ oura: () => null }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const RN = require('react-native');
  const React = require('react');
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
  const RN = require('react-native');
  const gesture = () => ({});
  return { GestureDetector: ({ children }: { children: unknown }) => children, GestureHandlerRootView: RN.View,
    usePanGesture: gesture, useTapGesture: gesture, useLongPressGesture: gesture };
});
// The tiles' surfaces, counted: when they are drawn again, the page was.
const mockDraws = { n: 0 };
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => { mockDraws.n++; return null; } }));

const settle = (ms = 100) => act(async () => { for (let k = 0; k < ms / 10; k++) { await new Promise(r => setTimeout(r, 10)); } });
const oats = { name: 'Sample oats', energy_kj: 418.4, protein_g: 37, carbs_g: 20, fat_g: 2, fiber_g: null, sugar_g: null, sodium_mg: null, amount_g: null };

/** Home under its tab page (TabScene, as the tab bar runs it) with Food beside it; counts the tiles drawn, the tile data built and the Apple Health reads. */
async function homeTab() {
  resetTileStores(); tileEdit.end(); resetTabScenes(); setFront(true);
  const repo = memoryRepository();
  let pending = 0;
  let state = { index: 0, routes: [{ key: 'home' }, { key: 'food' }] };
  const listeners = new Set<(e: { data: { state: typeof state } }) => void>();
  const navigation = { getState: () => state, addListener: (type: string, l: (e: { data: { state: typeof state } }) => void) => {
    if (type !== 'state') return () => {};
    listeners.add(l); return () => { listeners.delete(l); };
  } } as unknown as SceneNavigation;
  const build = jest.spyOn(tileState, 'buildState');
  // A new account value on each draw, as saves change its count of changes waiting to sync.
  const tree = () => <AuthContext.Provider value={{ repository: repo, pending, syncStatus: 'idle', demo: false } as never}>
    <ThemeProvider><TabScene routeKey="home" home navigation={navigation}><Home /></TabScene></ThemeProvider>
  </AuthContext.Provider>;
  const view = await render(tree());
  await settle(); await settle();
  const tab = async (i: number) => { await act(async () => { state = { ...state, index: i }; listeners.forEach(l => l({ data: { state } })); setFront(i === 0); }); };
  const reset = () => { mockDraws.n = 0; mockReads.n = 0; build.mockClear(); };
  const saveElsewhere = async () => {
    await act(async () => { saveFood(repo, attributedDay(), meals(repo)[0].id, oats); pending++; });
    await view.rerender(tree());
    await settle();
  };
  const measure = () => ({ draws: mockDraws.n, builds: build.mock.calls.length, reads: mockReads.n });
  /** Wait until nothing is being built or drawn any more (0.3 s with no change, 5 s at most). */
  const quiet = async () => {
    const count = () => build.mock.calls.length + mockDraws.n + mockReads.n;
    for (let i = 0, was = -1; i < 50; i++) { const n = count(); if (n === was) break; was = n; await settle(300); }
  };
  return { tab, reset, saveElsewhere, measure, quiet, restore: () => build.mockRestore() };
}

test('Home stays as it is while another tab is open: saves and sync made there do not redraw it', async () => {
  const home = await homeTab();
  await home.tab(1);
  await settle(400); // the opening tab has covered Home
  home.reset();
  for (let i = 0; i < 3; i++) await home.saveElsewhere();
  expect(home.measure()).toEqual({ draws: 0, builds: 0, reads: 0 });
  home.restore();
});

test('coming back to Home soon after draws once for what changed there and reads Apple Health again not at all', async () => {
  // One minute on the clock for the whole test: a minute passing on its own also rebuilds Home's tiles, which isn't what
  // this counts. And the saves' own work must be over before counting starts: on GitHub's slower release machine a build
  // from the saves landed after the count began (2 builds where 1 is meant, Dec 21).
  const now = Date.now(), clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  const home = await homeTab();
  await home.tab(1);
  await settle(400);
  for (let i = 0; i < 3; i++) await home.saveElsewhere();
  await home.quiet();
  home.reset();
  await home.tab(0);
  await settle(500);
  const back = home.measure();
  expect(back.reads).toBe(0);
  expect(back.builds).toBe(1);
  expect(back.draws).toBeGreaterThan(0);
  home.restore();
  clock.mockRestore();
});

test('coming back after more than a minute reads Apple Health again once the tab has opened, not during it', async () => {
  const home = await homeTab();
  await home.tab(1);
  await settle(400);
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now + 61_000);
  home.reset();
  await home.tab(0);
  await settle(200);
  expect(home.measure().reads).toBe(0);
  await settle(400);
  expect(home.measure().reads).toBeGreaterThan(0);
  clock.mockRestore();
  home.restore();
});
