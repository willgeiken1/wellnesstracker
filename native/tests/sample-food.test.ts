import { attributedDay, defaultMeals, meals, saveFood } from '../src/features/food/model';
import { dayView } from '../src/features/food/day';
import { memoryRepository } from './workout-repository';
import { AFTERNOON, DAWN, clockOf, dayKey, demoAt, progressAt } from './sample-demo';

/* Look around first: the sample's meals, on the Food tab and wherever else today's food is read. Made-up data only. */
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));
const KJ = 4.184;

describe('the sample meals', () => {
  test('before breakfast, Progress and Food both have nothing logged today, never a made-up total', async () => {
    const { repo, store, sqlite } = await demoAt(DAWN);
    try {
      const today = dayKey(DAWN), food = dayView(repo, today, { today });
      expect(food.logged).toBe(0);
      const d = progressAt(store, DAWN);
      expect(d.food.eatenKcal).toBeNull();
      expect(d.food.proteinG).toBeNull();
      expect(d.days.kcal[d.days.kcal.length - 1]).toBeNull();
      expect(d.dayNotes[6]).not.toMatch(/kcal/);
    } finally { sqlite.close(); }
  }, 60000);

  test('in the afternoon, Progress reads the same calories and protein the Food tab adds up', async () => {
    const { repo, store, sqlite } = await demoAt(AFTERNOON);
    try {
      const today = dayKey(AFTERNOON), food = dayView(repo, today, { today });
      const d = progressAt(store, AFTERNOON);
      expect(Math.round(food.eaten!)).toBe(1364);
      expect(d.food.eatenKcal).toBe(Math.round(food.eaten!));
      expect(d.food.proteinG).toBe(Math.round(food.p!));
      expect(d.days.kcal[d.days.kcal.length - 1]).toBe(Math.round(food.eaten!));
      expect(d.dayNotes[6]).toMatch(/1,364 kcal so far/);
    } finally { sqlite.close(); }
  }, 60000);

  test('each sample meal is logged at its own time, and only once that time has come', async () => {
    const byName = new Map(defaultMeals().map(m => [m.name, m.id]));
    const { repo, sqlite } = await demoAt(AFTERNOON);
    try {
      const today = dayKey(AFTERNOON), view = dayView(repo, today, { today });
      const at = (name: string) => { const m = view.meals.find(x => x.id === byName.get(name))!; return m.time == null ? null : clockOf(m.time); };
      expect([at('Breakfast'), at('Lunch'), at('Snack'), at('Dinner')]).toEqual(['7:40', '12:35', '15:20', null]);
      // Each food in a meal reads as logged at that meal's minute.
      for (const item of view.items) expect(['7:40', '12:35', '15:20']).toContain(clockOf(item.at));
      // The days before eat at their meal times too, never at the moment the sample was made.
      const yesterday = dayKey(new Date(2026, 10, 21)), before = dayView(repo, yesterday, { today });
      expect(before.items.every(i => clockOf(i.at) !== '16:12')).toBe(true);
    } finally { sqlite.close(); }
    const noon = new Date(2026, 10, 22, 12, 0), later = await demoAt(noon);
    try {
      const today = dayKey(noon), view = dayView(later.repo, today, { today });
      expect(view.meals.filter(m => !m.empty).map(m => m.name)).toEqual(['Breakfast']);
    } finally { later.sqlite.close(); }
  }, 60000);

  test('food someone logs still reads as logged now', () => {
    const repo = memoryRepository(), day = attributedDay(), before = Date.now();
    const row = saveFood(repo, day, meals(repo)[0].id, { name: 'Sample oats', energy_kj: 300 * KJ, protein_g: 10, carbs_g: 50, fat_g: 5, fiber_g: null, sugar_g: null, sodium_mg: null, amount_g: null }, 1, undefined, day);
    expect(row.updated_at).toBeGreaterThanOrEqual(before);
  });
});
