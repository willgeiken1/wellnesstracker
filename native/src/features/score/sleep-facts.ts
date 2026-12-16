import { SLEEP_FLOOR, sleepGoalMinOf, sleepScore } from './model';

/*
 * The Sleep pillar, said plainly (Cole's plan, Will picked it Dec 10, 2026). Pure functions only: numbers in, numbers out.
 * The words are in ./sleep-words.ts.
 *
 * Score      0 at SLEEP_FLOOR hours asleep, full at the person's own sleep goal from Settings, a straight line between
 *            (model.ts sleepScore; Will, Dec 16, 2026: each person sets their own sleep goal).
 * Goal       the night against that same goal: how far below or over it.
 * Wake time  a description only, never in any score: last night's wake time against the middle of the nights before it.
 * Readiness  Oura's own number, on its own, with the day it is for. Never in the Insight Score or the day score.
 */

/** Within this many minutes of the goal, a night is "at your goal". */
export const GOAL_NEAR_MIN = 5;
/** Within this many minutes of the usual, a wake time is "near your usual". */
export const WAKE_NEAR_MIN = 15;
/** How many earlier wake times it takes before there is a usual to compare with. */
export const WAKE_USUAL_MIN_NIGHTS = 3;

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export interface SleepFacts {
  /** Minutes asleep last night, or null when no night was recorded (left out, never 0). */
  minutes: number | null;
  /** The Sleep pillar's score, 0 to 100, or null with no night. */
  score: number | null;
  /** The sleep goal from Settings, in minutes. */
  goalMin: number;
  /** Minutes asleep minus the goal: below the goal is negative. Null with no night. */
  gapMin: number | null;
  /** Within GOAL_NEAR_MIN of the goal. */
  atGoal: boolean;
}

/** Last night's Sleep pillar and how it compares with the goal. `hours` is last night's hours asleep, null with no night. */
export function sleepFacts(hours: number | null | undefined, goalMin: number): SleepFacts {
  const goal = sleepGoalMinOf(goalMin);
  if (!ok(hours) || hours <= 0) return { minutes: null, score: null, goalMin: goal, gapMin: null, atGoal: false };
  const minutes = Math.round(hours * 60), gapMin = minutes - goal;
  return { minutes, score: Math.round(100 * sleepScore(hours, goal)), goalMin: goal, gapMin, atGoal: Math.abs(gapMin) <= GOAL_NEAR_MIN };
}

/** Where the score starts to rise, in minutes asleep, for drawing how the score works. It reaches full at the goal (SleepFacts.goalMin). */
export const SCORE_ZERO_MIN = SLEEP_FLOOR * 60;

/* A wake time is kept as minutes after midnight on the morning it ends (−360 is 6 PM the evening before, 720 is noon), the
   window the app reads a night in (health/days.ts nightOf). Counting from the evening keeps a 11:50 PM and a 12:10 AM wake
   20 minutes apart, not 23 hours. */
const EVENING = -360;
const fromEvening = (m: number) => m - EVENING;

/** Minutes after midnight that `ms` falls at, on the day `day` (YYYY-MM-DD), local time. Can be negative (the evening before). */
export function minutesOnMorning(ms: number, day: string): number {
  // Read off the wall clock, not elapsed time, so a morning that changes the clocks (23 or 25 hours long) still reads 6:21 as 381.
  const [y, mo, d] = day.split('-').map(Number), at = new Date(ms);
  const days = Math.round((Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) - Date.UTC(y, mo - 1, d)) / 86_400_000);
  return days * 1440 + at.getHours() * 60 + at.getMinutes();
}

export interface WakeSummary {
  /** Last night's wake time, minutes after midnight, or null with no reading. */
  at: number | null;
  /** The middle of the earlier nights' wake times, or null while there are fewer than WAKE_USUAL_MIN_NIGHTS. */
  usual: number | null;
  /** The earlier nights' wake times that had a reading, oldest first. */
  earlier: number[];
  /** How many of the nights given (last night included) had a wake time. */
  valid: number;
  /** How many nights were looked at. */
  of: number;
  /** Last night against the usual, in minutes: later is positive. Null without both. */
  off: number | null;
  near: boolean;
}

function median(values: number[]): number | null {
  const s = values.slice().sort((a, b) => a - b), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
}

/** Last night's wake time against the middle of the nights before it. `wakes` is minutes after midnight for each night,
 * oldest first, the last one being last night; null for a night with no wake time. A description only: it never scores. */
export function wakeSummary(wakes: readonly (number | null | undefined)[]): WakeSummary {
  const list = wakes.map(w => ok(w) ? Math.round(w) : null), of = list.length;
  const at = of ? list[of - 1] : null;
  const earlier = list.slice(0, -1).filter((w): w is number => w != null);
  const valid = earlier.length + (at != null ? 1 : 0);
  const mid = earlier.length >= WAKE_USUAL_MIN_NIGHTS ? median(earlier.map(fromEvening)) : null;
  const usual = mid == null ? null : Math.round(mid + EVENING);
  const off = at != null && usual != null ? fromEvening(at) - fromEvening(usual) : null;
  return { at, usual, earlier, valid, of, off, near: off != null && Math.abs(off) <= WAKE_NEAR_MIN };
}

export interface ReadinessNow {
  /** Oura's Readiness, 0 to 100. */
  value: number;
  /** Today's reading, or yesterday's while today's hasn't come from Oura yet. Nothing older is shown, and nothing stands in. */
  day: 'today' | 'yesterday';
  /** When Insight last fetched from Oura, if known. */
  checkedAt: Date | null;
  /** The last 7 mornings, oldest first, null where Oura sent none. */
  week: (number | null)[];
}

/** Oura Readiness for the card, from Oura's readings oldest first (the last is today). Null when there is nothing to show:
 * no ring, or no reading today or yesterday. */
export function readinessNow(readiness: readonly (number | null | undefined)[] | null | undefined, checkedAt?: string | null): ReadinessNow | null {
  if (!readiness?.length) return null;
  const list = readiness.map(v => ok(v) && v > 0 ? Math.round(v) : null), n = list.length;
  const today = list[n - 1], yesterday = n > 1 ? list[n - 2] : null;
  const value = today ?? yesterday;
  if (value == null) return null;
  const at = checkedAt ? Date.parse(checkedAt) : NaN;
  const week = list.slice(-7);
  while (week.length < 7) week.unshift(null);
  return { value, day: today != null ? 'today' : 'yesterday', checkedAt: Number.isFinite(at) ? new Date(at) : null, week };
}
