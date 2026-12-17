import { sleepScore } from './model';

/*
 * Body (option A in the Recovery score options, Dec 10, 2026): a trial only. Nothing in the app shows it or counts it.
 * Will picked Cole's plan, which keeps the Sleep pillar as it is and asks for this to be worked out on real nights first, to be
 * looked at again after the Jan 12 launch. To check it, run bodyMorning over the HRV, resting heart rate and sleep in a Progress
 * export; there is no hidden screen and nothing is saved.
 *
 * Each morning: HRV (50%), resting heart rate (20%) and hours asleep (30%), each against the person's own last 60 days.
 * A part is 75 at their usual and moves 20 points for each standard deviation away (higher HRV is better, lower resting heart
 * rate is better, more sleep is better), clamped to 0..100. HRV is compared on a log scale, as sports science does (natural log
 * of the reading), since it is skewed. With fewer than 14 earlier readings of HRV and resting heart rate, or either missing
 * that morning, the morning is the Sleep pillar's own score instead.
 */

export const BODY_WEIGHTS = { hrv: 0.5, rhr: 0.2, sleep: 0.3 } as const;
export const BODY_USUAL_DAYS = 60, BODY_MIN_READINGS = 14, BODY_AT_USUAL = 75, BODY_PER_SD = 20;

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const clamp = (v: number) => Math.max(0, Math.min(100, v));

function zOf(today: number, earlier: number[]): number {
  const n = earlier.length, mean = earlier.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(earlier.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
  return sd > 0 ? (today - mean) / sd : 0;
}

export interface BodyMorning {
  value: number | null;
  /** 'body' when HRV and resting heart rate had enough history, 'sleep' when it fell back to the Sleep pillar, null with nothing. */
  basis: 'body' | 'sleep' | null;
  parts: { hrv: number | null; rhr: number | null; sleep: number | null };
}

/** The last morning's trial score. Each series is one value a day, oldest first, the last being this morning; null for a day
 * with no reading. Only the 60 days before this morning count toward the usual. */
export function bodyMorning(hrv: readonly (number | null)[], rhr: readonly (number | null)[], sleepHours: readonly (number | null)[], sleepGoalMin: number | null = null): BodyMorning {
  const last = <T,>(a: readonly T[]) => a[a.length - 1];
  const before = (a: readonly (number | null)[]) => a.slice(Math.max(0, a.length - 1 - BODY_USUAL_DAYS), -1).filter(ok);
  const h = last(hrv), r = last(rhr), s = last(sleepHours);
  const hb = before(hrv), rb = before(rhr), sb = before(sleepHours);
  const sleepOnly = ok(s) ? Math.round(100 * sleepScore(s, sleepGoalMin)) : null;
  if (!ok(h) || !ok(r) || hb.length < BODY_MIN_READINGS || rb.length < BODY_MIN_READINGS) {
    return { value: sleepOnly, basis: sleepOnly == null ? null : 'sleep', parts: { hrv: null, rhr: null, sleep: sleepOnly } };
  }
  const hrvPart = clamp(BODY_AT_USUAL + BODY_PER_SD * zOf(Math.log(h), hb.map(Math.log)));
  const rhrPart = clamp(BODY_AT_USUAL - BODY_PER_SD * zOf(r, rb));
  // Sleep against their own usual needs some history too; without it, the night's own score stands in for that part.
  const sleepPart = ok(s) ? (sb.length >= BODY_MIN_READINGS ? clamp(BODY_AT_USUAL + BODY_PER_SD * zOf(s, sb)) : 100 * sleepScore(s, sleepGoalMin)) : null;
  const w = BODY_WEIGHTS, total = w.hrv + w.rhr + (sleepPart == null ? 0 : w.sleep);
  const value = (w.hrv * hrvPart + w.rhr * rhrPart + (sleepPart == null ? 0 : w.sleep * sleepPart)) / total;
  return { value: Math.round(value), basis: 'body', parts: { hrv: Math.round(hrvPart), rhr: Math.round(rhrPart), sleep: sleepPart == null ? null : Math.round(sleepPart) } };
}

/** Every morning's trial score over the series, oldest first: for checking it against how the person felt on real nights. */
export function bodyMornings(hrv: readonly (number | null)[], rhr: readonly (number | null)[], sleepHours: readonly (number | null)[], sleepGoalMin: number | null = null): BodyMorning[] {
  const n = Math.max(hrv.length, rhr.length, sleepHours.length), pad = (a: readonly (number | null)[]) => [...Array(n - a.length).fill(null), ...a];
  const H = pad(hrv), R = pad(rhr), S = pad(sleepHours);
  return Array.from({ length: n }, (_, i) => bodyMorning(H.slice(0, i + 1), R.slice(0, i + 1), S.slice(0, i + 1), sleepGoalMin));
}
