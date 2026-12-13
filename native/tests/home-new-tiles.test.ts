import { buildTileData, DAYS, tileReady, type HomeInput, type NewTilesIn } from '../src/features/home/tiles/data';
import { buildState, tileView } from '../src/features/home/tiles/state';
import { DEFAULT_UNITS, drawTile, studioVersion } from '../src/features/home/tiles/studio';
import { parseMarkup } from '../src/features/home/tiles/markup-parse';
import {
  bedOf, compareOf, etaOf, loggingStreak, monthOf, routinesStreak, trainingStreak, vo2Of, weekdayIndex, weighOf,
} from '../src/features/home/tiles/new-data';
import { withDemoNewTiles, SAMPLE_GOAL_LB } from '../src/features/home/demo-tiles';
import { homeTileAction } from '../src/features/home/tiles/use-home-tiles';
import { createTheme } from '../src/design/tokens';
import { tilePage } from '../src/features/tiles/registry';
import type { TileSize } from '../src/features/tiles/types';
import { router } from 'expo-router';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

// Made-up readings only. A Thursday afternoon.
const NOW = new Date(2026, 10, 26, 16, 12);
const KG = 0.45359237;
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const days = Array.from({ length: DAYS }, (_, i) => key(new Date(2026, 10, 26 - (DAYS - 1 - i))));
const emptyDay = { kcal: null, protein: null, carbs: null, fat: null, goalKcal: null, goalProtein: null, meals: [] };
function input(over: Partial<HomeInput> = {}): HomeInput {
  return {
    now: NOW, days, weightUnit: 'lb', water: { unit: 'oz', goal: 100 / 33.814, litres: days.map(() => 0), drinks: [], containers: [] }, food: days.map(() => emptyDay), nextMeal: null, recentFoods: [], weighIns: [], weightGoalKg: null,
    volumeKg: days.map(() => 0), volumeByGroupKg: {}, volumeLastWeekKg: 0, workoutsThisWeek: 0, active: null, upNext: null,
    health: null, detail: null, recovery: null, score: null, sources: { activity: 'Apple Health', sleep: 'Apple Health', body: 'Apple Health' },
    goals: { steps: 8000, exercise: 30, active: 500, sleepHours: 8, mindful: 10 }, ...over,
  };
}
const fedDay = (i: number) => ({ ...emptyDay, kcal: 1800 + (i % 5) * 60, protein: 120 + (i % 4) * 8, goalKcal: 2200, goalProtein: 165,
  meals: [{ id: 'b', name: 'Breakfast', kcal: 500, protein: 30, count: 2, loggedAt: new Date(2026, 10, 26, 8, 0) }] });
const trainingByDay: Record<string, number> = {};
days.forEach((d, i) => { if (i % 2 === 0) trainingByDay[d] = 40 + (i % 3) * 10; });
const NT: NewTilesIn = {
  trainingByDay, weekHits: [3, 4, 3, 2, 3, 4, 3, 2], perWeek: 3, foodDays: days.slice(-12),
  routines: { days: days.map((_, i) => ({ s: 3, d: i % 6 === 0 ? 1 : 3 })), from: 0, streak: 5, next: 'Stretch' },
  weightStartKg: 186 * KG, nextWorkout: 'Upper A',
};
const hours = Array.from({ length: 24 }, (_, h) => (h <= 16 ? [55 + (h % 5), 70 + h * 2] as [number, number] : null));
const full = () => input({
  food: days.map((_, i) => fedDay(i)), nextMeal: { id: 'd', name: 'Dinner' },
  weighIns: days.map((day, i) => ({ day, kg: (184.4 - i * 0.09) * KG, at: new Date(2026, 10, 26, 6, 52) })), weightGoalKg: 178 * KG,
  health: { steps: days.map((_, i) => 6000 + (i % 7) * 700), activeKcal: null, exerciseMinutes: null, sleepHours: days.map((_, i) => 6.5 + (i % 3) * 0.5), mindfulMinutes: null },
  detail: { stepsHourly: null, activeHourly: null, exerciseHourly: null, night: null, bedtimes: days.map(() => 23.25), mindful: null, bodyFat: null,
    heartDay: { average: 74, min: 55, max: 102 }, heartHours: hours,
    vo2: Array.from({ length: 12 }, (_, i) => ({ at: new Date(2026, 5 + Math.floor(i / 2), 1 + (i % 2) * 14), value: 41 + i * 0.2 })) },
  recovery: { hrv: days.map((_, i) => 40 + (i % 9)), rhr: days.map(() => 54), sleepScore: null, source: 'Oura' },
  wakeAt: days.map((day, i) => new Date(2026, 10, 26 - (DAYS - 1 - i), 6, 20 + (i % 4) * 5).getTime()),
  readiness: { values: days.map((_, i) => 70 + (i % 10)), checkedAt: null },
  newTiles: NT,
});

