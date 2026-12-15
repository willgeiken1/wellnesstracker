import { scoreDays } from '../src/features/score/days';
import type { Repository } from '../src/data/repository';
import type { Row } from '../src/data/rows';
import { memoryRepository } from './workout-repository';
import { AFTERNOON, demoAt, progressAt } from './sample-demo';
jest.mock('expo-sqlite', () => jest.requireActual('./server/expo-sqlite-stub'));

/* The Training pillar while a workout is still going: made-up days and sessions only. */
const DAYS = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
const NOW = new Date(2026, 10, 22, 16, 12);
const row = (day: string, data: Record<string, unknown>) => ({ id: `s-${day}-${String(data.finished_at)}`, table: 'sessions', data: { day, ...data } }) as unknown as Row;
const done = (day: string) => row(day, { started_at: 1, finished_at: 2 });
const store = (repo: Repository, history: Row[], active: Row | null) => ({ repo, trainingHistory: () => history, active: () => active }) as never;
const going = (minAgo: number) => row(DAYS[6], { started_at: NOW.getTime() - minAgo * 60000, finished_at: null });

describe('the day score while a workout is still going', () => {
  test('counts the minutes so far against the daily goal, not a finished workout', () => {
    const repo = memoryRepository() as unknown as Repository;
    const history = [done(DAYS[0]), done(DAYS[2]), done(DAYS[4]), done(DAYS[5])];
    const training = (minAgo: number, goal?: number) => scoreDays({ store: store(repo, history, going(minAgo)), days: DAYS, now: NOW, trainGoalMin: goal })[6].training;
    // 24 of 60 minutes is 40, as the Day score screen's "24 of 60 min" says; it rises as the workout goes on.
    expect(training(24)).toBe(40);
    expect(training(45)).toBe(75);
    expect(training(90)).toBe(100);
    // Settings › Goals' own goal, 60 minutes when none is set.
    expect(training(24, 30)).toBe(80);
    // The days before keep their finished workouts and rest-day credit.
    const before = scoreDays({ store: store(repo, history, going(24)), days: DAYS, now: NOW }).slice(0, 6).map(p => p.training);
    expect(before).toEqual(scoreDays({ store: store(repo, history, null), days: DAYS, now: NOW }).slice(0, 6).map(p => p.training));
  });

  test('a workout finished earlier the same day still counts in full', () => {
    const repo = memoryRepository() as unknown as Repository;
    const history = [done(DAYS[0]), done(DAYS[6])];
    expect(scoreDays({ store: store(repo, history, going(10)), days: DAYS, now: NOW })[6].training).toBe(100);
  });

  test('a workout started moments ago is a training day at 0, never a missing pillar', () => {
    const repo = memoryRepository() as unknown as Repository;
    expect(scoreDays({ store: store(repo, [], going(0)), days: DAYS, now: NOW })[6].training).toBe(0);
  });
});

test('in the sample, the Training pillar is the share of the minutes the Day score screen shows', async () => {
  const { store, sqlite } = await demoAt(AFTERNOON);
  try {
    const d = progressAt(store, AFTERNOON), min = d.days.training[d.days.training.length - 1]!;
    expect(d.training.active?.min).toBe(min);
    expect(d.training.goalMin).toBe(60);
    // Before, Training read 100 beside "24 of 60 min, still going".
    expect(d.pillars.training).toBe(Math.round(100 * min / 60));
    expect(d.pillars.training).toBeLessThan(50);
  } finally { sqlite.close(); }
}, 60000);
