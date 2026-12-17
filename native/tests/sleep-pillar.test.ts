import { readinessNow, sleepFacts, wakeSummary, minutesOnMorning } from '../src/features/score/sleep-facts';
import { asleepHm, clockOf, factsLine, gapHm, gapLong, gapShort, goalHm, wakeLine } from '../src/features/score/sleep-words';
import { bodyMorning, bodyMornings, BODY_MIN_READINGS } from '../src/features/score/body-trial';
import { nightBounds } from '../src/features/health/days';
import { buildTileData, DAYS, tileReady, type HomeInput } from '../src/features/home/tiles/data';
import { buildState, tileView } from '../src/features/home/tiles/state';
import { DEFAULT_UNITS, drawTile } from '../src/features/home/tiles/studio';
import { createTheme } from '../src/design/tokens';
import { checkedWhen, goalLabelBelow } from '../src/features/score/sleep-screen';
import { setAndroidCopy, t } from '../src/i18n/en';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

// Made-up readings only.
const clock12 = (m: number) => clockOf(m, false);

describe('the Sleep pillar facts', () => {
  test('hours asleep score 0 at 4 h and full at the goal, and the night is said against that goal', () => {
    // 6h 53m against an 8h goal: 2h 53m of the 4 hours between 4h and 8h.
    const f = sleepFacts(6 + 53 / 60, 480);
    expect(f).toEqual({ minutes: 413, score: 72, goalMin: 480, gapMin: -67, atGoal: false });
    expect(factsLine(f)).toBe('6h 53m asleep · 1h 07m below your 8h goal');
    expect(gapShort(f)).toBe('1h 07m below goal');
    expect(sleepFacts(4, 480).score).toBe(0);
    expect(sleepFacts(8, 480).score).toBe(100);
    expect(sleepFacts(9, 480).score).toBe(100);
    // Each person's own goal moves where full marks are.
    expect(sleepFacts(6.5, 390).score).toBe(100);
    expect(sleepFacts(6 + 53 / 60, 570).score).toBe(52);
    expect(gapLong(sleepFacts(8.5, 480))).toBe('30 min over your 8h goal');
  });
  test('within 5 minutes of the goal is at the goal, and a goal from Settings is used as set', () => {
    expect(gapShort(sleepFacts(7 + 57 / 60, 480))).toBe('At your goal');
    expect(gapLong(sleepFacts(7, 450))).toBe('30 min below your 7h 30m goal');
  });
  test('a night with no reading is left out, never scored 0', () => {
    for (const h of [null, undefined, 0, NaN]) expect(sleepFacts(h as number | null, 480)).toMatchObject({ minutes: null, score: null, gapMin: null });
    expect(factsLine(sleepFacts(null, 480))).toBe('No sleep recorded last night');
  });
  test('an unusable goal falls back to 8 hours', () => {
    expect(sleepFacts(7, 0).goalMin).toBe(480);
    expect(sleepFacts(7, NaN).goalMin).toBe(480);
  });
  test('durations read the same way everywhere', () => {
    expect(asleepHm(363)).toBe('6h 03m');
    expect(gapHm(60)).toBe('1h');
    expect(gapHm(-25)).toBe('25 min');
    expect(goalHm(480)).toBe('8h');
  });
});

