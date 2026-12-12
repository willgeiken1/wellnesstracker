import type { HealthDays } from '@/features/health/days';

/** Hours slept on the sample week's six nights before last night, oldest first, from the design's example week. */
const WEEK_HOURS = [5.6, 7.2, 6.4, 8, 7.6, 8.16];
/** Last night in the example week: 6 h 53 m. */
const LAST_NIGHT_HOURS = 413 / 60;

/** The example week's seven nights, oldest first, ending last night. Progress's sample week shows the same nights. */
export const SAMPLE_NIGHTS: readonly number[] = [...WEEK_HOURS, LAST_NIGHT_HOURS];
/** When each of those nights ended, in minutes after midnight on that morning, oldest first (last night 6:21 AM). */
export const SAMPLE_WAKES: readonly number[] = [370, 405, 365, 380, 435, 460, 381];

const anySleep = (h: HealthDays | null) => !!h?.sleepHours?.some(v => typeof v === 'number' && v > 0);

/**
 * Sample data has no Apple Health or Oura, and the app stores no sleep of its own, so the example week would show
 * "No data" for sleep on every day. While the owner is the sample-data one and no real sleep was read, Home gets the
 * example week's nights instead. Made up, held in memory only, never saved, synced or sent.
 */
export function withDemoSleep(health: HealthDays | null, owner: string | null | undefined, days: number, now = new Date()): HealthDays | null {
  if (owner !== 'demo' || anySleep(health) || days < 1) return health;
  const week = SAMPLE_NIGHTS.slice(-days), lead = <T,>(list: readonly T[]) => [...Array.from({ length: days - list.length }, () => null), ...list];
  // Each wake time on its own morning, the last one this morning, so the Sleep tile and the Sleep screen agree.
  const wakes = SAMPLE_WAKES.slice(-days).map((min, i, all) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - (all.length - 1 - i), 0, min).getTime());
  return {
    steps: null, activeKcal: null, exerciseMinutes: null, waterMl: null, mindfulMinutes: null, bodyFat: null,
    ...health,
    sleepHours: lead(week),
    sleepWakeAt: lead(wakes),
  };
}
