import { AppState } from 'react-native';
import { dropWhenOwnerChanges } from '@/core/session-memory';
import { appleHealth } from './apple';
import type { HealthSource } from './source';

/* Every screen used to ask Apple Health again for every day it shows: Home its 7 days, Food 14, Progress 30, each one query
   per day per reading, and all of them again on each return after a minute. Days that are over do not change while the app
   stays open, so they are read once and every screen shares the answer. Only a window that reaches up to now is asked again,
   and only once it is a minute old. Reopening the app, or a connection changing (focus-read.ts), forgets everything. */

/** How long an answer for a window that reaches now stands for another screen (the same minute focus-read.ts keeps a read). */
export const LIVE_MS = 60_000;
/** How long an answer for a window that is over stands, in case Apple Health fills in a past day while the app stays open. */
export const PAST_MS = 30 * 60_000;
/** A window that ends this close to the moment it is asked reaches now. */
const NOW_SLACK = 5_000;

type Entry = { at: number; era: number; past: boolean; value: Promise<unknown> };
/** Bumped to forget every answer at once. */
let era = 0;
const wrapped = new WeakMap<HealthSource, HealthSource>();
/** Every reader's answers, so forgetting lets go of them and nothing read for one person stays in memory for the next. */
const answers = new Set<Map<string, Entry>>();
let listening = false;

/** Forgets every remembered answer: the next read of each window asks Apple Health again. A read still on its way when this
 * runs is not kept either (its era is over), so it cannot bring back what was forgotten. */
export function forgetHealthReads() { era++; answers.forEach(kept => kept.clear()); }
// Signing out, deleting the account or leaving the demo forgets every Health answer held for whoever was using the app.
dropWhenOwnerChanges('health-shared-reads', forgetHealthReads);

/** One reader for `source` shared by every screen: each window is asked for once while its answer stands. */
export function shared(source: HealthSource | null): HealthSource | null {
  if (!source) return null;
  const known = wrapped.get(source);
  if (known) return known;
  if (!listening) {
    listening = true;
    // Registered before any screen's own listener, so screens that read again on reopening never get an answer from before.
    try { AppState.addEventListener('change', state => { if (state === 'active') forgetHealthReads(); }); } catch { listening = false; }
  }
  const kept = new Map<string, Entry>();
  answers.add(kept);
  function once<T>(name: string, args: unknown[], ends: Date | null, read: () => Promise<T>): Promise<T> {
    const now = Date.now(), past = !!ends && ends.getTime() < now - NOW_SLACK;
    // A window up to now is the same window a moment later: its end is "now", not the millisecond it was asked.
    const key = [name, ...args.map(arg => arg instanceof Date ? (arg === ends && !past ? 'now' : arg.getTime()) : String(arg))].join('|');
    const hit = kept.get(key);
    if (hit && hit.era === era && now - hit.at < (hit.past ? PAST_MS : LIVE_MS)) return hit.value as Promise<T>;
    const value = read(), entry: Entry = { at: now, era, past, value };
    kept.set(key, entry);
    // A failed read is not remembered: the next one asks again.
    value.catch(() => { if (kept.get(key) === entry) kept.delete(key); });
    return value;
  }
  const vo2History = source.vo2MaxHistory?.bind(source);
  const made: HealthSource = {
    access: () => once('access', [], null, () => source.access()),
    async request() { try { await source.request(); } finally { forgetHealthReads(); } },
    weights: since => once('weights', [since], null, () => source.weights(since)),
    steps: (from, to) => once('steps', [from, to], to, () => source.steps(from, to)),
    activeEnergy: (from, to) => once('activeEnergy', [from, to], to, () => source.activeEnergy(from, to)),
    exerciseMinutes: (from, to) => once('exerciseMinutes', [from, to], to, () => source.exerciseMinutes(from, to)),
    sleep: (from, to) => once('sleep', [from, to], to, () => source.sleep(from, to)),
    heart: (metric, from, to) => once('heart', [metric, from, to], to, () => source.heart(metric, from, to)),
    water: (from, to) => once('water', [from, to], to, () => source.water(from, to)),
    mindful: (from, to) => once('mindful', [from, to], to, () => source.mindful(from, to)),
    bodyFat: since => once('bodyFat', [since], null, () => source.bodyFat(since)),
    vo2Max: () => once('vo2Max', [], null, () => source.vo2Max()),
    ...(vo2History ? { vo2MaxHistory: (since: Date) => once('vo2MaxHistory', [since], null, () => vo2History(since)) } : null),
    workouts: (from, to) => once('workouts', [from, to], to, () => source.workouts(from, to)),
  };
  wrapped.set(source, made);
  return made;
}

let apple: { source: HealthSource | null } | undefined;
/** Apple Health through the one shared reader. Null where Apple Health cannot work. */
export function sharedAppleHealth(): HealthSource | null {
  apple ??= { source: shared(appleHealth()) };
  return apple.source;
}

/** For tests: forget the reader and its answers, so the next test's Apple Health starts fresh. */
export function resetSharedHealth() { apple = undefined; forgetHealthReads(); }
