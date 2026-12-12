import { act, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { createTheme } from '../src/design/tokens';
import { heroView, type HeroInput } from '../src/features/home/hero/model';
import { resetWalkSession, WALK_SETTLE_MS } from '../src/features/home/hero/walk-guard';

// The walk itself needs the phone's Skia; here it stands in as a marker, or as a walk that throws.
const mockWalk = { throws: false, marks: [] as unknown[] };
jest.mock('../src/features/home/hero/ridge-walk', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    loadRidgeCanvas: () => () => null,
    RidgeWalk: () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories reach the module this way
      mockWalk.marks.push(require('../src/features/home/hero/ridge-map').memoryWalkMark());
      if (mockWalk.throws) throw new Error('walk');
      return <T testID="ridge-walk">walk</T>;
    },
  };
});
import { resetMemoryWalkMark, RidgeMap } from '../src/features/home/hero/ridge-map';

const NOW = new Date(2026, 10, 22, 14, 0);
const full = { trainMin: 45, kcal: 2000, sleepMin: 450 };
const input: HeroInput = { now: NOW, days: Array.from({ length: 7 }, () => full), goals: { kcal: 2200, trainMin: 60, sleepMin: 480 }, energy: 'kcal', hide: false };
const colors = createTheme('dark') as unknown as Record<string, string>;
const week = [0, 1, 2, 3, 4, 5, 6].map(d => heroView(input, d));
const map = () => <ThemeProvider><RidgeMap view={week[6]} days={week} width={393} colors={colors} mode="dark" reduceMotion calm={false} labels glow={0.6}
  swipe={{ value: 0 } as never} onSwipeDay={() => {}} /></ThemeProvider>;

beforeEach(() => { jest.useFakeTimers(); resetWalkSession(); resetMemoryWalkMark(); mockWalk.throws = false; mockWalk.marks = []; });
afterEach(() => { jest.useRealTimers(); });

test('the walk shows where the phone can draw it, and a launch that settled keeps it next time', async () => {
  const view = await render(map());
  expect(screen.getByTestId('ridge-walk')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(WALK_SETTLE_MS + 10); });
  await view.unmount();
  resetWalkSession();
  await render(map());
  expect(screen.getByTestId('ridge-walk')).toBeTruthy();
});

test('after a launch that never settled, Home opens on the still Ridgeline instead of the walk', async () => {
  const view = await render(map());
  expect(screen.getByTestId('ridge-walk')).toBeTruthy();
  // The app stops before the walk settles; the next launch must open.
  await view.unmount();
  resetWalkSession();
  await render(map());
  expect(screen.queryByTestId('ridge-walk')).toBeNull();
  expect(screen.getByTestId('home-hero-ridge')).toBeTruthy();
  expect(screen.getByTestId('home-hero-peak-food')).toBeTruthy();
});

test('a walk that throws falls back to the still Ridgeline at once, and stays off on the next launch', async () => {
  mockWalk.throws = true;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const view = await render(map());
  expect(screen.queryByTestId('ridge-walk')).toBeNull();
  expect(screen.getByTestId('home-hero-ridge')).toBeTruthy();
  await view.unmount();
  mockWalk.throws = false;
  resetWalkSession();
  await render(map());
  expect(screen.queryByTestId('ridge-walk')).toBeNull();
});

test('the launch mark is kept before the walk first renders, so a crash while Skia starts still leaves it', async () => {
  await render(map());
  expect(screen.getByTestId('ridge-walk')).toBeTruthy();
  expect(mockWalk.marks.length).toBeGreaterThan(0);
  for (const m of mockWalk.marks) expect(m).toEqual({ run: 'embedded', state: 'starting' });
});
