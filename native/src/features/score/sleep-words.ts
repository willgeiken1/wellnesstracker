import { t } from '@/i18n/en';
import type { SleepFacts, WakeSummary } from './sleep-facts';

/* The Sleep pillar's facts in words: "6h 53m asleep · 1h 07m below your 8h goal", "Woke at 6:21 AM, near your usual 6:14 AM". */

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, key: string) => key in values ? String(values[key]) : all);
const two = (n: number) => (n < 10 ? '0' : '') + n;

/** Minutes asleep as "6h 53m" (minutes always two digits, so the column doesn't shift). */
export function asleepHm(min: number): string { const m = Math.max(0, Math.round(min)); return `${Math.floor(m / 60)}h ${two(m % 60)}m`; }
/** A gap as "1h 07m", "1h" or "25 min". */
export function gapHm(min: number): string {
  const m = Math.abs(Math.round(min)), h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}h${r ? ` ${two(r)}m` : ''}` : `${r} min`;
}
/** The goal as "8h" or "7h 30m". */
export function goalHm(min: number): string { const m = Math.round(min), h = Math.floor(m / 60), r = m % 60; return `${h}h${r ? ` ${r}m` : ''}`; }

/** "1h 07m below your 8h goal", or null with no night. */
export function gapLong(f: SleepFacts): string | null {
  if (f.gapMin == null) return null;
  const goal = goalHm(f.goalMin);
  return f.atGoal ? fill(t('sleepGapAt'), { goal }) : fill(t(f.gapMin < 0 ? 'sleepGapBelow' : 'sleepGapOver'), { gap: gapHm(f.gapMin), goal });
}
/** "1h 07m below goal", or null with no night. */
export function gapShort(f: SleepFacts): string | null {
  if (f.gapMin == null) return null;
  return f.atGoal ? t('sleepGapAtShort') : fill(t(f.gapMin < 0 ? 'sleepGapBelowShort' : 'sleepGapOverShort'), { gap: gapHm(f.gapMin) });
}
/** "6h 53m asleep · 1h 07m below your 8h goal", or "No sleep recorded last night". */
export function factsLine(f: SleepFacts): string {
  return f.minutes == null ? t('sleepNoNight') : `${fill(t('sleepAsleep'), { hm: asleepHm(f.minutes) })} · ${gapLong(f)}`;
}

/** "Woke at 6:21 AM, near your usual 6:14 AM". `clock` turns minutes after midnight into the person's clock. `short` leaves the
 * usual time out ("Woke at 6:21 AM, 1h 07m earlier than usual"), for a tile's single line. */
export function wakeLine(w: WakeSummary, clock: (minutes: number) => string, short = false): string {
  if (w.at == null) return t('sleepWakeNone');
  const at = clock(w.at);
  if (w.usual == null || w.off == null) return fill(t('sleepWakeNoUsual'), { at });
  const usual = clock(w.usual);
  if (w.near) return fill(t(short ? 'sleepWakeNearShort' : 'sleepWakeNear'), { at, usual });
  const key = w.off > 0 ? (short ? 'sleepWakeLaterShort' : 'sleepWakeLater') : (short ? 'sleepWakeEarlierShort' : 'sleepWakeEarlier');
  return fill(t(key), { at, usual, off: gapHm(w.off) });
}

/** Minutes after midnight on the person's clock: "6:21 AM" or "06:21". A negative value is the evening before. */
export function clockOf(minutes: number, h24: boolean): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60;
  return h24 ? `${two(h)}:${two(mm)}` : `${h % 12 === 0 ? 12 : h % 12}:${two(mm)} ${h >= 12 ? 'PM' : 'AM'}`;
}
