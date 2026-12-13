import { minutesOnMorning } from '@/features/score/sleep-facts';
import type { HomeInput, NewTilesIn } from './data';

/**
 * What the newer Home tiles read (Pinned numbers, Streaks, Week vs last, VO2 max, Workout calendar, Weigh in, Goal date,
 * Heart rate today, Bedtime and Quick actions), built from the same input as every other tile. Pure, so each piece can
 * be checked without a phone. A reading that is not there is null and the tile says so; it is never drawn as 0.
 * Weights in lb, energy in kcal, water in litres, clock times in minutes after midnight; the tiles convert for display.
 */

/** One mark in a streak's row: kept (1), missed (0), or today still to go ('now'). */
export type StreakMark = 0 | 1 | 'now';
export interface Streak { n: number; marks: StreakMark[] }
export interface StreaksData {
  /** Weeks in a row on plan, with the last 8 weeks (this week last). */
  training: Streak & { per: number };
  /** Days in a row with food logged, with the last 21 days. */
  logging: Streak;
  /** Days in a row with every routine item done, with the last 21 days; null with no routine items. */
  routines: Streak | null;
}
export type CompareMetric = 'steps' | 'cal' | 'sleep' | 'train';
export interface CompareData {
  /** This week's days so far and the same weekdays last week, Monday first; null where nothing was recorded. */
  a: (number | null)[]; b: (number | null)[];
  /** How many days of this week count (today's partial day is left out, except for last night's sleep). */
  n: number;
  /** This week and last week: the average a day (a night for sleep) or, for training, the total. Null with no reading. */
  ta: number | null; tb: number | null;
  /** The change against last week, or null when there is nothing to set this week against. */
  pct: number | null;
  /** On a Monday the week has no full day yet, so the last full week is set against the one before it. */
  lastOnly: boolean;
  days: string[]; span: string;
}
export interface Vo2Data { now: number; first: number; lo: number; hi: number; vals: number[]; months: string[]; last: string; since: string }
export interface MonthCell { d: number; kind: 'done' | 'rest' | 'future' | 'now'; today: boolean }
export interface MonthData { y: number; mo: number; name: string; short: string; lead: number; cells: MonthCell[]; count: number; live: boolean; rows: number; thisWeek: number; last: boolean; liveName: string | null }
export interface WeighPoint { i: number; v: number }
export interface WeighData { lb: number; today: boolean; last: string; s: WeighPoint[]; ch: number | null; goal: number | null }
export type EtaData =
  | { kind: 'nogoal' }
  | { kind: 'none'; goal: number }
  | { kind: 'done'; goal: number; lb: number }
  | { kind: 'away'; goal: number; lb: number; ch: number; s: WeighPoint[] }
  | { kind: 'on'; goal: number; lb: number; days: number; date: Date; s: WeighPoint[]; frac: number; weekly: number; from: string };
export interface HeartData { lo: number; hi: number; avg: number; loAt: number | null; hiAt: number | null; hours: ([number, number] | null)[] | null; nowH: number; rest: number | null; restSrc: string }
export interface BedNight { day: string; miss: boolean; fell: number; wake: number }
export interface BedData { nights: BedNight[]; n: number; fell: number; wake: number; spread: number; src: string; lastMiss: boolean }
export type PinId = 'steps' | 'left' | 'protein' | 'sleep' | 'water' | 'hrv' | 'weight' | 'ready';
export interface PinData {
  steps: { v: number; goal: number; src: string } | null;
  left: { eaten: number; goal: number } | null;
  protein: { g: number; goal: number } | null;
  sleep: { min: number; goalMin: number; src: string } | null;
  water: { l: number; goal: number; unit: 'oz' | 'ml' };
  hrv: { ms: number; band: [number, number]; src: string } | null;
  weight: { lb: number; when: string } | null;
  ready: { v: number; stale: boolean } | null;
  ring: boolean;
}
export interface ActionsData {
  water: { l: number; goal: number; unit: 'oz' | 'ml' };
  meal: string | null;
  weighedToday: boolean;
  workout: { active: string | null; next: string | null };
  routine: string | null;
}
export interface NewTilesData {
  pin: PinData; streaks: StreaksData; compare: Record<CompareMetric, CompareData>; vo2: Vo2Data | null;
  month: { this: MonthData; last: MonthData }; weigh: WeighData | null; eta: EtaData; heart: HeartData | null; bed: BedData | null;
  actions: ActionsData;
}

