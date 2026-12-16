import { foodDayScore, sleepScore, stepsScore, STEPS_SHARE, type FoodDay } from './model';

/**
 * The day score: one number for how a single day went, the average of three pillars that each count a third
 * (Training, Food and Sleep). A pillar with nothing to go on (no food logged, no sleep reading) is left out rather than scored as 0, and a day with no
 * pillar at all has no score. Worked out on the phone each time it is shown; never saved, synced or exported.
 */
export interface DayInput {
  /** A workout (or cardio) was finished that day. */
  trained: boolean;
  /** A workout is still going that day and none was finished: its minutes so far against the daily training goal, 0 to
   * 1. It counts for that share only, so the pillar can still rise while the workout goes on. */
  going?: number | null;
  /** Workouts in the 7 days ending that day, and the plan's workouts a week. A rest day earns the week's progress. */
  weekWorkouts: number; perWeek: number;
  /** Steps that day, or null with no reading. */
  steps: number | null;
  food: FoodDay;
  sleepHours: number | null;
  /** The sleep goal from Settings › Goals, in minutes: the night scores full marks at it. The default when left out. */
  sleepGoalMin?: number | null;
  /** Training has been logged at least once, so a day without a workout is a rest day and not unknown. */
  logsTraining: boolean;
}
export interface DayPillars { training: number | null; food: number | null; sleep: number | null }
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function dayPillars(d: DayInput): DayPillars {
  const goal = Math.min(7, Math.max(1, Math.round(d.perWeek) || 3));
  const hasSteps = d.steps != null && d.steps > 0;
  let training: number | null = null;
  const going = d.going != null && Number.isFinite(d.going) ? clamp01(d.going) : null;
  if (d.logsTraining || d.trained || going != null || hasSteps) {
    const lifted = d.trained ? 1 : going != null ? going : d.logsTraining ? clamp01(d.weekWorkouts / goal) : null;
    const walk = hasSteps ? stepsScore(d.steps as number) : null;
    training = Math.round(100 * (lifted == null ? walk! : walk == null ? lifted : (1 - STEPS_SHARE) * lifted + STEPS_SHARE * walk));
  }
  const food = d.food.logged ? Math.round(100 * foodDayScore(d.food)) : null;
  const sleep = d.sleepHours != null && d.sleepHours > 0 ? Math.round(100 * sleepScore(d.sleepHours, d.sleepGoalMin)) : null;
  return { training, food, sleep };
}
/** Which pillars a day counted, as a key such as 'training+food'. Two day scores only say anything about each other when
 * their keys match: leaving a pillar out changes what the average is of (100 Training, 80 Food and 5h asleep make 71,
 * the same day with no sleep reading makes 90), so a missing reading must never read as a better or worse day. */
export const pillarMix = (p: DayPillars) => (['training', 'food', 'sleep'] as const).filter(k => p[k] != null).join('+');
export const sameMix = (a: DayPillars | null | undefined, b: DayPillars | null | undefined) => !!a && !!b && pillarMix(a) === pillarMix(b);
/** A usual needs this many earlier days that counted the same pillars as the day it is compared with. */
export const USUAL_MIN_DAYS = 7;
/** The average day score of `prior` days that counted the same pillars as `day`, or null with fewer than `USUAL_MIN_DAYS`. */
export function usualFor(day: DayPillars, prior: readonly DayPillars[]): number | null {
  const same = prior.filter(p => sameMix(p, day)).map(dayScore).filter((n): n is number => n != null);
  return same.length >= USUAL_MIN_DAYS ? Math.round(same.reduce((a, b) => a + b, 0) / same.length) : null;
}
/** The average of the pillars that have something to go on, or null. */
export function dayScore(p: DayPillars): number | null {
  const got = [p.training, p.food, p.sleep].filter((n): n is number => n != null);
  return got.length ? Math.round(got.reduce((a, b) => a + b, 0) / got.length) : null;
}
