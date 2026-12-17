import type { HomeInput } from './tiles/data';
import { compareOf, etaOf, heartOf, vo2Of, type NewTilesData } from './tiles/new-data';

/*
 * Sample data (Look around) has no Apple Health, no Oura and no goal weight, so Heart rate today, VO2 max, Goal date and the
 * steps in Pinned numbers and Week vs last would only show their empty states. While the owner is the sample-data one, those
 * readings that are still missing get the example values below instead, so every new tile can be looked at. Made up, held
 * in memory only, never saved, synced or sent; a real reading always wins.
 */

const KG_PER_LB = 0.45359237;
/** The example goal weight, a few pounds under the sample weigh-ins (184.4 down to 182.1 lb). */
export const SAMPLE_GOAL_LB = 178;
/** Steps on the example's last 30 days, oldest first, today last (today's partial day). */
const SAMPLE_STEPS: readonly number[] = [
  7420, 9180, 6310, 8840, 10220, 5960, 7730, 8410, 9650, 6880, 7290, 11040, 6120, 8030,
  7810, 9320, 6540, 8970, 10480, 6210, 7950, 8620, 9870, 7150, 7540, 11380, 6430, 8260, 9110, 5480,
];
/** Heart rate by the hour on the example day, [lowest, highest]: asleep until 6, a walk at 8, a workout at 17. */
const SAMPLE_HEART_HOURS: readonly (readonly [number, number])[] = [
  [52, 58], [50, 56], [49, 55], [50, 57], [51, 58], [52, 60], [56, 74], [62, 88], [70, 118], [64, 92], [62, 86], [64, 90],
  [66, 96], [63, 88], [62, 84], [64, 90], [66, 98], [92, 156], [74, 112], [66, 90], [62, 84], [60, 80], [56, 72], [54, 66],
];
/** VO2 max a week for 26 weeks, oldest first: a slow climb from 41.2 to 43.8 mL/(kg·min). */
const SAMPLE_VO2: readonly number[] = [
  41.2, 41.3, 41.1, 41.5, 41.6, 41.4, 41.8, 41.9, 42.1, 41.9, 42.2, 42.4, 42.3,
  42.6, 42.5, 42.8, 42.9, 43.1, 42.9, 43.2, 43.3, 43.5, 43.4, 43.6, 43.7, 43.8,
];

/** The sample readings for today, cut at the current hour. */
function sampleHeart(now: Date) {
  const hours = SAMPLE_HEART_HOURS.map((h, i) => (i <= now.getHours() ? ([h[0], h[1]] as [number, number]) : null));
  const seen = hours.filter((h): h is [number, number] => !!h);
  const min = Math.min(...seen.map(h => h[0])), max = Math.max(...seen.map(h => h[1]));
  const average = Math.round(seen.reduce((t, h) => t + (h[0] + h[1]) / 2, 0) / seen.length);
  return { heartDay: { average, min, max }, heartHours: hours };
}

/** Fills the new tiles' missing readings with the example values, for sample data only. */
export function withDemoNewTiles(nt: NewTilesData, input: HomeInput): NewTilesData {
  const { now } = input;
  const out: NewTilesData = { ...nt, pin: { ...nt.pin }, compare: { ...nt.compare } };
  if (!out.heart) {
    const rest = input.recovery?.rhr?.at(-1);
    out.heart = heartOf({ stepsHourly: null, activeHourly: null, exerciseHourly: null, night: null, bedtimes: null, mindful: null, bodyFat: null, ...sampleHeart(now) },
      typeof rest === 'number' ? rest : 54, input.recovery?.source ?? 'Apple Health', now);
  }
  if (!out.vo2) {
    out.vo2 = vo2Of(SAMPLE_VO2.map((value, i) => ({ value, at: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SAMPLE_VO2.length - 1 - i) * 7, 7, 30) })));
  }
  if (!out.pin.steps) {
    out.pin.steps = { v: SAMPLE_STEPS[SAMPLE_STEPS.length - 1], goal: input.goals.steps, src: 'Apple Health' };
    out.compare.steps = compareOf(SAMPLE_STEPS, now, 'steps');
  }
  if (out.eta.kind === 'nogoal') {
    const goalKg = SAMPLE_GOAL_LB * KG_PER_LB, first = input.weighIns[0];
    out.eta = etaOf(out.weigh, goalKg, first ? first.kg : null, now);
    if (out.weigh && out.weigh.goal == null) out.weigh = { ...out.weigh, goal: SAMPLE_GOAL_LB };
  }
  return out;
}