const KG_PER_LB = 0.45359237;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const pad2 = (n: number) => (n < 10 ? '0' : '') + n;
const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dateOf = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const round1 = (n: number) => Math.round(n * 10) / 10;
const lb = (kg: number) => kg / KG_PER_LB;
const sum = (a: readonly number[]) => a.reduce((t, v) => t + v, 0);
const avg = (a: readonly number[]) => (a.length ? sum(a) / a.length : 0);
/** Days since Monday: 0 on a Monday, 6 on a Sunday. The app's weeks start on Monday. */
export const weekdayIndex = (d: Date) => (d.getDay() + 6) % 7;
const last = <T>(list: readonly T[] | null | undefined): T | undefined => (list ? list[list.length - 1] : undefined);

/* ---------- streaks ---------- */

/** Weeks in a row with the plan's workouts done. This week counts once it is on plan; until then it is still to go. */
export function trainingStreak(weekHits: readonly number[], per: number): StreaksData['training'] {
  // The streak counts over the whole history given; only the marks are the last eight weeks.
  const w = weekHits.slice(-8), hit = (n: number | undefined) => finite(n) && n >= per;
  let n = 0;
  for (let i = weekHits.length - 2; i >= 0 && hit(weekHits[i]); i--) n++;
  if (hit(last(weekHits))) n++;
  const marks: StreakMark[] = w.map((x, j) => (j === w.length - 1 ? (hit(x) ? 1 : 'now') : hit(x) ? 1 : 0));
  return { n, marks, per };
}
/** Days in a row with food logged, counting back from today, or from yesterday while today is still open. */
export function loggingStreak(foodDays: readonly string[], today: Date): Streak {
  const set = new Set(foodDays), key = (k: number) => dayKey(addDays(today, -k));
  let k = set.has(key(0)) ? 0 : 1, n = 0;
  while (set.has(key(k))) { n++; k++; }
  const marks: StreakMark[] = Array.from({ length: 21 }, (_, i) => {
    const has = set.has(key(20 - i));
    return i === 20 ? (has ? 1 : 'now') : has ? 1 : 0;
  });
  return { n, marks };
}
/** Days in a row with every routine item done (routines/model.ts stats), with the last 21 days. */
export function routinesStreak(r: NewTilesIn['routines']): Streak | null {
  if (!r) return null;
  const full = r.days.map((x, k) => k >= r.from && (!x.s || x.d >= x.s));
  const marks: StreakMark[] = full.slice(-21).map((x, j, a) => (j === a.length - 1 ? (x ? 1 : 'now') : x ? 1 : 0));
  return { n: r.streak, marks };
}

/* ---------- week vs last ---------- */

/**
 * This week so far against the same days last week, from 30 days of a reading (today last). Full days only, so today's
 * partial day is left out; sleep counts this morning's night. On a Monday the last full week is set against the one before.
 * Training is a total; the rest are an average a day.
 */
export function compareOf(v: readonly (number | null)[], today: Date, metric: CompareMetric): CompareData {
  const at = (i: number) => { const x = v[v.length - 30 + i]; return finite(x) ? x : null; };
  const w = weekdayIndex(today), sleep = metric === 'sleep', tot = metric === 'train';
  let n = sleep ? w + 1 : w, end = sleep ? 29 : 28, lastOnly = false;
  if (n === 0) { n = 7; end = 28; lastOnly = true; }
  const a: (number | null)[] = [], b: (number | null)[] = [];
  for (let i = 0; i < 7; i++) { const ia = end - n + 1 + i; a.push(i < n ? at(ia) : null); b.push(at(ia - 7)); }
  const A = a.filter(finite), B = b.slice(0, n).filter(finite);
  const ta = A.length ? (tot ? sum(A) : avg(A)) : null, tb = B.length ? (tot ? sum(B) : avg(B)) : null;
  const span = n === 7 ? 'All week' : n === 1 ? WEEK[0] : `${WEEK[0]} to ${WEEK[n - 1]}`;
  return { a, b, n, ta, tb, pct: ta != null && tb ? (ta - tb) / tb : null, lastOnly, days: WEEK.slice(), span };
}

/* ---------- VO2 max ---------- */

