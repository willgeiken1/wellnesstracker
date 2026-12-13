import { lastWeighIn } from '../src/features/progress/local';
import { memoryRepository } from './workout-repository';

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime();

describe('the last weigh-in and when it was taken', () => {
  afterEach(() => { jest.useRealTimers(); });

  test('none without a reading', () => {
    expect(lastWeighIn(memoryRepository())).toBeNull();
  });

  test('one weight typed in Insight on its own day is timed by when it was saved', () => {
    jest.useFakeTimers({ now: at(2026, 12, 10, 6, 52) });
    const repo = memoryRepository();
    repo.save('weigh_ins', { day: '2026-12-10', weight_kg: 80, source: 'app' });
    const last = lastWeighIn(repo);
    expect(last?.day).toBe('2026-12-10');
    expect(last?.from).toBe('app');
    expect(last?.at).not.toBeNull();
    expect(new Date(last!.at!).getHours()).toBe(6);
  });

  test('a weight typed in later for an earlier day has no time, never the time it was typed', () => {
    jest.useFakeTimers({ now: at(2026, 12, 10, 21, 0) });
    const repo = memoryRepository();
    repo.save('weigh_ins', { day: '2026-12-09', weight_kg: 80, source: 'app' });
    expect(lastWeighIn(repo)?.at).toBeNull();
  });

  test('two readings on the day show no time, since the day is not one reading', () => {
    jest.useFakeTimers({ now: at(2026, 12, 10, 7, 0) });
    const repo = memoryRepository();
    repo.save('weigh_ins', { day: '2026-12-10', weight_kg: 80, source: 'app' });
    jest.setSystemTime(at(2026, 12, 10, 8, 0));
    repo.save('weigh_ins', { day: '2026-12-10', weight_kg: 80.4, source: 'app' });
    expect(lastWeighIn(repo)?.at).toBeNull();
  });

  test('an Apple Health reading keeps only its day', () => {
    jest.useFakeTimers({ now: at(2026, 12, 10, 7, 0) });
    const repo = memoryRepository();
    repo.save('weigh_ins', { day: '2026-12-10', weight_kg: 80, source: 'apple_health' });
    const last = lastWeighIn(repo);
    expect(last?.at).toBeNull();
  });
});