describe('when you woke, against your usual (described, never scored)', () => {
  test('the usual is the middle of the earlier nights and needs 3 of them', () => {
    const w = wakeSummary([370, 380, null, 375, 381]);
    expect(w).toMatchObject({ at: 381, usual: 375, valid: 4, of: 5, off: 6, near: true });
    expect(wakeLine(w, clock12)).toBe('Woke at 6:21 AM, near your usual 6:15 AM');
    expect(wakeSummary([370, 380, 400]).usual).toBeNull();
    expect(wakeLine(wakeSummary([370, 380, 400]), clock12)).toBe('Woke at 6:40 AM');
  });
  test('later and earlier say by how much', () => {
    expect(wakeLine(wakeSummary([360, 360, 360, 450]), clock12)).toBe('Woke at 7:30 AM, 1h 30m later than your usual 6:00 AM');
    expect(wakeLine(wakeSummary([360, 360, 360, 330]), clock12)).toBe('Woke at 5:30 AM, 30 min earlier than your usual 6:00 AM');
  });
  test('a wake just before midnight and one just after are minutes apart, not a day', () => {
    const w = wakeSummary([-10, -5, 5, 10]);
    expect(w.usual).toBe(-5);
    expect(w.off).toBe(15);
    expect(clock12(-5)).toBe('11:55 PM');
  });
  test('no wake time last night says so', () => {
    expect(wakeLine(wakeSummary([360, 360, 360, null]), clock12)).toBe('No wake time last night');
  });
  test('a wake time is counted from midnight on the morning the night ends', () => {
    const day = '2026-12-10', at = new Date(2026, 11, 10, 6, 21).getTime();
    expect(minutesOnMorning(at, day)).toBe(381);
    expect(minutesOnMorning(new Date(2026, 11, 9, 23, 50).getTime(), day)).toBe(-10);
    expect(clockOf(381, true)).toBe('06:21');
  });
  test('a morning that changes the clocks still reads the wake time off the clock', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/Chicago';
    try {
      // Clocks went forward at 2 AM on Mar 8 2026 and back at 2 AM on Nov 1 2026: 6:21 AM is 381 on both mornings.
      expect(minutesOnMorning(new Date(2026, 2, 8, 6, 21).getTime(), '2026-03-08')).toBe(381);
      expect(minutesOnMorning(new Date(2026, 10, 1, 6, 21).getTime(), '2026-11-01')).toBe(381);
      expect(minutesOnMorning(new Date(2026, 9, 31, 23, 50).getTime(), '2026-11-01')).toBe(-10);
    } finally {
      process.env.TZ = tz;
    }
  });
  test('the short form for a tile leaves the usual time out', () => {
    expect(wakeLine(wakeSummary([374, 374, 374, 307]), clock12, true)).toBe('Woke at 5:07 AM, 1h 07m earlier than usual');
    expect(wakeLine(wakeSummary([360, 360, 360, 450]), clock12, true)).toBe('Woke at 7:30 AM, 1h 30m later than usual');
    expect(wakeLine(wakeSummary([370, 380, null, 375, 381]), clock12, true)).toBe('Woke at 6:21 AM, near your usual');
  });
});

describe('a night begins at the first sleep and ends at the last', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, h < 18 ? 10 : 9, h, m);
  const span = (a: Date, b: Date, awake = false) => ({ start: a, end: b, awake } as never);
  test('awake stretches at the ends are cut off, and specks under a minute are ignored', () => {
    const spans = [span(at(22, 40), at(6, 30)), span(at(6, 5), at(6, 30), true), span(at(6, 50), new Date(at(6, 50).getTime() + 30_000))];
    expect(nightBounds(spans, at(18), at(12))).toEqual({ bed: at(22, 40).getTime(), wake: at(6, 5).getTime() });
  });
  test('nothing asleep gives no night', () => {
    expect(nightBounds([span(at(23), at(1), true)], at(18), at(12))).toBeNull();
  });
});

describe('Oura Readiness on its own card', () => {
  test("today's reading, with when Insight last checked Oura", () => {
    const r = readinessNow([70, 80, 85], '2026-12-10T13:05:00Z');
    expect(r).toMatchObject({ value: 85, day: 'today', week: [null, null, null, null, 70, 80, 85] });
    expect(r?.checkedAt?.toISOString()).toBe('2026-12-10T13:05:00.000Z');
  });
  test("yesterday's shows until today's comes in; nothing older and nothing stands in", () => {
    expect(readinessNow([70, 80, null])).toMatchObject({ value: 80, day: 'yesterday', checkedAt: null });
    expect(readinessNow([70, null, null])).toBeNull();
    expect(readinessNow([])).toBeNull();
    expect(readinessNow(null)).toBeNull();
  });
  test('when Insight last checked Oura is said with its day once it was not today, on the person\'s clock', () => {
    const now = new Date(2026, 11, 10, 9, 0);
    expect(checkedWhen(new Date(2026, 11, 10, 8, 5), '12', now)).toEqual({ day: null, at: '8:05 AM' });
    expect(checkedWhen(new Date(2026, 11, 9, 21, 10), '24', now)).toEqual({ day: 'yesterday', at: '21:10' });
    expect(checkedWhen(new Date(2026, 11, 7, 21, 10), '12', now)).toEqual({ day: 'Mon', at: '9:10 PM' });
  });
});

