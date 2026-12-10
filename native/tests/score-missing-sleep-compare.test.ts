import { WorkoutStore } from '../src/data/workout/store';
import { HISTORY } from '../src/features/progress/model';
import { buildProgress } from '../src/features/progress/source';
import { dayScore, pillarMix, sameMix, usualFor, USUAL_MIN_DAYS, type DayPillars } from '../src/features/score/day';
import { memoryRepository } from './workout-repository';

// Made-up days, foods and nights only.
const NOW = new Date(2026, 10, 30, 12);
const dayKey = (back: number) => { const d = new Date(2026, 10, 30 - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

describe('a missing sleep reading is never read as a better or worse day', () => {
  test('leaving sleep out changes what the day score is an average of', () => {
    const full: DayPillars = { training: 100, food: 80, sleep: 33 }, noSleep: DayPillars = { training: 100, food: 80, sleep: null };
    expect(dayScore(full)).toBe(71);
    expect(dayScore(noSleep)).toBe(90);
    expect(pillarMix(full)).toBe('training+food+sleep');
    expect(sameMix(full, noSleep)).toBe(false);
    expect(sameMix(full, { training: 10, food: 20, sleep: 30 })).toBe(true);
  });

  test('a usual only counts earlier days that had the same pillars, and needs a week of them', () => {
    const today: DayPillars = { training: 100, food: 80, sleep: null };
    const withSleep = Array.from({ length: 20 }, () => ({ training: 60, food: 60, sleep: 60 }));
    expect(usualFor(today, withSleep)).toBeNull();
    const same = Array.from({ length: USUAL_MIN_DAYS - 1 }, () => ({ training: 50, food: 70, sleep: null }));
    expect(usualFor(today, [...withSleep, ...same])).toBeNull();
    expect(usualFor(today, [...withSleep, ...same, { training: 50, food: 70, sleep: null }])).toBe(60);
  });

  function progress(sleepToday: number | null) {
    const repo = memoryRepository();
    for (let b = 0; b < 30; b++) repo.save('food_entries', { day: dayKey(b), name: 'Synthetic oats', energy_kj: 2000, protein_g: 20, carbs_g: 60, fat_g: 8, fiber_g: 6, sugar_g: 4, sodium_mg: 100, amount_g: 120 });
    const sleepHours = [...Array.from({ length: 29 }, () => 5), sleepToday];
    return buildProgress({ store: new WorkoutStore(repo), now: NOW, demo: false, health: { sleepHours } as never, recovery: null, ring: null });
  }

  test('a day without a sleep reading is not compared with days that had one', () => {
    const d = progress(null);
    expect(d.pillars.sleep).toBeNull();
    expect(d.days.score[HISTORY - 2]).not.toBeNull();
    expect(d.yesterdayScore).toBeNull();
    expect(d.usualScore).toBeNull();
    expect(d.scoreOther).toEqual({ yesterday: true, usual: true });
  });

  test('before anything is logged today, nothing says the comparison was held back', () => {
    const repo = memoryRepository();
    for (let b = 1; b < 30; b++) repo.save('food_entries', { day: dayKey(b), name: 'Synthetic oats', energy_kj: 2000, protein_g: 20, carbs_g: 60, fat_g: 8, fiber_g: 6, sugar_g: 4, sodium_mg: 100, amount_g: 120 });
    const d = buildProgress({ store: new WorkoutStore(repo), now: NOW, demo: false, health: null, recovery: null, ring: null });
    expect(d.days.score[HISTORY - 1]).toBeNull();
    expect(d.scoreOther).toEqual({ yesterday: false, usual: false });
  });

  test('a day with the same pillars as before is compared as usual', () => {
    const d = progress(5);
    expect(d.yesterdayScore).toBe(d.days.score[HISTORY - 2]);
    expect(d.usualScore).toBe(d.days.score[HISTORY - 2]);
    expect(d.scoreOther).toEqual({ yesterday: false, usual: false });
    expect(d.weekUsual.every(u => u === d.usualScore)).toBe(true);
  });
});