const NEW_IDS = ['pinned', 'streaks', 'compare', 'vo2', 'calendar', 'weighin', 'eta', 'heart', 'bedtime', 'actions'] as const;
const theme = createTheme('dark');
const draw = (i: HomeInput, id: string, style: string, size: TileSize, options: Record<string, string> = {}) =>
  drawTile({ id, style, size, options, colors: theme, mode: 'dark', data: buildTileData(i), uid: 't' });
/** Every piece of text the tile shows, as the screen would read it. */
function texts(html: string): string[] {
  const out: string[] = [];
  const walk = (nodes: ReturnType<typeof parseMarkup>) => nodes.forEach(n => {
    if (n.kind === 'text') out.push(n.text);
    else if (n.kind === 'el') walk(n.children);
  });
  walk(parseMarkup(html));
  return out;
}
const bad = /\bNaN\b|\bundefined\b|\bnull\b|Infinity/;

describe('the new Home tiles draw at every size', () => {
  const def = (id: string) => tilePage('home').tiles.find(d => d.id === id);
  test('each is in the catalogue, in no starting layout, and every style of it has a drawing', () => {
    for (const id of NEW_IDS) {
      const d = def(id);
      expect(d).toBeDefined();
      expect(tilePage('home').defaults.some(([x]) => x === id)).toBe(false);
      for (const v of d!.versions ?? []) expect(studioVersion(id, v.key)).toBeDefined();
    }
    expect(studioVersion('readiness', 'B')?.name).toBe('Ring');
    expect(tilePage('home').groups?.some(([g]) => g === 'Shortcuts')).toBe(true);
    expect(def('actions')?.group).toBe('Shortcuts');
  });
  for (const id of [...NEW_IDS, 'readiness']) {
    test(`${id}: with readings and with none, at each size, no NaN, undefined or null, and nothing missing shown as 0`, () => {
      const d = def(id)!;
      for (const v of d.versions ?? []) {
        if (id === 'readiness' && v.key !== 'B') continue;
        for (const size of v.sizes ?? d.sizes) {
          const withData = draw(full(), id, v.key, size);
          expect(withData).toBeTruthy();
          expect(texts(withData!).join(' ')).not.toMatch(bad);
          expect(withData).not.toMatch(/aria-label="[^"]*(NaN|undefined|null)/);
          const none = draw(input(), id, v.key, size);
          expect(none).toBeTruthy();
          const words = texts(none!).join(' ');
          expect(words).not.toMatch(bad);
          // With nothing read, no figure is drawn as a bare 0. Counts the app keeps itself may truly be 0: water drunk (Quick
          // actions, Pinned numbers), workouts this month (Workout calendar) and days in a row (Streaks).
          if (!['actions', 'pinned', 'calendar', 'streaks'].includes(id)) expect(texts(none!).filter(s => /^\s*0\s*$/.test(s))).toEqual([]);
        }
      }
    });
  }
  test('a missing reading in Pinned numbers says No data, never 0', () => {
    const html = draw(input(), 'pinned', 'A', 'M', { pick: 'steps,hrv' })!;
    const words = texts(html);
    expect(words.filter(s => s === 'No data')).toHaveLength(2);
    expect(words.some(s => /^0/.test(s))).toBe(false);
    expect(html).toMatch(/Steps no data/);
  });
  test('the empty states say what is missing', () => {
    expect(texts(draw(input(), 'vo2', 'A', 'M')!).join(' ')).toMatch(/No VO2 max yet/);
    expect(texts(draw(input(), 'heart', 'A', 'M')!).join(' ')).toMatch(/No heart rate yet today/);
    expect(texts(draw(input(), 'bedtime', 'A', 'M')!).join(' ')).toMatch(/No nights yet/);
    expect(texts(draw(input(), 'eta', 'A', 'M')!).join(' ')).toMatch(/No goal weight yet/);
    expect(texts(draw(input(), 'weighin', 'A', 'S')!).join(' ')).toMatch(/No weigh-ins yet/);
    expect(texts(draw(input(), 'compare', 'A', 'M')!).join(' ')).toMatch(/Nothing to compare yet/);
    expect(texts(draw(input(), 'streaks', 'A', 'M')!).join(' ')).toMatch(/No streaks yet/);
    expect(texts(draw(input(), 'streaks', 'A', 'L')!).join(' ')).toMatch(/A streak starts with one day/);
    // Routines with no routine items says so, not 0 days.
    expect(texts(draw(input(), 'streaks', 'B', 'M')!).join(' ')).toMatch(/No routines yet/);
  });
  test('Weigh in and Quick actions buttons are real buttons with a label, and open the app\'s own screens', () => {
    const w = draw(full(), 'weighin', 'A', 'S')!;
    expect(w).toMatch(/<button[^>]*data-ql="nt"[^>]*data-nt="weight"[^>]*aria-label="Log again, opens Log weight"/);
    const a = draw(full(), 'actions', 'A', 'L', { pick: 'water,meal,workout,photo' })!;
    expect((a.match(/data-ql="nt"/g) ?? []).length).toBe(4);
    const push = router.push as jest.Mock;
    push.mockClear();
    homeTileAction(null, { id: 'd', name: 'Dinner' }, { ql: 'nt', nt: 'weight' });
    homeTileAction(null, { id: 'd', name: 'Dinner' }, { ql: 'nt', nt: 'water' });
    homeTileAction(null, { id: 'd', name: 'Dinner' }, { ql: 'nt', nt: 'meal' });
    homeTileAction(null, null, { ql: 'nt', nt: 'workout' });
    homeTileAction(null, null, { ql: 'nt', nt: 'routine' });
    homeTileAction(null, null, { ql: 'nt', nt: 'photo' });
    expect(push.mock.calls.map(c => c[0])).toEqual(['/progress/log-weight', '/food/water', { pathname: '/food/log', params: { meal: 'd' } }, '/workouts', '/routines', '/progress/photo-capture']);
  });
  test('a small Pinned numbers tile labels calories as Calories left, as in the design, and shortens it only where the number would not fit', () => {
    const rows = texts(draw(full(), 'pinned', 'A', 'S')!);
    expect(rows).toContain('Calories left');
    expect(rows).not.toContain('Calories');
    expect(texts(draw(full(), 'pinned', 'A', 'S', { pick: 'left,protein' })!)).toContain('Calories left');
    // 1,200 left beside the label would run past the row: the short label keeps both whole.
    const light = full();
    light.food = light.food.map((d, i) => (i === light.food.length - 1 ? { ...d, kcal: 1000 } : d));
    const wide = texts(draw(light, 'pinned', 'A', 'S')!);
    expect(wide).toContain('Calories');
    expect(wide).not.toContain('Calories left');
  });
  test('a multi-pick option reaches the drawing as its list, and a list the tile cannot use falls back to its default', () => {
    const two = texts(draw(full(), 'pinned', 'B', 'M', { pick: 'water,weight' })!);
    expect(two).toContain('Water');
    expect(two).toContain('Weight');
    expect(two).not.toContain('Steps');
    const junk = texts(draw(full(), 'pinned', 'B', 'M', { pick: 'bogus' })!);
    expect(junk).toContain('Steps');
    const one = draw(full(), 'actions', 'B', 'M', { pick: 'photo' })!;
    expect((one.match(/data-ql="nt"/g) ?? []).length).toBe(1);
  });
  test('VO2 max and Heart rate today wait for a health source; the rest draw their own empty states', () => {
    const s = buildState(input(), DEFAULT_UNITS, () => {});
    expect(tileView(s, 'vo2', 'A', 'M', {})).toEqual({ empty: 'connect' });
    expect(tileView(s, 'heart', 'A', 'M', {})).toEqual({ empty: 'connect' });
    for (const id of ['pinned', 'streaks', 'compare', 'calendar', 'weighin', 'eta', 'bedtime', 'actions']) expect(tileReady(input())[id]).toBe(true);
    expect(tileReady(full()).vo2).toBe(true);
  });
});