const shortDay = (d: Date) => `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`;
/** VO2 max over the last six months: one reading a week (the newest), oldest first. Null with no readings. */
export function vo2Of(list: readonly { at: Date; value: number }[] | null | undefined): Vo2Data | null {
  const ok = (list ?? []).filter(r => finite(r.value) && r.value > 0).slice().sort((x, y) => x.at.getTime() - y.at.getTime());
  if (!ok.length) return null;
  // Apple Watch can record several a week; one a week keeps the line readable.
  const byWeek = new Map<string, { at: Date; value: number }>();
  for (const r of ok) byWeek.set(dayKey(addDays(r.at, -weekdayIndex(r.at))), r);
  const kept = [...byWeek.values()].slice(-26), vals = kept.map(r => round1(r.value));
  const firstAt = kept[0].at, lastAt = kept[kept.length - 1].at;
  return {
    now: vals[vals.length - 1], first: vals[0], lo: Math.min(...vals), hi: Math.max(...vals), vals,
    months: kept.map(r => MON[r.at.getMonth()]), last: shortDay(lastAt), since: MONTH[firstAt.getMonth()],
  };
}

/* ---------- workout calendar ---------- */

/** A month of workouts: a day with training minutes is done, today with a workout going is in progress. Weeks start Monday. */
export function monthOf(byDay: Readonly<Record<string, number>>, today: Date, which: 'this' | 'last', live: string | null): MonthData {
  const first = new Date(today.getFullYear(), today.getMonth() - (which === 'last' ? 1 : 0), 1), y = first.getFullYear(), mo = first.getMonth();
  const days = new Date(y, mo + 1, 0).getDate(), lead = weekdayIndex(first), tKey = dayKey(today);
  const cells: MonthCell[] = [];
  let count = 0, isLive = false;
  for (let d = 1; d <= days; d++) {
    const k = dayKey(new Date(y, mo, d)), isToday = k === tKey, future = k > tKey, m = byDay[k] ?? 0;
    const kind: MonthCell['kind'] = future ? 'future' : isToday && live ? 'now' : m > 0 ? 'done' : 'rest';
    if (kind === 'done') count++;
    if (kind === 'now') isLive = true;
    cells.push({ d, kind, today: isToday });
  }
  let thisWeek = 0;
  // The whole Monday-to-Sunday week, even the days of it in last month; today counts once its workout is done.
  if (which === 'this') for (let k = 0; k <= weekdayIndex(today); k++) { if (k === 0 && live) continue; if ((byDay[dayKey(addDays(today, -k))] ?? 0) > 0) thisWeek++; }
  return { y, mo, name: MONTH[mo], short: MON[mo], lead, cells, count, live: isLive, rows: Math.ceil((lead + days) / 7), thisWeek, last: which === 'last', liveName: isLive ? live : null };
}

/* ---------- weigh in and goal date ---------- */

