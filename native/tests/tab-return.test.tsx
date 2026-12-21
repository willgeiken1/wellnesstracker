import { Profiler, type ReactNode } from 'react';
import { act, render } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { memoryRepository } from './workout-repository';
import { AuthContext } from '../src/auth/provider';
import { resetTabScenes, TabScene, type SceneNavigation } from '../src/features/shell/tab-scene';
import { resetTileStores } from '../src/features/tiles';
import { tileEdit } from '../src/features/tiles/store';
import { attributedDay, meals, saveFood } from '../src/features/food/model';

// Which tab is in front, as the tab navigator reports it.
let mockInFront = true;
const mockFronts = new Set<() => void>();
const setFront = (v: boolean) => { mockInFront = v; mockFronts.forEach(l => l()); };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true, setParams: jest.fn() },
  useIsFocused: () => require('react').useSyncExternalStore((l: () => void) => { mockFronts.add(l); return () => mockFronts.delete(l); }, () => mockInFront),
  useFocusEffect: (f: () => void) => require('react').useEffect(f, []),
  useLocalSearchParams: () => ({}),
  Link: ({ children }: { children: unknown }) => children,
  Redirect: () => null,
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' }, NotificationFeedbackType: { Success: 'success' } }));
// A connected Apple Health that answers every read with made-up numbers; each read is counted.
const mockReads = { n: 0 };
const mockAnswer = <T,>(v: T) => () => { mockReads.n++; return new Promise<T>(r => setTimeout(() => r(v), 1)); };
const mockFake = {
  access: mockAnswer('asked' as const), request: mockAnswer(undefined), weights: mockAnswer([]), steps: mockAnswer(8000), activeEnergy: mockAnswer(420),
  exerciseMinutes: mockAnswer(31), sleep: mockAnswer([]), heart: mockAnswer({ average: 50, min: 40, max: 60 }), water: mockAnswer(null), mindful: mockAnswer([]),
  bodyFat: mockAnswer([]), vo2Max: mockAnswer(null), workouts: mockAnswer([]),
};
jest.mock('../src/features/health/apple', () => ({ appleHealth: () => mockFake }));
jest.mock('../src/features/health/oura-client', () => ({ oura: () => null }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));
// Each tile's depth is drawn once when the tile is built; counting them counts tiles built.
// Every tile frame and raised button draws a surface: one taken down means a tile was built again. A new one can appear
// when a tile shows something new (a food's row once it is logged), which is not a rebuild.
const mockBuilt = { n: 0, gone: 0 };
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => { require('react').useEffect(() => { mockBuilt.n++; return () => { mockBuilt.gone++; }; }, []); return null; } }));

const settle = (ms = 100) => act(async () => { for (let k = 0; k < ms / 10; k++) { await new Promise(r => setTimeout(r, 10)); } });
const oats = { name: 'Sample oats', energy_kj: 418.4, protein_g: 37, carbs_g: 20, fat_g: 2, fiber_g: null, sugar_g: null, sodium_mg: null, amount_g: null };

/** Native views the phone keeps for a page: every host element drawn and not hidden (a hidden one is taken down and built again). */
function shownViews(node: unknown): number {
  if (!node) return 0;
  if (Array.isArray(node)) return node.reduce((n, c) => n + shownViews(c), 0);
  const el = node as { props?: { style?: unknown }; children?: unknown[] };
  const style = [el.props?.style].flat(Infinity) as ({ display?: string } | null)[];
  if (style.some(s => s?.display === 'none')) return 0;
  return 1 + (el.children ?? []).reduce<number>((n, c) => n + (typeof c === 'string' ? 0 : shownViews(c)), 0);
}

type Page = () => ReactNode;
const pages: Record<string, () => Page> = {
  training: () => require('../src/app/(tabs)/workouts').default,
  food: () => require('../src/app/(tabs)/food').default,
  progress: () => require('../src/app/(tabs)/progress').default,
  routines: () => require('../src/app/(tabs)/routines').default,
};

/** One tab page under its TabScene with Home beside it, as the tab bar runs it. */
async function tabPage(name: string, foodYesterday = false) {
  resetTileStores(); tileEdit.end(); resetTabScenes(); setFront(true);
  const Page = pages[name]();
  const repo = memoryRepository();
  // With food logged yesterday, the saves made while away give today the same pillars as yesterday: Progress only compares
  // the day score with a day that counted the same pillars, and that comparison is part of what the page shows.
  if (foodYesterday) saveFood(repo, attributedDay(new Date(Date.now() - 864e5)), meals(repo)[0].id, oats);
  let pending = 0;
  let state = { index: 1, routes: [{ key: 'home' }, { key: name }] };
  const listeners = new Set<(e: { data: { state: typeof state } }) => void>();
  const navigation = { getState: () => state, addListener: (type: string, l: (e: { data: { state: typeof state } }) => void) => {
    if (type !== 'state') return () => {};
    listeners.add(l); return () => { listeners.delete(l); };
  } } as unknown as SceneNavigation;
  const commits = { n: 0, ms: 0 };
  const tree = () => <AuthContext.Provider value={{ repository: repo, pending, syncStatus: 'idle', demo: false } as never}>
    <ThemeProvider><TabScene routeKey={name} name={name} navigation={navigation}>
      <Profiler id={name} onRender={(_id, _phase, actual) => { commits.n++; commits.ms += actual; }}><Page /></Profiler>
    </TabScene></ThemeProvider>
  </AuthContext.Provider>;
  const view = await render(tree());
  await settle(); await settle();
  const tab = async (i: number) => { await act(async () => { state = { ...state, index: i }; listeners.forEach(l => l({ data: { state } })); setFront(i === 1); }); };
  const reset = () => { commits.n = 0; commits.ms = 0; mockReads.n = 0; };
  const saveElsewhere = async () => {
    await act(async () => { saveFood(repo, attributedDay(), meals(repo)[0].id, oats); pending++; });
    await view.rerender(tree());
    await settle();
  };
  const measure = () => ({ commits: commits.n, ms: Math.round(commits.ms), reads: mockReads.n, views: shownViews(view.toJSON()) });
  /** How many views a page built fresh from the same data shows (in its own render, which is then taken down). */
  const fresh = async () => { const v = await render(tree()); await settle(); await settle(); const n = shownViews(v.toJSON()); await v.unmount(); return n; };
  return { tab, reset, saveElsewhere, measure, fresh, view, repo };
}