describe('Hide numbers', () => {
  // The cover starts below the header, so a covered tile's header drops its figure: a goal weight, a goal in kcal, kcal left.
  test('a covered tile\'s header drops its weight or energy figure, which shows while it is not covered', () => {
    const i = full();
    const withActive = { ...i, health: { ...i.health!, activeKcal: days.map(() => 450) } };
    const cases: [HomeInput, string, string, TileSize, string][] = [
      [i, 'eta', 'A', 'M', 'Goal 178 lb'], [i, 'eta', 'B', 'M', 'Goal 178 lb'], [i, 'eta', 'B', 'L', 'Goal 178 lb'],
      [i, 'weight', 'B', 'M', 'Goal 178 lb'], [i, 'weight', 'B', 'L', 'Goal 178 lb'],
      [withActive, 'active', 'A', 'M', 'Goal 500 kcal'], [withActive, 'active', 'B', 'L', 'Goal 500 kcal'], [withActive, 'active', 'C', 'M', 'Goal 500 kcal'],
      [i, 'logMeal', 'A', 'M', '160 kcal left'],
    ];
    for (const [inp, id, style, size, meta] of cases) {
      const at = (covered: boolean) => texts(drawTile({ id, style, size, options: {}, colors: theme, mode: 'dark', data: buildTileData(inp), uid: 't', covered })!);
      expect([id, style, size, at(false).includes(meta)]).toEqual([id, style, size, true]);
      expect([id, style, size, at(true).includes(meta)]).toEqual([id, style, size, false]);
    }
  });
});