/** "Today, 6:52 AM", "Yesterday" or "Sat, Nov 21": when a weigh-in was. */
export function weighWhen(day: string, at: Date | null, today: Date): string {
  if (day === dayKey(today)) return at ? `Today, ${clock12(at)}` : 'Today';
  if (day === dayKey(addDays(today, -1))) return 'Yesterday';
  return shortDay(dateOf(day));
}
const clock12 = (d: Date) => `${d.getHours() % 12 || 12}:${pad2(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;

/** The newest weigh-in and the last 30 days of them (by day in the window), in lb. Null with no weigh-ins at all. */
export function weighOf(weighIns: HomeInput['weighIns'], days: readonly string[], goalKg: number | null, today: Date): WeighData | null {
  const newest = last(weighIns);
  if (!newest) return null;
  const s: WeighPoint[] = [];
  days.forEach((day, i) => { const w = weighIns.find(x => x.day === day); if (w && finite(w.kg)) s.push({ i: i - (days.length - 30), v: round1(lb(w.kg)) }); });
  const pts = s.filter(p => p.i >= 0);
  return {
    lb: round1(lb(newest.kg)), today: newest.day === dayKey(today), last: weighWhen(newest.day, newest.at, today), s: pts,
    ch: pts.length >= 2 ? round1(pts[pts.length - 1].v - pts[0].v) : null, goal: goalKg ? round1(lb(goalKg)) : null,
  };
}

/**
 * When the goal weight is reached at the 30-day pace, the same pace the Progress tab uses (progress/model.ts goalEta): the
 * change across the weigh-ins of the last 30 days, per day of that span. A trend running away from the goal has no date.
 * Works both ways: down to a lower goal, or up to a higher one.
 */
export function etaOf(weigh: WeighData | null, goalKg: number | null, startKg: number | null, today: Date): EtaData {
  if (!goalKg) return { kind: 'nogoal' };
  const goal = round1(lb(goalKg));
  if (!weigh) return { kind: 'none', goal };
  const s = weigh.s, cur = weigh.lb, start = startKg ? round1(lb(startKg)) : cur;
  const down = goal < start || (goal === start && goal < cur);
  if (down ? cur <= goal : cur >= goal) return { kind: 'done', goal, lb: cur };
  if (s.length < 2) return { kind: 'none', goal };
  const a = s[0], b = s[s.length - 1], perDay = (b.v - a.v) / (b.i - a.i + 1), toward = down ? -perDay : perDay;
  if (!(toward > 0)) return { kind: 'away', goal, lb: cur, ch: round1(b.v - a.v), s };
  const days = Math.max(1, Math.round(Math.abs(cur - goal) / toward));
  const frac = start === goal ? 1 : Math.max(0, Math.min(1, (start - cur) / (start - goal)));
  return { kind: 'on', goal, lb: cur, days, date: addDays(today, days), s, frac, weekly: toward * 7, from: `${MON[addDays(today, -29).getMonth()]} ${addDays(today, -29).getDate()}` };
}

/* ---------- heart rate today ---------- */

/** Today's heart rate from Apple Health: range and average, with the hours the low and the high came in. */
export function heartOf(detail: HomeInput['detail'], rest: number | null, restSrc: string, now: Date): HeartData | null {
  const d = detail?.heartDay;
  if (!d || !finite(d.min) || !finite(d.max) || !finite(d.average) || d.max <= 0) return null;
  const hours = detail?.heartHours ?? null, lo = Math.round(d.min), hi = Math.round(d.max);
  const at = (pick: (h: [number, number]) => number, v: number) => { if (!hours) return null; const i = hours.findIndex(h => !!h && Math.round(pick(h)) === v); return i < 0 ? null : i; };
  return { lo, hi, avg: Math.round(d.average), loAt: at(h => h[0], lo), hiAt: at(h => h[1], hi), hours, nowH: now.getHours() + now.getMinutes() / 60, rest, restSrc };
}

/* ---------- bedtime ---------- */

/**
 * When you fell asleep and woke, the last 7 nights. Both ends of a night come from the same Apple Health records: the wake
 * time is the end of the last stretch asleep, falling asleep the start of the first; failing that, Apple Health's bedtime,
 * or the wake time less Apple Health's own time asleep. Oura sends no times, so a night whose hours are Oura's is never
 * set against Apple Health's wake time: with no Apple Health start for it, that night shows no data. Minutes after
 * midnight on the morning (a bedtime before midnight is negative). Null when no night has both.
 */
export function bedOf(input: Pick<HomeInput, 'days' | 'wakeAt' | 'bedAt' | 'sleepFrom' | 'health' | 'detail' | 'sources'>): BedData | null {
  const days = input.days.slice(-7), n = input.days.length;
  const tail = <T>(list: readonly T[] | null | undefined) => (list ?? []).slice(-n);
  const wakes = tail(input.wakeAt), starts = tail(input.bedAt), from = tail(input.sleepFrom), sleepH = tail(input.health?.sleepHours), beds = tail(input.detail?.bedtimes);
  const pick = <T>(list: readonly T[], i: number): T | undefined => list[list.length - 7 + i];
  const nights: BedNight[] = days.map((day, i) => {
    const label = DOW[dateOf(day).getDay()], ms = pick(wakes, i), start = pick(starts, i), h = pick(sleepH, i), bed = pick(beds, i);
    const miss = { day: label, miss: true, fell: 0, wake: 0 };
    if (!finite(ms)) return miss;
    const wake = minutesOnMorning(ms, day), oura = pick(from, i) === 'oura';
    const fell = finite(start) && start < ms ? minutesOnMorning(start, day)
      : finite(bed) ? Math.round((bed >= 12 ? bed - 24 : bed) * 60)
      : !oura && finite(h) && h > 0 ? Math.round(wake - h * 60) : null;
    if (fell == null || fell >= wake) return miss;
    return { day: label, miss: false, fell, wake };
  });
  const ok = nights.filter(x => !x.miss);
  if (!ok.length) return null;
  const fell = avg(ok.map(x => x.fell)), wake = avg(ok.map(x => x.wake));
  // Every time shown is Apple Health's, even when last night's hours asleep came from Oura.
  const src = input.sources.sleep === 'Oura' ? 'Apple Health' : input.sources.sleep;
  return { nights, n: ok.length, fell, wake, spread: Math.round(avg(ok.map(x => Math.abs(x.fell - fell)))), src, lastMiss: !!last(nights)?.miss };
}

/* ---------- all of it ---------- */

export function buildNewTiles(input: HomeInput): NewTilesData {
  const { now, days } = input, nt = input.newTiles ?? null, today = input.food[input.food.length - 1];
  const series = (list: readonly (number | null)[] | null | undefined) => Array.from({ length: 30 }, (_, i) => { const x = list?.[(list?.length ?? 0) - 30 + i]; return finite(x) ? x : null; });
  const foodSet = new Set(nt?.foodDays ?? []);
  const cal = series(input.food.map((f, i) => (f.logged ?? foodSet.has(days[i])) && finite(f.kcal) ? f.kcal : null));
  const sleepMin = series((input.health?.sleepHours ?? []).map(h => (finite(h) && h > 0 ? h * 60 : null)));
  const train = series(days.map(d => nt?.trainingByDay[d] ?? 0));
  const goalKg = input.weightGoalKg, weigh = weighOf(input.weighIns, days, goalKg, now);
  const hrv = last(input.recovery?.hrv ?? []), rhr = last(input.recovery?.rhr ?? []), steps = last(input.health?.steps ?? []), sleepH = last(input.health?.sleepHours ?? []);
  const unknownKcal = !!today && today.meals.some(m => m.count > 0) && !finite(today.kcal);
  const hrvList = (input.recovery?.hrv ?? []).filter(finite).sort((a, b) => a - b);
  const q = (p: number) => Math.round(hrvList[Math.min(hrvList.length - 1, Math.max(0, Math.round(p * (hrvList.length - 1))))] ?? 0);
  const rd = input.readiness?.values ?? null, rToday = last(rd ?? []), rYest = rd && rd.length > 1 ? rd[rd.length - 2] : null;
  const water = { l: last(input.water.litres) ?? 0, goal: input.water.goal, unit: input.water.unit };
  return {
    pin: {
      steps: finite(steps) ? { v: Math.round(steps), goal: input.goals.steps, src: input.sources.steps ?? input.sources.activity } : null,
      left: today && finite(today.goalKcal) && today.goalKcal > 0 && !unknownKcal ? { eaten: finite(today.kcal) ? today.kcal : 0, goal: today.goalKcal } : null,
      protein: today && finite(today.goalProtein) && today.goalProtein > 0 && !(today.meals.some(m => m.count > 0) && !finite(today.protein)) ? { g: Math.round(today.protein ?? 0), goal: Math.round(today.goalProtein) } : null,
      sleep: finite(sleepH) && sleepH > 0 ? { min: Math.round(sleepH * 60), goalMin: Math.round(input.goals.sleepHours * 60), src: input.sources.sleep } : null,
      water,
      hrv: finite(hrv) ? { ms: Math.round(hrv), band: [q(0.25), q(0.75)], src: input.recovery?.source ?? '' } : null,
      weight: weigh ? { lb: weigh.lb, when: weigh.last } : null,
      ready: finite(rToday) && rToday > 0 ? { v: Math.round(rToday), stale: false } : finite(rYest) && rYest > 0 ? { v: Math.round(rYest), stale: true } : null,
      ring: !!input.readiness,
    },
    streaks: {
      training: trainingStreak(nt?.weekHits ?? [], nt?.perWeek ?? 3),
      logging: loggingStreak(nt?.foodDays ?? [], now),
      routines: routinesStreak(nt?.routines ?? null),
    },
    compare: { steps: compareOf(series(input.health?.steps), now, 'steps'), cal: compareOf(cal, now, 'cal'), sleep: compareOf(sleepMin, now, 'sleep'), train: compareOf(train, now, 'train') },
    vo2: vo2Of(input.detail?.vo2),
    month: { this: monthOf(nt?.trainingByDay ?? {}, now, 'this', input.active?.name ?? null), last: monthOf(nt?.trainingByDay ?? {}, now, 'last', null) },
    weigh,
    eta: etaOf(weigh, goalKg, nt?.weightStartKg ?? null, now),
    heart: heartOf(input.detail, finite(rhr) ? Math.round(rhr) : null, input.recovery?.source ?? '', now),
    bed: bedOf(input),
    actions: {
      water, meal: input.nextMeal?.name ?? null, weighedToday: !!weigh?.today,
      workout: { active: input.active?.name || null, next: nt?.nextWorkout ?? null },
      routine: nt?.routines?.next ?? null,
    },
  };
}
