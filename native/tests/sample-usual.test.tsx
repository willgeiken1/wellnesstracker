import { render, screen } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';
import { ThemeProvider } from '../src/design/theme-provider';
import { useAuth } from '../src/auth/provider';
import { emptyProgress, weekReport } from '../src/features/progress/model';
import { publishProgress, resetProgressStore } from '../src/features/progress/store';
import '../src/features/progress/tiles/today';
import { tilePage } from '../src/features/tiles/registry';
import { createTheme } from '../src/design/tokens';
import { weekLines } from '../src/features/progress/tiles/more';
import { WeeklyScreen } from '../src/features/progress/screens/weekly';
import { usualFor } from '../src/features/score/day';
import { AFTERNOON, DAWN, demoAt, fixClock, progressAt } from './sample-demo';

/* The weekly report and Progress's score tiles hold the day score to Home's usual: the average of earlier days that counted
 * the same pillars (usualFor). Made-up data only. */
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));
jest.mock('../src/auth/provider', () => ({ useAuth: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({}) }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('react-native-reanimated', () => require('./progress-mocks').reanimatedMock());
jest.mock('react-native-gesture-handler', () => require('./progress-mocks').gestureMock());
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('../src/features/health/apple', () => ({ appleHealth: () => null }));
jest.mock('../src/features/health/oura-client', () => ({ oura: () => null }));

afterEach(() => { jest.useRealTimers(); resetProgressStore(); });

describe('the usual day score', () => {
  test('the weekly report and the Progress tiles compare with Home\'s like-for-like usual, not an average of days that counted other pillars', () => {
    const d = emptyProgress('2026-11-22', 'lb');
    // 28 days that counted Training and Sleep only (no food logged) score high; the week counted all three.
    const old = { training: 100, food: null, sleep: 96 }, full = { training: 80, food: 70, sleep: 75 };
    const all = [...Array(358).fill(null), ...Array(28).fill(old)];
    for (let i = 0; i < 365; i++) d.days.score[i] = i >= 365 - 28 - 7 ? (i >= 358 ? 75 : 98) : null;
    d.weekPillars = Array(7).fill(full);
    d.usualScore = usualFor(full, all.filter(Boolean).slice(-28));
    expect(d.usualScore).toBeNull();
    // Before, the report said "below your usual 98": a usual made of days that counted other pillars.
    expect(weekLines(d).lines[0][2]).toBe('Day score averaged 75');
    expect(weekReport(d).usual).toBeNull();
    d.usualScore = 72;
    expect(weekLines(d).lines[0][2]).toBe('Day score averaged 75, above your usual 72');
    // A week that mixes days with and without a food reading isn't held to one usual.
    d.weekPillars = [...Array(6).fill(full), { training: 100, food: null, sleep: 90 }];
    expect(weekReport(d).usual).toBeNull();
  });

  test('the History tile draws its line at Home\'s like-for-like usual', async () => {
    const d = emptyProgress('2026-11-22', 'lb');
    for (let i = 358; i < 365; i++) d.days.score[i] = 70 + i % 5;
    d.usualScore = 72;
    publishProgress(d);
    const def = tilePage('progress').tiles.find(x => x.id === 'history')!;
    const draw = typeof def.render === 'function' ? def.render : (def.render as Record<string, typeof def.render>).L;
    const colors = createTheme('dark'), box = { w: 345, h: 345 };
    await render(<ThemeProvider>{(draw as (p: never) => React.ReactNode)({ page: 'progress', id: 'history', size: 'L', style: 'A', options: { form: 'cols', range: 'week' }, frame: box, body: box,
      colors, tint: colors.accent, mode: 'dark', reduceMotion: true, editing: false, preview: false } as never)}</ThemeProvider>);
    expect(screen.getByText(/The line is your usual 72\./)).toBeTruthy();
  });

  /** The score-by-day stems the weekly report draws, as [y1, y2] in its chart. */
  const stemsOf = () => {
    const stems: number[][] = [];
    const walk = (n: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null) => {
      if (!n || typeof n === 'string') return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      const { x1, x2, y1, y2 } = n.props ?? {};
      if (n.type === 'RNSVGLine' && x1 != null && x1 === x2 && y1 !== y2) stems.push([Number(y1), Number(y2)]);
      (n.children ?? []).forEach(c => walk(c as ReactTestRendererJSON));
    };
    walk(screen.toJSON() as ReactTestRendererJSON);
    return stems;
  };

  test('in the sample, the weekly report holds the week to a usual backed by like days', async () => {
    const { repo, store, sqlite } = await demoAt(AFTERNOON);
    try {
      fixClock(AFTERNOON);
      jest.mocked(useAuth).mockReturnValue({ repository: repo, pending: 0, syncStatus: 'idle', demo: true } as ReturnType<typeof useAuth>);
      await render(<ThemeProvider><WeeklyScreen /></ThemeProvider>);
      // Before, it said "below your usual 98": the 28 days before the sample week logged no food, so they scored high on
      // Training and Sleep alone. The sample now logs food on the 16 days before the week too, so every day the usual is
      // drawn from counted the same three pillars as the week, and the report can say it.
      expect(screen.queryByText(/your usual 98/)).toBeNull();
      const d = progressAt(store, AFTERNOON);
      expect(d.weekPillars.every(p => p.training != null && p.food != null && p.sleep != null)).toBe(true);
      expect(d.usualScore).not.toBeNull();
      expect(weekReport(d).usual).toBe(d.usualScore);
      expect(screen.getByText(`Usual ${d.usualScore}`)).toBeTruthy();
      expect(screen.getByText(`The line is your usual ${d.usualScore}. Sunday is still going.`)).toBeTruthy();
      // Each day off the usual has a stem from the usual's line, inside the chart's 112 pt.
      const stems = stemsOf();
      expect(stems).toHaveLength(d.days.score.slice(-7).filter(v => v != null && v !== d.usualScore).length);
      for (const y of stems.flat()) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(112); }
    } finally { sqlite.close(); }
  }, 60000);

  test('in the sample before breakfast, the weekly report says no usual it can\'t back with like days', async () => {
    const { repo, store, sqlite } = await demoAt(DAWN);
    try {
      fixClock(DAWN);
      jest.mocked(useAuth).mockReturnValue({ repository: repo, pending: 0, syncStatus: 'idle', demo: true } as ReturnType<typeof useAuth>);
      await render(<ThemeProvider><WeeklyScreen /></ThemeProvider>);
      // Today has no food yet, so it counts other pillars than the days before it: nothing backs a usual.
      const d = progressAt(store, DAWN);
      expect(d.usualScore).toBeNull();
      expect(weekReport(d).usual).toBeNull();
      expect(screen.queryByText(/your usual/)).toBeNull();
      // With no usual, the score-by-day stems grow from the floor of their chart, inside its 112 pt, not from a 0 off its scale.
      const stems = stemsOf();
      expect(stems.length).toBeGreaterThanOrEqual(7);
      for (const y of stems.flat()) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(112); }
    } finally { sqlite.close(); }
  }, 60000);
});