describe('what the new tiles read', () => {
  test('week vs last sets this week\'s full days against the same days last week', () => {
    // Thursday: Monday to Wednesday count; today's partial day does not.
    const v = Array.from({ length: 30 }, (_, i) => 1000 + i * 10);
    const c = compareOf(v, NOW, 'steps');
    expect(weekdayIndex(NOW)).toBe(3);
    expect(c.n).toBe(3);
    expect(c.span).toBe('Mon to Wed');
    expect(c.a.slice(0, 3)).toEqual([1260, 1270, 1280]);
    expect(c.b.slice(0, 3)).toEqual([1190, 1200, 1210]);
    expect(c.ta).toBe(1270);
    expect(c.tb).toBe(1200);
    expect(c.pct).toBeCloseTo(70 / 1200);
    // Training is a total, not an average.
    expect(compareOf(v, NOW, 'train').ta).toBe(1260 + 1270 + 1280);
    // Sleep counts last night too.
    expect(compareOf(v, NOW, 'sleep').n).toBe(4);
  });
  test('week vs last has nothing to compare when last week has no reading, and never makes one up', () => {
    const v: (number | null)[] = Array.from({ length: 30 }, (_, i) => (i >= 26 ? 900 : null));
    const c = compareOf(v, NOW, 'steps');
    expect(c.tb).toBeNull();
    expect(c.pct).toBeNull();
  });
  test('on a Monday, the last full week is set against the one before', () => {
    const mon = new Date(2026, 10, 23, 9);
    const c = compareOf(Array.from({ length: 30 }, () => 500), mon, 'steps');
    expect(c.lastOnly).toBe(true);
    expect(c.n).toBe(7);
  });
  test('on a Monday, Week vs last names last week and the week before, in both styles, their keys and for VoiceOver', () => {
    const mon = { ...full(), now: new Date(2026, 10, 23, 9) };
    const aria = (html: string) => [...html.matchAll(/aria-label="([^"]*)"/g)].map(x => x[1]).join(' ');
    for (const metric of ['steps', 'train']) {
      for (const [style, size] of [['A', 'S'], ['A', 'M'], ['A', 'L'], ['B', 'M'], ['B', 'L']] as const) {
        const html = draw(mon, 'compare', style, size, { metric })!, words = texts(html).join(' ');
        expect(words).toMatch(/Last week|last week/);
        expect(words).toMatch(/Week before/);
        expect(words).not.toMatch(/This week|vs last week|Same days last week/);
        expect(aria(html)).toMatch(/Last week .+, week before /);
        expect(aria(html)).not.toMatch(/This week/);
        if (size === 'L') expect(html).toMatch(/Week before<\/span>/);
      }
    }
    expect(texts(draw(mon, 'compare', 'A', 'L')!).join(' ')).toMatch(/vs week before/);
    // Any other day keeps this week against last week.
    const thu = draw(full(), 'compare', 'A', 'L')!;
    expect(texts(thu).join(' ')).toMatch(/This week.*Last week/);
    expect(texts(thu).join(' ')).not.toMatch(/Week before/);
    // With nothing to set against on a Monday, it names the week that is missing.
    const none = texts(draw(input({ now: new Date(2026, 10, 23, 9) }), 'compare', 'A', 'M')!).join(' ');
    expect(none).toMatch(/The week before has no steps recorded, so there is nothing to set last week against/);
  });
  test('Week vs last, Lines: a day with no reading is a gap in the running total, never 0, and the marker sits on the newest reading', () => {
    // Thursday: this week is Monday to Wednesday. Steps on Tuesday only; last week Monday and Wednesday, not Tuesday.
    const at = (j: number) => ({ 19: 7000, 21: 9000, 26: null, 27: 8000, 28: null } as Record<number, number | null>)[j];
    const steps = days.map((_, i) => { const j = i - (DAYS - 30); return j in { 19: 1, 20: 1, 21: 1, 26: 1, 27: 1, 28: 1 } ? at(j) ?? null : 5000; });
    const sparse = input({ health: { steps, activeKcal: null, exerciseMinutes: null, sleepHours: null, mindfulMinutes: null } });
    for (const size of ['M', 'L'] as const) {
      const html = draw(sparse, 'compare', 'B', size)!;
      const pts = (d: string) => [...d.matchAll(/([ML])([\d.]+) ([\d.]+)/g)].map(p => ({ cmd: p[1], x: Number(p[2]), y: Number(p[3]) }));
      const mine = pts(html.match(/<path d="([^"]*)" fill="none" stroke="url\(#[^)]*-g-0\)"/)![1]);
      const lastWeek = pts(html.match(/<path d="([^"]*)" fill="none" stroke="[^"]*" stroke-width="2.5" stroke-dasharray/)![1]);
      // This week: one point (Tuesday's 8,000), not Monday at 0 and Wednesday carried at 8,000.
      expect(mine).toHaveLength(1);
      // Last week: Monday stands apart from Wednesday, with no point for Tuesday between them.
      expect(lastWeek.map(p => p.cmd)).toEqual(['M', 'M', 'L', 'L', 'L', 'L']);
      expect(lastWeek[0].x).toBeLessThan(mine[0].x);
      expect(lastWeek[1].x).toBeGreaterThan(mine[0].x);
      expect(lastWeek.some(p => Math.abs(p.x - mine[0].x) < 0.5)).toBe(false);
      // The marker is on Tuesday's point.
      const dot = html.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="2"/)!;
      expect(Number(dot[1])).toBeCloseTo(mine[0].x);
      expect(Number(dot[2])).toBeCloseTo(mine[0].y);
    }
  });
  test('streaks: training weeks on plan, logging days, routine days', () => {
    const t = trainingStreak([3, 2, 3, 4, 3, 3, 4, 1], 3);
    expect(t.n).toBe(5);
    expect(t.marks.at(-1)).toBe('now');
    expect(trainingStreak([3, 3, 3], 3).n).toBe(3);
    // Ten weeks on plan and a new week just begun: the streak is 10, not capped at the eight weeks the dots show.
    const long = trainingStreak([3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 0], 3);
    expect(long.n).toBe(10);
    expect(long.marks).toHaveLength(8);
    expect(long.marks.at(-1)).toBe('now');
    // Food logged on the last 4 days up to yesterday, not yet today: 4, and today is still to go.
    const l = loggingStreak([key(new Date(2026, 10, 22)), key(new Date(2026, 10, 23)), key(new Date(2026, 10, 24)), key(new Date(2026, 10, 25))], NOW);
    expect(l.n).toBe(4);
    expect(l.marks).toHaveLength(21);
    expect(l.marks.at(-1)).toBe('now');
    expect(loggingStreak([], NOW).n).toBe(0);
    expect(routinesStreak(null)).toBeNull();
    expect(routinesStreak({ days: [{ s: 2, d: 2 }, { s: 2, d: 1 }], from: 0, streak: 0, next: null })!.marks).toEqual([1, 'now']);
  });
  test('goal date: on pace gives a date; rising weight toward a lower goal gives no date', () => {
    const at = null;
    const down = days.map((day, i) => ({ day, kg: (184 - i * 0.1) * KG, at }));
    const w = weighOf(down, days, 178 * KG, NOW)!;
    const on = etaOf(w, 178 * KG, 186 * KG, NOW);
    expect(on.kind).toBe('on');
    if (on.kind === 'on') { expect(on.days).toBeGreaterThan(0); expect(on.date.getTime()).toBeGreaterThan(NOW.getTime()); expect(on.frac).toBeGreaterThan(0); }
    const up = days.map((day, i) => ({ day, kg: (181 + i * 0.1) * KG, at }));
    const away = etaOf(weighOf(up, days, 178 * KG, NOW), 178 * KG, 186 * KG, NOW);
    expect(away.kind).toBe('away');
    expect(texts(drawTile({ id: 'eta', style: 'A', size: 'M', options: {}, colors: theme, mode: 'dark', data: buildTileData(input({ weighIns: up, weightGoalKg: 178 * KG })), uid: 'e' })!).join(' ')).toMatch(/Moving away from 178 lb/);
    expect(etaOf(w, null, null, NOW).kind).toBe('nogoal');
    expect(etaOf(null, 178 * KG, null, NOW).kind).toBe('none');
    // A higher goal works the other way round.
    expect(etaOf(weighOf(up, days, 190 * KG, NOW), 190 * KG, 180 * KG, NOW).kind).toBe('on');
  });
  test('VO2 max history: one reading a week, oldest first, rounded', () => {
    expect(vo2Of(null)).toBeNull();
    expect(vo2Of([{ at: NOW, value: 0 }])).toBeNull();
    const v = vo2Of([
      { at: new Date(2026, 8, 1), value: 40.04 }, { at: new Date(2026, 8, 3), value: 40.62 }, // the same week: the newer one is kept
      { at: new Date(2026, 9, 6), value: 42.18 }, { at: new Date(2026, 7, 4), value: 39.9 },
    ])!;
    expect(v.vals).toEqual([39.9, 40.6, 42.2]);
    expect(v.now).toBe(42.2);
    expect(v.first).toBe(39.9);
    expect(v.since).toBe('August');
    expect(v.months).toEqual(['Aug', 'Sep', 'Oct']);
  });
  test('workout calendar marks days with training and today in progress', () => {
    const m = monthOf({ [key(new Date(2026, 10, 2))]: 45, [key(new Date(2026, 10, 25))]: 30 }, NOW, 'this', 'Legs A');
    expect(m.count).toBe(2);
    expect(m.live).toBe(true);
    expect(m.cells[25].kind).toBe('now');
    expect(m.cells[26].kind).toBe('future');
    expect(m.lead).toBe(6); // November 2026 starts on a Sunday
    // Tuesday, December 1: Monday, November 30 is in this week too, though the calendar shows December.
    const tue = new Date(2026, 11, 1, 9, 0);
    const dec = monthOf({ [key(new Date(2026, 10, 30))]: 50, [key(new Date(2026, 10, 29))]: 40 }, tue, 'this', null);
    expect(dec.thisWeek).toBe(1);
    expect(dec.count).toBe(0);
    // A workout going today is not yet counted.
    expect(monthOf({ [key(tue)]: 20 }, tue, 'this', 'Legs A').thisWeek).toBe(0);
    expect(monthOf({ [key(tue)]: 20 }, tue, 'this', null).thisWeek).toBe(1);
  });
  test('bedtime takes both ends of a night from Apple Health, and never sets Oura\'s hours against Apple Health\'s wake time', () => {
    // Apple Health and Oura both recorded the last 7 nights. Apple Health: 11:00 PM to 6:30 AM. Oura: 9 h asleep, which would
    // put "bedtime" at 9:30 PM if it were taken off Apple Health's wake time.
    const at = (i: number, h: number, m: number) => new Date(2026, 10, 26 - (DAYS - 1 - i), h, m).getTime();
    const wakeAt = days.map((_, i) => at(i, 6, 30)), bedAt = days.map((_, i) => at(i - 1, 23, 0));
    const sleepFrom = days.map(() => 'oura' as const);
    const mixed = (over: Partial<HomeInput>) => input({
      health: { steps: null, activeKcal: null, exerciseMinutes: null, sleepHours: days.map(() => 9), mindfulMinutes: null },
      sources: { activity: 'Apple Health', sleep: 'Oura', body: 'Apple Health' }, wakeAt, sleepFrom, ...over,
    });
    // With Apple Health's own start of each night, both ends are Apple Health's, and the tile says so.
    const both = bedOf(mixed({ bedAt }))!;
    expect(both.n).toBe(7);
    expect(both.nights.every(x => !x.miss && x.fell === -60 && x.wake === 390)).toBe(true);
    expect(both.src).toBe('Apple Health');
    // Without it (Oura's bedtimes are dropped, Apple Health's start unread), an Oura night has no data rather than a made-up time.
    expect(bedOf(mixed({ bedAt: null }))).toBeNull();
    const some = bedOf(mixed({ bedAt: bedAt.map((ms, i) => (i === DAYS - 1 ? null : ms)) }))!;
    expect(some.n).toBe(6);
    expect(some.lastMiss).toBe(true);
    expect(some.nights.filter(x => !x.miss).every(x => x.fell === -60)).toBe(true);
    // A night whose hours are Apple Health's own may still be worked out from its wake time.
    const apple = bedOf(mixed({ bedAt: null, sleepFrom: days.map(() => 'apple' as const), sources: { activity: 'Apple Health', sleep: 'Apple Health', body: 'Apple Health' },
      health: { steps: null, activeKcal: null, exerciseMinutes: null, sleepHours: days.map(() => 7.5), mindfulMinutes: null } }))!;
    expect(apple.n).toBe(7);
    expect(apple.fell).toBe(-60);
  });
  test('sample data fills the new tiles\' missing readings, and a real reading wins', () => {
    const d = buildTileData(input({ weighIns: days.map((day, i) => ({ day, kg: (184.4 - i * 0.08) * KG, at: null })) })).nt!;
    const filled = withDemoNewTiles(d, input({ weighIns: days.map((day, i) => ({ day, kg: (184.4 - i * 0.08) * KG, at: null })) }));
    expect(filled.heart?.hi).toBeGreaterThan(0);
    expect(filled.vo2?.vals.length).toBe(26);
    expect(filled.pin.steps?.v).toBeGreaterThan(0);
    expect(filled.eta.kind).toBe('on');
    expect(filled.weigh?.goal).toBe(SAMPLE_GOAL_LB);
    const real = buildTileData(full()).nt!;
    expect(withDemoNewTiles(real, full()).heart).toEqual(real.heart);
  });
});
