import type { HealthSource, SleepSpan } from './source';

/** One value a day, oldest first. A day is null when nothing was recorded or it could not be read, so it shows
 * as no reading rather than as a false 0. */
export type DaySeries = (number | null)[];
/** Steps, active calories, exercise minutes and hours asleep for a run of days, oldest first. Held in memory
 * only: never saved, synced or sent. A list is null when today's reading could not be made, so the tile is left
 * out instead of showing a false 0. */
export type HealthDays = {
  steps: DaySeries | null; sleepHours: DaySeries | null; activeKcal: DaySeries | null; exerciseMinutes: DaySeries | null;
  waterMl: DaySeries | null; mindfulMinutes: DaySeries | null;
  /** Where each day's sleep came from, beside `sleepHours`, once Apple Health and Oura are merged a day at a time. */
  sleepFrom?: ('oura' | 'apple' | null)[];
  /** When each night's sleep started and ended (ms since 1970), beside `sleepHours`: the start of the first stretch asleep and the end
   * of the last one, from Apple Health's sleep records. Null for a night with nothing asleep recorded. Oura doesn't send these. */
  sleepBedAt?: (number | null)[]; sleepWakeAt?: (number | null)[];
  /** Where each day's steps came from, beside `steps`, when Oura's are among them. */
  stepsFrom?: ('oura' | 'apple' | null)[];
  /** Body-fat readings from the last 90 days, oldest first, as percentages to one decimal. Null when unread. */
  bodyFat: number[] | null;
  /** When the newest body-fat reading was taken, so an old one is shown with its date. Null with no reading. */
  bodyFatAt?: Date | null;
};
/** How far back body fat is read. Most people measure it now and then, not daily. */
export const BODY_FAT_DAYS = 90;
const HOUR = 3_600_000;
const parts = (day: string) => day.split('-').map(Number) as [number, number, number];
/** Local midnight at the start of a `YYYY-MM-DD` day. */
export const dayStart = (day: string) => { const [y, m, d] = parts(day); return new Date(y, m - 1, d); };
/** Local midnight at the end of the day. Calendar maths, so a 23 or 25 hour day is still one day. */
export const dayEnd = (day: string) => { const [y, m, d] = parts(day); return new Date(y, m - 1, d + 1); };
/** A night belongs to the day you wake up on: from 6 pm the evening before to noon, by the clock on the wall. */
export const nightOf = (day: string) => { const [y, m, d] = parts(day); return { from: new Date(y, m - 1, d - 1, 18), to: new Date(y, m - 1, d, 12) }; };

/** The last `count` local days ending on the day of `now`, oldest first, as `YYYY-MM-DD`. */
export function lastDays(now: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - i));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
}

export type Range = readonly [number, number];
/** Clips to the window, drops bad stretches, and merges overlaps into separate ranges in order. */
export function union(spans: readonly Pick<SleepSpan, 'start' | 'end'>[], from: number, to: number): Range[] {
  const clipped = spans.map(span => [Math.max(span.start.getTime(), from), Math.min(span.end.getTime(), to)] as const)
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of clipped) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end); else merged.push([start, end]);
  }
  return merged;
}
export const length = (ranges: readonly Range[]) => ranges.reduce((sum, [start, end]) => sum + end - start, 0);
export function overlap(a: readonly Range[], b: readonly Range[]): number {
  let total = 0;
  for (const [s1, e1] of a) for (const [s2, e2] of b) total += Math.max(0, Math.min(e1, e2) - Math.max(s1, s2));
  return total;
}

/** Hours asleep inside a window. Overlapping stretches (a watch and a phone both tracking) count once, and
 * time any device marked awake is taken out, even from another device's broad asleep block. */
export function hoursAsleep(spans: readonly SleepSpan[], from: Date, to: Date): number {
  const asleep = union(spans.filter(span => !span.awake), from.getTime(), to.getTime());
  const awake = union(spans.filter(span => span.awake), from.getTime(), to.getTime());
  return (length(asleep) - overlap(asleep, awake)) / HOUR;
}

/** When a night's sleep started and ended: the start of the first stretch asleep and the end of the last one inside the window,
 * leaving out time any device marked awake at either end. Null when nothing asleep was recorded. */
