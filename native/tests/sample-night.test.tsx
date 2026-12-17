import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { useAuth } from '../src/auth/provider';
import { SAMPLE_NIGHTS, SAMPLE_WAKES } from '../src/features/home/demo-sleep';
import { sampleProgress } from '../src/features/progress/sample';
import { SleepScreen } from '../src/features/progress/screens/sleep';
import { AFTERNOON, demoAt, fixClock } from './sample-demo';

/* Look around first: last night reads the same on Home, the Recovery tile and the Sleep screen. Made-up data only. */
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));
jest.mock('../src/auth/provider', () => ({ useAuth: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => ({}) }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('react-native-reanimated', () => require('./progress-mocks').reanimatedMock());
jest.mock('react-native-gesture-handler', () => require('./progress-mocks').gestureMock());
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('../src/features/health/apple', () => ({ appleHealth: () => null }));
jest.mock('../src/features/health/oura-client', () => ({ oura: () => null }));

afterEach(() => { jest.useRealTimers(); });

describe('the sample night', () => {
  test('its minutes are time in bed: the stages and the hypnogram add up to them, and asleep is the 6 h 53 m Home shows', () => {
    const n = sampleProgress('2026-11-22', 'lb').night!;
    const asleep = Math.round(SAMPLE_NIGHTS[SAMPLE_NIGHTS.length - 1] * 60);
    expect(asleep).toBe(413);
    expect(n.deep + n.rem + n.core + n.awake).toBe(n.min);
    expect(n.min - n.awake).toBe(asleep);
    expect(n.segments!.reduce((a, s) => a + s[1], 0)).toBe(n.min);
    for (const st of ['deep', 'rem', 'core', 'awake'] as const) expect(n.segments!.filter(s => s[0] === st).reduce((a, s) => a + s[1], 0)).toBe(n[st]);
    // In bed from 11:02 PM to the 6:21 AM wake Home shows.
    expect(n.wake).toBe(SAMPLE_WAKES[SAMPLE_WAKES.length - 1]);
    expect(n.bed).toBe(-58);
    expect(n.wake! - n.bed!).toBe(n.min);
  });

  test('the Sleep screen leads with the same asleep time, and last night runs from the same bedtime everywhere on it', async () => {
    const { repo, sqlite } = await demoAt(AFTERNOON);
    try {
      fixClock(AFTERNOON);
      jest.mocked(useAuth).mockReturnValue({ repository: repo, pending: 0, syncStatus: 'idle', demo: true } as ReturnType<typeof useAuth>);
      await render(<ThemeProvider><SleepScreen /></ThemeProvider>);
      expect(screen.getByLabelText('6 h 53 m')).toBeTruthy();
      expect(screen.getByText(/11:02 PM to 6:21 AM · 6h 53m asleep, 26 min awake/)).toBeTruthy();
      expect(screen.getByText('11:02 PM to 6:21 AM')).toBeTruthy();
      expect(screen.queryByText(/6h 27m|11:28 PM/)).toBeNull();
    } finally { sqlite.close(); }
  }, 60000);
});