describe('the Body trial score (computed only, never shown)', () => {
  const steady = (v: number, n: number) => Array.from({ length: n }, (_, i) => v + (i % 2 ? 2 : -2));
  test('with too little history it falls back to the Sleep pillar', () => {
    expect(bodyMorning([50, 52], [55, 54], [7, 6.5])).toMatchObject({ basis: 'sleep', value: 63 });
    expect(bodyMorning([50, 52], [55, 54], [7, 6.5], 390)).toMatchObject({ basis: 'sleep', value: 100 });
    expect(bodyMorning([50], [55], [null])).toMatchObject({ basis: null, value: null });
  });
  test('a usual morning lands near 75, and a better HRV and lower resting heart rate raise it', () => {
    const n = BODY_MIN_READINGS + 6, hrv = steady(50, n), rhr = steady(55, n), sleep = Array(n).fill(7);
    const usual = bodyMorning([...hrv, 50], [...rhr, 55], [...sleep, 7]);
    expect(usual.basis).toBe('body');
    expect(usual.value).toBeGreaterThanOrEqual(70);
    expect(usual.value).toBeLessThanOrEqual(80);
    const good = bodyMorning([...hrv, 60], [...rhr, 50], [...sleep, 7]);
    expect(good.value!).toBeGreaterThan(usual.value!);
    expect(bodyMornings(hrv, rhr, sleep)).toHaveLength(n);
  });
});

