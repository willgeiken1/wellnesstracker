import type { Unit } from '@/features/onboarding/model';
import { dayScore, sameMix } from '@/features/score/day';

/**
 * What the Progress tab, its tiles and its screens read: one plain object, worked out on the phone from what is logged here
 * and what Apple Health and Oura send (see source.ts), or the sample set in Look around first (sample.ts).
 * Units are canonical: kilograms, centimetres, kcal, minutes. Every daily list runs oldest first and ends today; a day with
 * nothing to show is null, never 0. Held in memory only: nothing here is saved, synced or sent anywhere.
 */
export type Range = 'week' | 'month' | 'year';
export const RANGES: readonly Range[] = ['week', 'month', 'year'];
export type MetricKey = 'weight' | 'sleep' | 'hrv' | 'rhr' | 'steps' | 'active' | 'kcal' | 'training' | 'score';
export type Daily = (number | null)[];
/** How many days of history each daily list holds. */
export const HISTORY = 365;
export type Stage = 'awake' | 'rem' | 'core' | 'deep';
export interface Night {
  /** Minutes in bed, and of each stage. */
  min: number; deep: number; rem: number; core: number; awake: number;
  /** Minutes asleep that the source gave no stage for (a device that records no stages). They count toward time asleep,
   * never toward a stage, so while there are any the stage breakdown is shown as unavailable. */
  unstaged?: number;
  /** Minutes after midnight (bed may be negative: before midnight). Null when the source gives no times. */
  bed: number | null; wake: number | null;
  source: 'Oura' | 'Apple Health';
  /** The night in order, as [stage, minutes], when the source gives it. */
  segments: (readonly [Stage, number])[] | null;
}
export type MeasureKey = 'chest' | 'waist' | 'hips' | 'neck' | 'arm' | 'thigh';
export const MEASURE_KEYS: readonly MeasureKey[] = ['chest', 'waist', 'hips', 'neck', 'arm', 'thigh'];
export interface Measured { day: string; cm: Partial<Record<MeasureKey, number>> }
export type Pose = 'Front' | 'Side' | 'Back';
export interface ProgressPhoto { id: string; day: string; kg: number | null; pose: Pose; uri: string | null; /** Silhouette width for the sample photos. */ fig?: number }
export interface LiftBest { name: string; kg: number; reps: number; day: string; unit: Unit }
export type Pillars = { training: number | null; food: number | null; sleep: number | null };

export interface ProgressData {
  /** Today, YYYY-MM-DD, and the moment the data was read. */
  today: string; now: number;
  demo: boolean;
  unit: Unit;
  days: Record<MetricKey, Daily>;
  /** Today's pillars and the last 7 days' (oldest first, today last). */
  pillars: Pillars;
  /** Yesterday's day score, the gauge's comparison mark; null when yesterday counted other pillars than today. */
  yesterdayScore: number | null;
  /** Today's usual: the average score of the 28 days before today that counted the same pillars, or null. */
  usualScore: number | null;
  /** True when yesterday, or enough days for a usual, had a score but counted other pillars than today, so it isn't compared. */
  scoreOther: { yesterday: boolean; usual: boolean };
  /** For each of the last 7 days, the usual from the 28 days before it that counted the same pillars, or null. */
  weekUsual: (number | null)[];
  weekPillars: Pillars[];
  /** Each pillar's usual from the 28 days before today. The day score's usual is `usualScore`, which only counts days
   * like today: an average over days that counted other pillars would show a missing reading as a better or worse day. */
  baseline: { training: number | null; food: number | null; sleep: number | null };
  /** A plain line for each of the last 7 days (what was logged). */
  dayNotes: string[];
  night: Night | null;
  /** Wake time for the last 7 nights, minutes after midnight. */
  wake: Daily;
  /** When each of the last 7 nights' sleep began, minutes after midnight on that morning (negative: the evening before). */
  bed?: Daily;
  hrvBand: readonly [number, number] | null; rhrBand: readonly [number, number] | null;
  sleepGoalMin: number; stepGoal: number;
  /** heart: where the HRV and resting heart rate shown came from, which can be Apple Health even with Oura connected. */
  sources: { oura: boolean; apple: boolean; ouraSynced: string | null; heart: 'Oura' | 'Apple Health' | null };
  /** Where each day of `days.sleep` came from, when the health reading says (Oura, or Apple Health filling a gap). */
  sleepFrom?: ('Oura' | 'Apple Health' | null)[];
  /** Oura Readiness for the last 7 mornings, oldest first, and when Insight last fetched from Oura. Only with a ring connected. */
  readiness?: (number | null)[]; ouraCheckedAt?: string | null;
  /** Where each day of `days.steps` came from, when Oura's steps are among them. */
  stepsFrom?: ('Oura' | 'Apple Health' | null)[];
  /** `from` is where the weigh-ins shown came from: Apple Health, typed into Insight, or both; unset with none. */
  weight: { kg: number | null; day: string | null; /** When on its day the newest weigh-in was taken, where this phone knows it (epoch ms). */ at: number | null; startKg: number | null; startDay: string | null; goalKg: number | null; from?: 'health' | 'app' | 'both' };
  /** Body fat readings, oldest first; `health` marks one from a smart scale through Apple Health. */
  bodyFat: { day: string; pct: number; health?: boolean }[];
  measures: Measured[];
  photos: ProgressPhoto[];
  training: {
    goalMin: number | null; weekVolumeKg: number; lastWeekVolumeKg: number; sessions: number;
    /** Finished workouts and cardio sessions on each day of `days`, oldest first; the one going now isn't counted. */
    perDay: readonly number[];
    active: { name: string; min: number } | null;
    plan: { name: string | null; perWeek: number; done: number };
    next: { name: string; exercises: number; estMin: number; when: string } | null;
    records: LiftBest[]; streak: number;
  };
  /** `goalByDay` is each day's own calorie target, as it stood that day (same order as `days`); unset falls back to today's. */
  food: { goalKcal: number | null; eatenKcal: number | null; proteinG: number | null; proteinGoal: number | null; goalByDay?: (number | null)[] };
}

