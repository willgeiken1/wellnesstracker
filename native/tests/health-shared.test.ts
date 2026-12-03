import { AppState } from 'react-native';
import { clearSessionMemory, ownerChanged } from '../src/core/session-memory';
import { lastDays, readHealthDays } from '../src/features/health/days';
import { readRecovery } from '../src/features/health/recovery';
import { forgetHealthReads, LIVE_MS, shared } from '../src/features/health/shared';
import type { HealthSource } from '../src/features/health/source';

// A connected Apple Health with made-up numbers; every query it answers is counted.
function counted() {
  const calls = { n: 0 };
  const answer = <T,>(v: T) => jest.fn(async () => { calls.n++; return v; });
  const source: HealthSource = {
    access: answer('asked' as const), request: answer(undefined), weights: answer([]), steps: answer(8000), activeEnergy: answer(420),
    exerciseMinutes: answer(31), sleep: answer([]), heart: answer({ average: 50, min: 40, max: 60 }), water: answer(null), mindful: answer([]),
    bodyFat: answer([]), vo2Max: answer(null), workouts: answer([]),
  };
  return { source, calls };
}
// Home, then Food, then Progress, as someone opens them: what each asks Apple Health for when it first shows.
async function openTabs(source: HealthSource, now: Date) {
  await readHealthDays(source, lastDays(now, 7), now); await readRecovery(source, lastDays(now, 7), now);
  await readHealthDays(source, lastDays(now, 14), now);
  await readHealthDays(source, lastDays(now, 30), now); await readRecovery(source, lastDays(now, 30), now);
}

// Two in the afternoon: last night is over, today is not.
const NOON = new Date(2026, 11, 3, 14, 0, 0);
// The shared reader listens for the app reopening the first time a screen uses it.
const added = jest.spyOn(AppState, 'addEventListener');
beforeEach(() => { jest.useFakeTimers({ now: NOON }); forgetHealthReads(); });
afterEach(() => jest.useRealTimers());

test('Home, Food and Progress share the days they all show: past days are asked for once, not once per screen', async () => {
  const alone = counted();
  await openTabs(alone.source, NOON);
  const together = counted(), one = shared(together.source)!;
  await openTabs(one, NOON);
  // Each screen used to ask for every day it shows (about 350 queries for the three). Now each day is asked for once.
  expect(alone.calls.n).toBeGreaterThan(300);
  expect(together.calls.n).toBeLessThan(alone.calls.n * 0.7);
  expect(shared(together.source)).toBe(one);
});

test('coming back after a minute asks again only for today, never for days that are over', async () => {
  const { source, calls } = counted(), one = shared(source)!;
  await openTabs(one, NOON);
  calls.n = 0;
  // Within the minute a screen that opens again reuses everything.
  jest.setSystemTime(NOON.getTime() + 30_000);
  await openTabs(one, new Date());
  expect(calls.n).toBe(0);
  jest.setSystemTime(NOON.getTime() + LIVE_MS + 1000);
  const before = jest.mocked(source.steps).mock.calls.length;
  await openTabs(one, new Date());
  // Each screen used to read all its days again (about 350 queries for the three). Now only today's windows, the night that
  // reaches now and the latest readings are asked for.
  expect(calls.n).toBeGreaterThan(0);
  expect(calls.n).toBeLessThan(20);
  expect(jest.mocked(source.steps).mock.calls.slice(before).map(([from]) => from.getDate())).toEqual([NOON.getDate()]);
});

test('two screens asking at the same moment share the one query in flight', async () => {
  const { source } = counted(), one = shared(source)!;
  const from = new Date(2026, 11, 1), to = new Date(2026, 11, 2);
  const [a, b] = await Promise.all([one.steps(from, to), one.steps(from, to)]);
  expect([a, b]).toEqual([8000, 8000]);
  expect(source.steps).toHaveBeenCalledTimes(1);
});

test('reopening the app, a new connection and a failed read are never answered from what was kept', async () => {
  const { source } = counted(), one = shared(source)!;
  const from = new Date(2026, 11, 1), to = new Date(2026, 11, 2);
  await one.steps(from, to);
  // Reopening the app: Apple Health most likely has something new.
  const change = added.mock.calls.find(([type]) => type === 'change')![1];
  change('active');
  await one.steps(from, to);
  expect(source.steps).toHaveBeenCalledTimes(2);
  // Apple's sheet closing changes what can be read.
  await one.request();
  await one.steps(from, to);
  expect(source.steps).toHaveBeenCalledTimes(3);
  // A read that failed is asked again next time.
  jest.mocked(source.water).mockRejectedValueOnce(new Error('busy'));
  await expect(one.water(from, to)).rejects.toThrow('busy');
  await one.water(from, to);
  expect(source.water).toHaveBeenCalledTimes(2);
});

test('signing out, deleting the account or a new person signing in lets go of every Health answer, even one still on its way', async () => {
  const { source } = counted(), one = shared(source)!;
  const from = new Date(2026, 11, 1), to = new Date(2026, 11, 2);
  await one.steps(from, to);
  clearSessionMemory();
  await one.steps(from, to);
  expect(source.steps).toHaveBeenCalledTimes(2);
  // A read that lands after the person left is not handed to whoever comes next.
  let land!: (v: number) => void;
  jest.mocked(source.water).mockImplementationOnce(() => new Promise(resolve => { land = resolve; }));
  const leaving = one.water(from, to);
  ownerChanged();
  land(5);
  await leaving;
  await one.water(from, to);
  expect(source.water).toHaveBeenCalledTimes(2);
});