// Food rolls over at 4 AM. Use the same local day for Progress and food
// when comparing the number of views. Keep React and I/O timers real.
function useLocalClock(hour: number) {
  jest.useFakeTimers({ now: new Date(2026, 11, 3, hour, 0), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime'] });
}

jest.setTimeout(60_000);
// Before every tab rested, each of these pages was hidden while away and the phone built all its views again on every return
// (Training about 770, Food 600, Progress 510, Routines 830).
describe.each(Object.keys(pages))('%s tab', name => {
  beforeEach(() => { if (name === 'progress') useLocalClock(13); });
  afterEach(() => { if (name === 'progress') jest.useRealTimers(); });
  test('stays built while another tab is open, holds still for saves made there, and comes back with no tile built again and no Health reads', async () => {
    const page = await tabPage(name, name === 'progress');
    const freshBefore = await page.fresh();
    const built = page.measure().views, tiles = mockBuilt.n, gone = mockBuilt.gone;
    expect(built).toBeGreaterThan(100);
    expect(tiles).toBeGreaterThan(3);
    await page.tab(0);
    await settle(400);
    page.reset();
    for (let i = 0; i < 3; i++) await page.saveElsewhere();
    const away = page.measure();
    expect(away.views).toBe(built);
    expect(away.reads).toBe(0);
    expect(away.ms).toBeLessThan(25);
    page.reset();
    await page.tab(1);
    await settle(600);
    const back = page.measure();
    // Nothing is built again: every tile is the one that was there, and the page shows what was saved meanwhile.
    expect(mockBuilt.gone).toBe(gone);
    expect(mockBuilt.n).toBeGreaterThanOrEqual(tiles);
    // The page changed by exactly what the saves change on a page built fresh, view for view. (It used to say "at least as
    // many views as before the saves", but a save can swap an empty day for a filled one that draws fewer: Progress on a
    // Monday went 513 to 511, Dec 21.)
    expect(back.views - built).toBe(await page.fresh() - freshBefore);
    expect(back.reads).toBe(0);
  });
});

test('Progress retains its tiles and makes no extra Health reads before the food day rolls over', async () => {
  useLocalClock(1);
  try {
    const page = await tabPage('progress', true);
    const gone = mockBuilt.gone;
    expect(page.measure().views).toBeGreaterThan(100);
    await page.tab(0);
    await settle(400);
    page.reset();
    await page.saveElsewhere();
    expect(page.measure().reads).toBe(0);
    await page.tab(1);
    await settle(600);
    expect(page.measure().reads).toBe(0);
    expect(mockBuilt.gone).toBe(gone);
    expect(page.measure().views).toBeGreaterThan(100);
  } finally { jest.useRealTimers(); }
});

// Logging a meal used to take Food's whole tile grid down and build it again, only so the headers ("1 of 4 logged") read right.
test('logging food on the Food tab updates the tiles in place, headers and bodies, without building the tiles again', async () => {
  // Early afternoon, so the day food is logged to is today (before 4 AM it still counts toward yesterday).
  useLocalClock(13);
  try {
  const page = await tabPage('food');
  const logged = () => page.view.queryAllByText(/of \d+ logged/).map(n => n.props.children).join();
  // Today's day in the strip says what has been eaten.
  const strip = () => page.view.getByRole('button', { name: /^Today, / }).props.accessibilityLabel as string;
  const before = logged(), built = mockBuilt.n, gone = mockBuilt.gone, stripBefore = strip();
  expect(stripBefore).toMatch(/Nothing logged/i);
  expect(built).toBeGreaterThan(3);
  page.reset();
  await page.saveElsewhere();
  expect(logged()).not.toBe(before);
  expect(strip()).not.toBe(stripBefore);
  // The tiles' own bodies read the day again too: what was eaten, the streak and the recent foods.
  expect(page.view.getByLabelText(/^100 of [\d,]+ kcal eaten/)).toBeTruthy();
  expect(page.view.getByLabelText(/^1 day in a row with food logged/)).toBeTruthy();
  expect(page.view.getAllByText('Sample oats').length).toBeGreaterThan(0);
  expect(mockBuilt.gone).toBe(gone);
  expect(page.measure().reads).toBe(0);
  } finally { jest.useRealTimers(); }
});