/* ---------- numbers ---------- */
export const LB = 2.2046226218487757, IN = 2.54;
export const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export function avg(list: readonly (number | null | undefined)[]): number | null {
  const n = list.filter(finite);
  return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null;
}
export const sum = (list: readonly (number | null | undefined)[]) => list.reduce<number>((a, b) => a + (finite(b) ? b : 0), 0);
export const r1 = (v: number) => Math.round(v * 10) / 10;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export function lastIndex(v: Daily) { let i = v.length - 1; while (i > 0 && v[i] == null) i--; return i; }

/* ---------- days ---------- */
const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseDay(day: string) { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(day: string, n: number) { const d = parseDay(day); return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); }
/** The `count` days ending on `today`, oldest first. */
export function daysEnding(today: string, count: number) { return Array.from({ length: count }, (_, i) => addDays(today, i - count + 1)); }
export const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DNL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MNL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Nov 22" */
export const dShort = (day: string | Date) => { const d = typeof day === 'string' ? parseDay(day) : day; return `${MN[d.getMonth()]} ${d.getDate()}`; };
/** "Sun, Nov 22" */
export const dLong = (day: string | Date) => { const d = typeof day === 'string' ? parseDay(day) : day; return `${DN[d.getDay()]}, ${dShort(d)}`; };
/** "Sunday, November 22" */
export const dFull = (day: string | Date) => { const d = typeof day === 'string' ? parseDay(day) : day; return `${DNL[d.getDay()]}, ${MNL[d.getMonth()]} ${d.getDate()}`; };
export const weekday = (day: string) => DN[parseDay(day).getDay()];
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);

/* ---------- metrics ---------- */
export interface MetricInfo {
  key: MetricKey; kind: 'line' | 'bar'; mini?: 'dots' | 'heat'; color: string; icon: string; best: 'min' | 'max';
  dec: number; line: boolean; partialToday: boolean; yearSum?: boolean;
}
export const METRICS: Record<MetricKey, MetricInfo> = {
  weight: { key: 'weight', kind: 'line', color: 'recovery', icon: 'weight', best: 'min', dec: 1, line: true, partialToday: false },
  sleep: { key: 'sleep', kind: 'bar', color: 'sleep', icon: 'sleep', best: 'max', dec: 2, line: false, partialToday: false },
  hrv: { key: 'hrv', kind: 'line', color: 'recovery', icon: 'heart', best: 'max', dec: 0, line: true, partialToday: false },
  rhr: { key: 'rhr', kind: 'line', mini: 'dots', color: 'recovery', icon: 'heart', best: 'min', dec: 0, line: true, partialToday: false },
  steps: { key: 'steps', kind: 'bar', mini: 'heat', color: 'training', icon: 'steps', best: 'max', dec: 0, line: false, partialToday: true },
  active: { key: 'active', kind: 'bar', color: 'training', icon: 'calories', best: 'max', dec: 0, line: false, partialToday: true },
  kcal: { key: 'kcal', kind: 'bar', mini: 'dots', color: 'food', icon: 'calories', best: 'max', dec: 0, line: false, partialToday: true },
  training: { key: 'training', kind: 'bar', color: 'training', icon: 'workouts', best: 'max', dec: 0, line: false, partialToday: true, yearSum: true },
  score: { key: 'score', kind: 'bar', color: 'accent', icon: 'score', best: 'max', dec: 0, line: false, partialToday: false },
};
export const TREND_KEYS: readonly Exclude<MetricKey, 'score'>[] = ['weight', 'sleep', 'hrv', 'rhr', 'steps', 'kcal', 'training'];
/** Trends a screen can open. Active energy is opened from Home's Active energy tile and is not one of Progress's own list. */
export const TREND_OPEN: readonly Exclude<MetricKey, 'score'>[] = [...TREND_KEYS, 'active'];