export function nightBounds(spans: readonly SleepSpan[], from: Date, to: Date): { bed: number; wake: number } | null {
  const awake = union(spans.filter(span => span.awake), from.getTime(), to.getTime());
  const asleep = union(spans.filter(span => !span.awake), from.getTime(), to.getTime())
    .flatMap(([start, end]) => {
      // Cut each asleep stretch around the awake ones, so a broad "in bed, asleep" block that a watch marked awake at the end doesn't
      // push the wake time later than the person was actually asleep.
      let pieces: [number, number][] = [[start, end]];
      for (const [as, ae] of awake) pieces = pieces.flatMap(([s, e]) => ae <= s || as >= e ? [[s, e]] as [number, number][] : [[s, as], [ae, e]].filter(([x, y]) => y > x) as [number, number][]);
      return pieces;
    }).filter(([start, end]) => end - start >= 60_000);
  return asleep.length ? { bed: asleep[0][0], wake: asleep[asleep.length - 1][1] } : null;
}

/** Reads the given days if the person has already been asked. Never prompts. Nothing past `now` is counted. */
export async function readHealthDays(source: HealthSource | null, days: readonly string[], now = new Date()): Promise<HealthDays | null> {
  if (!source || !days.length || await source.access() !== 'asked') return null;
  const last = days.length - 1, cap = (date: Date) => new Date(Math.min(date.getTime(), now.getTime()));
  // One whole number per day from a day total, or null for a day with nothing recorded. An earlier day that
  // failed only loses its bar. Today failing means there is no honest number to show.
  const totals = async (read: (from: Date, to: Date) => Promise<number | null>) => {
    const counts = await Promise.all(days.map(async (day): Promise<number | null | 'failed'> => {
      const from = dayStart(day), to = cap(dayEnd(day));
      if (to <= from) return null;
      try { const count = await read(from, to); return typeof count === 'number' && Number.isFinite(count) && count >= 0 ? Math.round(count) : null; } catch { return 'failed'; }
    }));
    return counts[last] === 'failed' ? null : counts.map(count => count === 'failed' ? null : count);
  };
  const [steps, activeKcal, exerciseMinutes, waterMl, mindfulMinutes] = await Promise.all([
    totals((from, to) => source.steps(from, to)),
    totals((from, to) => source.activeEnergy(from, to)),
    totals((from, to) => source.exerciseMinutes(from, to)),
    totals((from, to) => source.water(from, to)),
    // Two apps logging the same session count it once.
    totals(async (from, to) => { const ranges = union(await source.mindful(from, to), from.getTime(), to.getTime()); return ranges.length ? length(ranges) / 60_000 : null; }),
  ]);
  let bodyFat: number[] | null, bodyFatAt: Date | null = null;
  try {
    const [y, m, d] = parts(days[last]);
    const readings = (await source.bodyFat(new Date(y, m - 1, d - BODY_FAT_DAYS + 1)))
      .filter(r => r.at <= now && Number.isFinite(r.at.getTime()) && Number.isFinite(r.percent) && r.percent > 0 && r.percent < 100)
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    bodyFat = readings.map(r => Math.round(r.percent * 10) / 10);
    bodyFatAt = readings.length ? readings[readings.length - 1].at : null;
  } catch { bodyFat = null; }
  let sleepHours: DaySeries | null, bounds: ({ bed: number; wake: number } | null)[] | null = null;
  try {
    const spans = await source.sleep(nightOf(days[0]).from, cap(nightOf(days[last]).to));
    // A night with nothing asleep recorded is no reading, not a night of zero hours.
    sleepHours = days.map(day => { const night = nightOf(day), to = cap(night.to), hours = to > night.from ? hoursAsleep(spans, night.from, to) : 0; return hours > 0 ? hours : null; });
    bounds = days.map((day, i) => { if (sleepHours?.[i] == null) return null; const night = nightOf(day), to = cap(night.to); return nightBounds(spans, night.from, to); });
  } catch { sleepHours = null; }
  return { steps, sleepHours, sleepFrom: sleepHours?.map(h => h == null ? null : 'apple'), ...(bounds ? { sleepBedAt: bounds.map(b => b?.bed ?? null), sleepWakeAt: bounds.map(b => b?.wake ?? null) } : {}),
    activeKcal, exerciseMinutes, waterMl, mindfulMinutes, bodyFat, bodyFatAt };
}
