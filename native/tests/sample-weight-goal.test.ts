import { LB } from '../src/features/progress/model';
import { readGoalsData } from '../src/features/settings/goals-data';
import { AFTERNOON, dayKey, demoAt, progressAt } from './sample-demo';

/* Look around first: the weight goal starts from the same weigh-in on Goals and on Body. Made-up data only. */
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));
const lb = (kg: number | null) => kg == null ? null : Math.round(kg * LB * 10) / 10;

describe('the sample weight goal', () => {
  test('Goals and Body start from the same first weigh-in, 186.4 lb seven weeks ago', async () => {
    const { repo, store, sqlite } = await demoAt(AFTERNOON);
    try {
      const goals = readGoalsData(repo, dayKey(AFTERNOON)), body = progressAt(store, AFTERNOON).weight;
      expect(lb(goals.startKg)).toBe(186.4);
      expect(lb(body.startKg)).toBe(186.4);
      expect(body.startDay).toBe(dayKey(new Date(2026, 10, 22 - 49)));
      expect(lb(goals.currentKg)).toBe(182.1);
      expect(lb(body.kg)).toBe(182.1);
      expect(lb(body.goalKg)).toBe(178);
      expect(lb(goals.goalKg)).toBe(178);
      // The first progress photo, taken that day, shows the same weight.
      const first = progressAt(store, AFTERNOON).photos.find(p => p.day === body.startDay);
      expect(lb(first?.kg ?? null)).toBe(186.4);
    } finally { sqlite.close(); }
  }, 60000);
});