/** A metric's value in what the person sees: weight in their unit, the rest as stored. */
export const shown = (key: MetricKey, v: number | null, unit: Unit) => v == null ? null : key === 'weight' && unit === 'lb' ? v * LB : v;

export interface Series {
  v: Daily;
  /** Spoken label per point ("Today", "Sat, Nov 21", "November 2026"), the axis tick, and the short label in the bubble. */
  labels: string[]; ticks: string[]; sl: string[];
  /** The point still going (today), drawn lighter, or -1. */
  partial: number;
  /** The first day (or month) of each point. */
  keys: string[];
}
/** A metric over a range, in display units. Week is the last 7 days, month the last 30, year the last 12 months
 * (each month's average; training adds up the month). */
export function series(d: ProgressData, key: MetricKey, range: Range): Series {
  const m = METRICS[key], all = d.days[key], n = range === 'week' ? 7 : 30;
  if (range !== 'year') {
    const days = daysEnding(d.today, n), v = all.slice(-n).map(x => shown(key, x, d.unit));
    while (v.length < n) v.unshift(null);
    return {
      v, keys: days,
      labels: days.map((day, i) => i === n - 1 ? 'Today' : dLong(day)),
      sl: days.map(day => range === 'week' ? weekday(day) : dShort(day)),
      ticks: days.map((day, i) => range === 'week' ? weekday(day) : (n - 1 - i) % 7 === 0 ? (i === n - 1 ? 'Today' : dShort(day)) : ''),
      partial: m.partialToday ? n - 1 : -1,
    };
  }
  const t = parseDay(d.today), all365 = daysEnding(d.today, all.length);
  const months = Array.from({ length: 12 }, (_, i) => new Date(t.getFullYear(), t.getMonth() - 11 + i, 1));
  const v = months.map(mo => {
    const vals = all.filter((x, i) => { const day = parseDay(all365[i]); return day.getFullYear() === mo.getFullYear() && day.getMonth() === mo.getMonth(); });
    const got = vals.filter(finite);
    if (!got.length) return null;
    return shown(key, m.yearSum ? sum(got) : avg(got), d.unit);
  });
  return {
    v, keys: months.map(dayKey),
    labels: months.map(mo => `${MNL[mo.getMonth()]} ${mo.getFullYear()}`),
    ticks: months.map(mo => MN[mo.getMonth()].charAt(0)), sl: months.map(mo => MN[mo.getMonth()]), partial: -1,
  };
}
export function stats(v: Daily) {
  const n = v.filter(finite);
  return { avg: avg(v), max: n.length ? Math.max(...n) : null, min: n.length ? Math.min(...n) : null, n: n.length };
}

/* ---------- body ---------- */
/** When the weight goal is reached at the 30-day pace, or null when it is not heading there. */
export function goalEta(d: ProgressData): string | null {
  const w = d.weight, list = d.days.weight.slice(-30), first = list.findIndex(finite), lastI = lastIndex(list);
  if (w.kg == null || w.goalKg == null || first < 0 || !finite(list[lastI]) || lastI <= first) return null;
  // The 30-day pace: the change across the weigh-ins in the last 30 days, per day of that span.
  const rate = ((list[first] as number) - (list[lastI] as number)) / (lastI - first + 1);
  const toGo = w.kg - w.goalKg;
  if (!(rate > 0) || toGo <= 0) return null;
  return addDays(d.today, Math.round(toGo / rate));
}
/** Change over the last 30 days of weigh-ins, kg. */
export function change30(d: ProgressData) {
  const list = d.days.weight.slice(-30), a = list.find(finite), b = list[lastIndex(list)];
  return finite(a) && finite(b) ? b - a : null;
}
export const latestMeasures = (d: ProgressData) => d.measures[d.measures.length - 1] ?? null;
export function measureValue(d: ProgressData, key: MeasureKey): number | null {
  for (let i = d.measures.length - 1; i >= 0; i--) { const v = d.measures[i].cm[key]; if (finite(v)) return v; }
  return null;
}

