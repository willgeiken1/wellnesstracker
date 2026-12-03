import { act, renderHook } from '@testing-library/react-native';
import { useAuth } from '../src/auth/provider';
import { useProgress } from '../src/features/progress/use-progress';
import { WorkoutStore } from '../src/data/workout/store';
import { memoryRepository } from './workout-repository';

jest.mock('../src/auth/provider', () => ({ useAuth: jest.fn() }));
jest.mock('../src/features/home/use-focused', () => ({ useFocused: () => true }));
jest.mock('../src/features/health/apple', () => ({ appleHealth: () => null }));
jest.mock('../src/features/health/oura-client', () => ({ oura: () => null }));
jest.mock('../src/features/progress/source', () => {
  const actual = jest.requireActual('../src/features/progress/source');
  return { ...actual, buildProgress: jest.fn(actual.buildProgress) };
});
const { buildProgress } = jest.requireMock('../src/features/progress/source') as { buildProgress: jest.Mock };

// Two in the afternoon.
const NOON = new Date(2026, 11, 3, 14, 0, 5);
beforeEach(() => { jest.useFakeTimers({ now: NOON }); buildProgress.mockClear(); });
afterEach(() => jest.useRealTimers());
const minutes = async (n: number) => { for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(60_000); }); };

// Progress used to work everything out again (every day of history, every chart) each minute it stayed in front.
test('Progress in front works itself out once, not once a minute, until the day turns', async () => {
  const repo = memoryRepository();
  jest.mocked(useAuth).mockReturnValue({ repository: repo, demo: false } as ReturnType<typeof useAuth>);
  await renderHook(() => useProgress());
  const first = buildProgress.mock.calls.length;
  expect(first).toBeGreaterThan(0);
  await minutes(10);
  expect(buildProgress.mock.calls.length).toBe(first);
  // Past midnight it is a new day: today moves.
  jest.setSystemTime(new Date(2026, 11, 4, 0, 0, 30));
  await minutes(1);
  expect(buildProgress.mock.calls.length).toBeGreaterThan(first);
  expect(buildProgress.mock.calls.at(-1)[0].now.getDate()).toBe(4);
});

test('with a workout under way, its minutes on today still count up each minute', async () => {
  const repo = memoryRepository();
  new WorkoutStore(repo).start(undefined, NOON.getTime() - 20 * 60_000);
  jest.mocked(useAuth).mockReturnValue({ repository: repo, demo: false } as ReturnType<typeof useAuth>);
  const { result } = await renderHook(() => useProgress());
  const at = result.current.training.active?.min ?? -1;
  expect(at).toBeGreaterThanOrEqual(20);
  await minutes(3);
  expect(result.current.training.active?.min).toBe(at + 3);
});