describe('Home: the Sleep and Oura Readiness tiles', () => {
  const NOW = new Date(2026, 11, 10, 9, 30);
  const days = Array.from({ length: DAYS }, (_, i) => { const d = new Date(2026, 11, 10 - (DAYS - 1 - i)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const emptyDay = { kcal: null, protein: null, carbs: null, fat: null, goalKcal: null, goalProtein: null, meals: [] };
  const sleepHours = days.map((_, i) => i === DAYS - 1 ? 6 + 53 / 60 : i % 5 === 0 ? null : 7.5);
  const wakeAt = days.map((day, i) => { const [y, m, d] = day.split('-').map(Number); return i % 5 === 0 ? null : new Date(y, m - 1, d, 6, i === DAYS - 1 ? 21 : 14).getTime(); });
  function input(over: Partial<HomeInput> = {}): HomeInput {
    return {
      now: NOW, days, weightUnit: 'lb', water: { unit: 'oz', goal: 3, litres: days.map(() => 0), drinks: [], containers: [] }, food: days.map(() => emptyDay), nextMeal: null, recentFoods: [], weighIns: [], weightGoalKg: null,
      volumeKg: days.map(() => 0), volumeByGroupKg: {}, volumeLastWeekKg: 0, workoutsThisWeek: 0, active: null, upNext: null,
      health: { steps: null, activeKcal: null, exerciseMinutes: null, sleepHours, mindfulMinutes: null }, detail: null, recovery: null, score: null,
      sources: { activity: 'Apple Health', sleep: 'Apple Health', body: 'Apple Health' },
      goals: { steps: 8000, exercise: 30, active: 500, sleepHours: 8, mindful: 10 }, wakeAt, ...over,
    };
  }
  const colors = createTheme('dark');
  const draw = (id: string, data: ReturnType<typeof buildTileData>, size: 'S' | 'M' = 'M') =>
    drawTile({ id, style: 'A', size, options: { size }, colors, mode: 'dark', data, units: DEFAULT_UNITS, uid: 't' }) ?? '';

  test('the Sleep tile says the score, hours against the goal and the wake time, worded like the Sleep screen', () => {
    const data = buildTileData(input());
    expect(data.sleepPillar).toMatchObject({ score: 72, minutes: 413, asleep: '6h 53m', gapLong: '1h 07m below your 8h goal', wake: 'Woke at 6:21 AM, near your usual' });
    expect(data.sleepPillar?.week).toHaveLength(7);
    const html = draw('recovery', data);
    expect(html).toContain('6h 53m asleep · 1h 07m below your 8h goal');
    expect(html).toContain('Woke at 6:21 AM, near your usual');
    expect(html).toContain('Sleep score 72 of 100');
    expect(draw('recovery', data, 'S')).toContain('1h 07m below goal');
  });
  test('the wake time follows the 24-hour clock setting', () => {
    const html = drawTile({ id: 'recovery', style: 'A', size: 'M', options: { size: 'M' }, colors, mode: 'dark', data: buildTileData(input()), units: { ...DEFAULT_UNITS, clock: '24' }, uid: 't' }) ?? '';
    expect(html).toContain('Woke at 06:21, near your usual');
  });
  test('with no night recorded the Sleep tile says it is left out, never 0', () => {
    const data = buildTileData(input({ health: { steps: null, activeKcal: null, exerciseMinutes: null, sleepHours: sleepHours.map((h, i) => i === DAYS - 1 ? null : h), mindfulMinutes: null } }));
    expect(data.sleepPillar).toMatchObject({ score: null, minutes: null });
    const html = draw('recovery', data);
    expect(html).toContain('No sleep recorded · left out today');
    expect(html).not.toContain('0 / 100');
  });
  test('the Sleep tile waits for a sleep source; Readiness waits for a ring and says why', () => {
    expect(tileReady(input({ health: null })).recovery).toBe(false);
    expect(tileReady(input()).recovery).toBe(true);
    const s = buildState(input(), DEFAULT_UNITS, () => undefined);
    expect(tileView(s, 'readiness', 'A', 'M', {})).toEqual({ empty: 'ring' });
    // A ring that hasn't sent a reading yet says so, rather than that nothing was recorded last night.
    const synced = buildState(input({ readiness: { values: days.map(() => null), checkedAt: null } }), DEFAULT_UNITS, () => undefined);
    expect(tileView(synced, 'readiness', 'A', 'M', {})).toEqual({ empty: 'ringSync' });
  });
  test('with no wake times all week (Oura alone sends none) the tile leaves the wake line out', () => {
    const data = buildTileData(input({ wakeAt: days.map(() => null) }));
    expect(data.sleepPillar?.wake).toBeNull();
    const html = draw('recovery', data);
    expect(html).toContain('6h 53m asleep · 1h 07m below your 8h goal');
    expect(html).not.toContain('No wake time');
  });
  test("Readiness shows Oura's number and when Insight checked Oura, and yesterday's reading is marked as yesterday's", () => {
    const checkedAt = new Date(2026, 11, 10, 8, 5).toISOString();
    const today = buildTileData(input({ readiness: { values: days.map((_, i) => i < DAYS - 3 ? null : 80 + i - DAYS), checkedAt } }));
    expect(today.readiness).toMatchObject({ value: 79, stale: false, checked: '8:05 AM' });
    expect(draw('readiness', today)).toContain('From your ring · checked 8:05 AM');
    expect(draw('readiness', today)).toContain('Oura’s own number, not in your Insight Score');
    const stale = buildTileData(input({ readiness: { values: days.map((_, i) => i === DAYS - 2 ? 77 : null), checkedAt } }));
    expect(stale.readiness).toMatchObject({ value: 77, stale: true });
    const html = draw('readiness', stale);
    expect(html).toContain('Yesterday');
    expect(html).toContain('Today’s shows once your ring syncs');
    expect(tileReady(input({ readiness: { values: days.map(() => null), checkedAt } })).readiness).toBe(false);
  });
});

test('on Android, where sleep comes only from Oura, the Sleep screen with no source names Oura alone', () => {
  setAndroidCopy(true);
  try { expect(t('sleepNoSource')).toBe('Sleep comes from Oura, and nothing has come in yet.'); }
  finally { setAndroidCopy(false); }
  expect(t('sleepNoSource')).toBe('Sleep comes from Apple Health or Oura, and nothing has come in from either yet.');
});

describe('the sleep track\'s goal label', () => {
  // A 297 pt track from 3h to 9h, as on a 393 pt iPhone.
  const W = 297, x = (min: number) => (min - 180) / 360 * W;
  test('sits above the bar beside the night\'s, as in the mockup, when the night is an hour or more from the goal', () => {
    expect(goalLabelBelow(x(413), x(480), W)).toBe(false); // 6h 53m against an 8h goal
  });
  test('drops below the bar only when the two marks would run into each other', () => {
    expect(goalLabelBelow(x(460), x(480), W)).toBe(true);
    expect(goalLabelBelow(null, x(480), W)).toBe(false);
  });
  test('near the right end, where both labels are held inside the track, drops below though the marks are apart', () => {
    // 8h 55m against an 8h goal: the marks are 45 pt apart, but both labels are pushed in from the right edge to 7.5 pt apart.
    expect(goalLabelBelow(x(535), x(480), W)).toBe(true);
    expect(goalLabelBelow(x(540), x(540), W)).toBe(true); // a 9h goal and a 9h night, both at the edge
  });
  test('near the left end the labels are held inside the track the same way', () => {
    // Marks 49.5 pt apart at 3h and 4h; both labels are pushed in from the left edge to 7.5 pt apart.
    expect(goalLabelBelow(x(240), x(180), W)).toBe(true);
    expect(goalLabelBelow(x(180), x(240), W)).toBe(true);
    // A short night far from a 6h 30m goal keeps both labels above the bar.
    expect(goalLabelBelow(x(180), x(390), W)).toBe(false);
  });
});
