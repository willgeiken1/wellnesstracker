import { randomUUID } from 'node:crypto';
import { localDatabase } from './server/sqlite';
import { Repository } from '../src/data/repository';
import { WorkoutStore } from '../src/data/workout/store';
import { seedDemo } from '../fixtures/demo';
import { buildProgress } from '../src/features/progress/source';

/* Helpers for the Look around first tests: the sample, seeded at a fixed clock. Test files mock expo-sqlite themselves. */
export const AFTERNOON = new Date(2026, 10, 22, 16, 12), DAWN = new Date(2026, 10, 22, 6, 0);
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** "7:40" or "15:20": a stamp's local time on a 24-hour clock. */
export const clockOf = (ms: number) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** A fresh sample-data namespace seeded as Look around first seeds it at `now`. Close `sqlite` when done. */
export async function demoAt(now: Date) {
  const { db, repo: account, sqlite } = await localDatabase();
  const repo = new Repository(db, 'demo', account.device, randomUUID);
  seedDemo(repo, now.getTime());
  return { repo, store: new WorkoutStore(repo), sqlite };
}
/** Progress for the sample, as useProgress builds it. */
export const progressAt = (store: WorkoutStore, now: Date) => buildProgress({ store, now, demo: true, health: null, recovery: null, ring: null });
/** Fakes Date alone, so a screen draws the sample day at a fixed clock while timers run as usual. Undo with jest.useRealTimers(). */
export function fixClock(now: Date) {
  jest.useFakeTimers({ now, doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'hrtime', 'performance'] });
}