/* ---------- the week ---------- */
export interface WeekReport {
  avgScore: number | null; workouts: number; volPct: number | null; sleepAvg: number | null; kcalAvg: number | null;
  onTarget: number; logged: number; wDeltaKg: number | null; shortNights: string[]; lowSteps: number; stepsAvg: number | null;
  prs: LiftBest[]; minutes: number; from: string; to: string;
  /** The usual the week's average is held to: today's usual (`usualScore`), and only while every day this week with a
   * score counted the same pillars as today, so the average and the usual are of like days. Null otherwise. */
  usual: number | null;
}
/** This week's numbers: the last 7 days, today last. */
export function weekReport(d: ProgressData): WeekReport {
  const days = daysEnding(d.today, 7), score = d.days.score.slice(-7), sleep = d.days.sleep.slice(-7), food = d.days.kcal.slice(-7, -1);
  const w = d.days.weight.slice(-8), loggedFood = food.filter(finite);
  // Each day is held to the calorie target it had then, so raising today's target doesn't rewrite the week, as the day scores don't.
  const goals = d.food.goalByDay?.slice(-7, -1), goalOn = (i: number) => { const g = goals?.[i]; return finite(g) && g > 0 ? g : d.food.goalKcal; };
  const onTarget = food.filter((k, i) => { const g = goalOn(i); return finite(k) && !!g && k >= g * 0.8 && k <= g * 1.15; }).length;
  const steps = d.days.steps.slice(-7, -1);
  const wa = w.find(finite), wb = w[lastIndex(w)];
  const t = d.training;
  return {
    avgScore: avg(score) == null ? null : Math.round(avg(score)!),
    workouts: t.sessions, volPct: t.lastWeekVolumeKg > 0 ? Math.round((t.weekVolumeKg / t.lastWeekVolumeKg - 1) * 100) : null,
    sleepAvg: avg(sleep), kcalAvg: avg(food) == null ? null : Math.round(avg(food)!), onTarget, logged: loggedFood.length,
    wDeltaKg: finite(wa) && finite(wb) && w.indexOf(wa) !== lastIndex(w) ? wb - wa : null,
    shortNights: sleep.map((h, i) => finite(h) && h * 60 < d.sleepGoalMin ? weekday(days[i]) : null).filter((x): x is string => !!x),
    lowSteps: steps.filter(s => finite(s) && s < d.stepGoal).length, stepsAvg: avg(d.days.steps.slice(-7)),
    prs: t.records.filter(r => r.day >= days[0]), minutes: sum(d.days.training.slice(-7)), from: days[0], to: days[6],
    usual: d.usualScore != null && d.weekPillars.every(p => dayScore(p) == null || sameMix(p, d.weekPillars[6])) ? d.usualScore : null,
  };
}

/** An empty data set: what a brand new person sees before anything is logged. */
export function emptyProgress(today: string, unit: Unit, now = Date.now()): ProgressData {
  const blank = (): Daily => Array(HISTORY).fill(null);
  return {
    today, now, demo: false, unit,
    days: { weight: blank(), sleep: blank(), hrv: blank(), rhr: blank(), steps: blank(), active: blank(), kcal: blank(), training: blank(), score: blank() },
    pillars: { training: null, food: null, sleep: null }, yesterdayScore: null, usualScore: null, scoreOther: { yesterday: false, usual: false }, weekUsual: Array(7).fill(null), weekPillars: Array.from({ length: 7 }, () => ({ training: null, food: null, sleep: null })),
    baseline: { training: null, food: null, sleep: null }, dayNotes: Array(7).fill(''),
    night: null, wake: Array(7).fill(null), hrvBand: null, rhrBand: null, sleepGoalMin: 480, stepGoal: 8000,
    sources: { oura: false, apple: false, ouraSynced: null, heart: null },
    weight: { kg: null, day: null, at: null, startKg: null, startDay: null, goalKg: null },
    bodyFat: [], measures: [], photos: [],
    training: { goalMin: null, weekVolumeKg: 0, lastWeekVolumeKg: 0, sessions: 0, perDay: Array(HISTORY).fill(0), active: null, plan: { name: null, perWeek: 3, done: 0 }, next: null, records: [], streak: 0 },
    food: { goalKcal: null, eatenKcal: null, proteinG: null, proteinGoal: null },
  };
}
