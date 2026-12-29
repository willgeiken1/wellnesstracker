import { isHealthSource } from '@/data/health-store';
import type { Row } from '@/data/rows';
import type { WorkoutStore } from '@/data/workout/store';
import { dailyWeights } from '@/features/body/model';
import { foodTargets } from '@/features/food/model';
import type { HealthDays } from '@/features/health/days';
import type { OuraRecovery } from '@/features/health/oura';
import type { Recovery } from '@/features/health/recovery';
import type { HealthAccess } from '@/features/health/source';
import { readProfile } from '@/features/onboarding/model';
import { weeklyTarget } from '@/features/splits/store';
import { liftRecords } from '@/features/progress/records';
import { dayScore, sameMix, usualFor, USUAL_MIN_DAYS, type DayPillars } from '@/features/score/day';
import { withDemoSleep } from '@/features/home/demo-sleep';
import { foodDays, scoreDays } from '@/features/score/days';
import { loadSettingsPrefs } from '@/features/settings/prefs';
import { entryVolumeKg } from '@/features/workout/volume';
import { t } from '@/i18n/en';
import { fill, fmt, hm } from './format';
import { lastWeighIn, readBodyFat, readMeasures, readPhotos } from './local';
import { addDays, avg, daysEnding, emptyProgress, finite, HISTORY, LB, parseDay, type Daily, type ProgressData } from './model';
import { sampleProgress } from './sample';
import { minutesOnMorning } from '@/features/score/sleep-facts';

const KJ = 4.184;
export interface SourceInput {
  store: WorkoutStore; now: Date; demo: boolean;
  /** Read for the last 30 days, oldest first, ending today. Null when not connected or not read. */
  health: HealthDays | null; recovery: Recovery | null; ring: OuraRecovery | null;
  /** Whether Apple Health itself is connected (useRecovery's access). `health` merges Oura's days in, so it can't say. */
  appleAccess?: HealthAccess;
  /** The sleep goal in minutes from Settings › Goals; read from the saved choices when left out. */
  sleepGoalMin?: number;
  /** The daily training goal in minutes from Settings › Goals; read from the saved choices when left out. */
  trainGoalMin?: number;
}
/** The daily training goal in minutes the person chose, or none when it isn't a usable number. */
export function trainGoalOf(repo: Parameters<typeof loadSettingsPrefs>[0], given?: number): number | null {
  const v = given ?? loadSettingsPrefs(repo).goals.train;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}
/** The sleep goal in minutes the person chose, or eight hours. */
export function sleepGoalOf(repo: Parameters<typeof loadSettingsPrefs>[0]): number {
  const v = loadSettingsPrefs(repo).goals.sleep;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 480;
}
/** The last `n` values of a 30-day list placed at the end of a 365-day list. */
function tail(list: readonly (number | null)[] | null | undefined): Daily {
  const out: Daily = Array(HISTORY).fill(null);
  if (!list) return out;
  const n = Math.min(list.length, HISTORY);
  for (let i = 0; i < n; i++) { const v = list[list.length - n + i]; out[HISTORY - n + i] = finite(v) ? v : null; }
  return out;
}
/** A usual range from the readings before today: the middle half, when there are at least 7. */
function band(list: Daily): readonly [number, number] | null {
  const prior = list.slice(-29, -1).filter(finite).sort((a, b) => a - b);
  if (prior.length < 7) return null;
  const q = (p: number) => prior[Math.min(prior.length - 1, Math.max(0, Math.round(p * (prior.length - 1))))];
  return [Math.round(q(0.25)), Math.round(q(0.75))];
}
const minutesOf = (s: Row) => {
  const d = Number(s.data.duration_ms);
  if (finite(d) && d > 0) return Math.round(d / 60000);
  const a = Number(s.data.started_at), b = Number(s.data.finished_at);
  return finite(a) && finite(b) && b > a ? Math.round((b - a) / 60000) : 0;
};

/** Progress from what is logged on this phone, plus steps, sleep and heart readings held in memory. Saves nothing. */
export function buildProgress({ store, now, demo, health, recovery, ring, appleAccess, sleepGoalMin, trainGoalMin }: SourceInput): ProgressData {
  const repo = store.repo, unit = readProfile(repo).unit, today = addDays(dayKeyOf(now), 0);
  const days = daysEnding(today, HISTORY), index = new Map(days.map((d, i) => [d, i]));
  const base = demo ? sampleProgress(today, unit, now.getTime()) : emptyProgress(today, unit, now.getTime());
  base.sleepGoalMin = sleepGoalMin != null && Number.isFinite(sleepGoalMin) && sleepGoalMin > 0 ? sleepGoalMin : sleepGoalOf(repo);
  const d: ProgressData = demo ? base : { ...base };

  /* weight */
  const weighRows = repo.list('weigh_ins').filter(r => String(r.data.day) <= today), weighed = dailyWeights(weighRows);
  if (weighed.length) {
    // The label under weight names where these readings came from, so a weight typed in Insight is never put down to Apple Health.
    const shown = weighRows.filter(r => r.deleted_at === null && typeof r.data.weight_kg === 'number' && r.data.weight_kg > 0);
    const app = shown.some(r => r.data.source === 'app'), health = shown.some(r => isHealthSource(r.data.source));
    if (!demo && (app || health)) d.weight.from = app && health ? 'both' : app ? 'app' : 'health';
    if (demo) d.days.weight = d.days.weight.slice();
    for (const w of weighed) { const i = index.get(w.day); if (i != null) d.days.weight[i] = w.kg; }
    const last = weighed[weighed.length - 1];
    if (!demo || last.day >= (d.weight.day ?? '')) d.weight = { ...d.weight, kg: last.kg, day: last.day, at: lastWeighIn(repo, today)?.at ?? null };
    // Where the goal starts: the first weigh-in, as on Goals. The sample's weigh-ins go back to its own start.
    d.weight.startKg = weighed[0].kg; d.weight.startDay = weighed[0].day;
  }
  if (!demo) {
    const goal = repo.list('goals').filter(r => r.data.kind === 'weight' && finite(r.data.target_value)).sort((a, b) => b.updated_at - a.updated_at)[0];
    if (goal) d.weight.goalKg = goal.data.target_unit === 'lb' ? Number(goal.data.target_value) / LB : Number(goal.data.target_value);
  }

  /* measurements, body fat, photos */
  const measures = readMeasures(repo), fat = readBodyFat(repo), photos = readPhotos(repo);
  d.measures = demo ? [...d.measures, ...measures] : measures;
  d.bodyFat = demo ? [...d.bodyFat, ...fat] : fat.slice();
  if (!demo && health?.bodyFat?.length && health.bodyFatAt) {
    const day = dayKeyOf(health.bodyFatAt), pct = health.bodyFat[health.bodyFat.length - 1];
    if (!d.bodyFat.some(b => b.day >= day)) d.bodyFat.push({ day, pct, health: true });
  }
  // A photo keeps no weight of its own: it shows the weigh-in of its day (or the closest one in the week before), so a reading
  // from Apple Health is never copied into what this phone backs up.
  const weightOn = (day: string) => { const i = index.get(day); if (i == null) return null; for (let j = i; j >= Math.max(0, i - 7); j--) { const w = d.days.weight[j]; if (finite(w)) return w; } return null; };
  const withKg = photos.map(p => ({ ...p, kg: p.kg ?? weightOn(p.day) }));
  d.photos = demo ? [...d.photos, ...withKg] : withKg;
  if (demo) {
    // Sample data keeps the design's charts, but each day's score is worked out from the sample logs and the sample
    // nights by the same function as for anyone else, so Home's hero and Progress show one score for a day.
    const sleep = withDemoSleep(null, repo.owner, 7)?.sleepHours ?? null;
    if (sleep) { d.days.sleep = d.days.sleep.slice(); sleep.forEach((h, i) => { d.days.sleep[HISTORY - 7 + i] = h; }); }
    // Food is the sample's own meals, read as the Food tab reads them: before breakfast today has nothing logged, so it
    // reads No data here too. Older days keep the design's history.
    const foods = foodDays(repo, days);
    d.days.kcal = d.days.kcal.map((v, i) => foods[i].logged ? finite(foods[i].kcal) ? foods[i].kcal : null : i === HISTORY - 1 ? null : v);
    d.food = foodToday(repo, today, foods);
    if (d.food.eatenKcal != null) d.dayNotes[6] = `${d.dayNotes[6]} ${fill(t('progressSampleNoteSoFar'), { kcal: fmt(d.food.eatenKcal) })}`;
    // The workout going now is the sample's own: today's minutes are its minutes so far against the goal in Settings, as
    // Home shows them and as the Training pillar counts them, so "24 of 60 min" never sits beside another share.
    const going = store.active(now.getTime()), start = Number(going?.data.started_at);
    d.training = { ...d.training, goalMin: trainGoalOf(repo, trainGoalMin) };
    if (going && finite(start) && d.training.active) {
      const min = Math.max(0, Math.round((now.getTime() - start) / 60000));
      d.days.training = d.days.training.slice(); d.days.training[HISTORY - 1] = min;
      d.training.active = { ...d.training.active, min };
    }
    const all = scoreDays({ store, days, steps: null, sleepHours: d.days.sleep, foods, now, trainGoalMin, sleepGoalMin: base.sleepGoalMin });
    const scores = all.map(dayScore);
    d.days.score = d.days.score.map((v, i) => scores[i] ?? v);
    scoreFrom(d, all);
    return d;
  }

  /* health: steps and sleep from Apple Health and Oura (merged per day), HRV and resting heart rate from one source only */
  d.days.steps = tail(health?.steps);
  d.days.active = tail(health?.activeKcal);
  d.days.sleep = tail(health?.sleepHours);
  // When each of the last 7 nights ended, as minutes after midnight on that morning (from Apple Health's sleep records; Oura sends no times).
  { const on = (list: (number | null)[] | undefined) => { const w = tail(list ?? null); return days.slice(-7).map((day, j) => { const ms = w[HISTORY - 7 + j]; return finite(ms) ? minutesOnMorning(ms, day) : null; }); };
    d.wake = on(health?.sleepWakeAt); d.bed = on(health?.sleepBedAt); }
  const fromOf = (from: ('oura' | 'apple' | null)[] | undefined, v: unknown[] | null | undefined) => {
    if (!from || !v || from.length !== v.length) return undefined;
    const n = Math.min(from.length, HISTORY), out: ('Oura' | 'Apple Health' | null)[] = Array(HISTORY).fill(null);
    for (let i = 0; i < n; i++) { const f = from[from.length - n + i]; out[HISTORY - n + i] = f === 'oura' ? 'Oura' : f === 'apple' ? 'Apple Health' : null; }
    return out;
  };
  { const s = fromOf(health?.sleepFrom, health?.sleepHours); if (s) d.sleepFrom = s; }
  { const s = fromOf(health?.stepsFrom, health?.steps); if (s) d.stepsFrom = s; }
  const ouraHeart = !!ring && [...ring.hrv, ...ring.restingHeartRate].some(finite);
  d.days.hrv = tail(ouraHeart ? ring!.hrv : recovery?.hrv);
  d.days.rhr = tail(ouraHeart ? ring!.restingHeartRate : recovery?.restingHeartRate);
  d.hrvBand = band(d.days.hrv); d.rhrBand = band(d.days.rhr);
  if (ring) { d.readiness = ring.readiness.slice(-7); d.ouraCheckedAt = ring.checkedAt ?? null; }
  const night = ring?.night ?? recovery?.night ?? null;
  if (night) {
    // Plain asleep from a device that records no stages stays apart: it is time asleep, not core sleep.
    d.night = { min: night.deep + night.core + night.rem + night.asleep + night.awake, deep: night.deep, core: night.core, rem: night.rem, awake: night.awake,
      unstaged: night.asleep, bed: null, wake: null, source: ring?.night ? 'Oura' : 'Apple Health', segments: null };
  }
  const appleHeart = !ouraHeart && !!recovery && [...(recovery.hrv ?? []), ...(recovery.restingHeartRate ?? [])].some(finite);
  // Apple Health counts as connected once asked, as on the Connections screen; without that answer, by its own readings.
  // Oura counts once its recovery or any day of its own has come in: the two are read apart, and either can land first.
  const from = (k: 'oura' | 'apple') => !!(health?.stepsFrom?.includes(k) || health?.sleepFrom?.includes(k));
  const marked = [...(health?.stepsFrom ?? []), ...(health?.sleepFrom ?? [])].some(x => x != null);
  const appleOn = appleAccess !== undefined ? appleAccess === 'asked' : !!recovery || (!!health && (!marked || from('apple')));
  d.sources = { oura: !!ring || from('oura'), apple: appleOn, ouraSynced: null, heart: ouraHeart ? 'Oura' : appleHeart ? 'Apple Health' : null };

  /* food */
  const byDay = new Set(repo.list('food_entries').map(r => String(r.data.day)));
  const foods = foodDays(repo, days);
  d.days.kcal = foods.map(f => f.logged && finite(f.kcal) ? f.kcal : null);
  d.food = foodToday(repo, today, foods);

  /* training */
  const sessions = store.trainingHistory(), active = store.active(now.getTime());
  const minutes = new Map<string, number>(), names = new Map<string, string[]>(), count = new Map<string, number>();
  for (const s of sessions) { const k = String(s.data.day); minutes.set(k, (minutes.get(k) ?? 0) + minutesOf(s)); names.set(k, [...(names.get(k) ?? []), String(s.data.name ?? '')]); count.set(k, (count.get(k) ?? 0) + 1); }
  // Cardio logged on its own sheet counts toward training minutes, as on Training.
  const cardio = repo.list('cardio_sessions').filter(c => typeof c.data.day === 'string' && String(c.data.day) <= today);
  for (const c of cardio) {
    const k = String(c.data.day), min = Math.round(Number(c.data.duration_ms ?? 0) / 60000);
    if (finite(min) && min > 0) { minutes.set(k, (minutes.get(k) ?? 0) + min); count.set(k, (count.get(k) ?? 0) + 1); }
  }
  const activeMin = active && finite(Number(active.data.started_at)) ? Math.max(0, Math.round((now.getTime() - Number(active.data.started_at)) / 60000)) : null;
  const firstDay = [...sessions, ...cardio].map(s => String(s.data.day)).sort()[0] ?? (active ? today : null);
  d.days.training = days.map(day => firstDay && day >= firstDay ? (minutes.get(day) ?? 0) + (day === today && activeMin != null ? activeMin : 0) : null);
  const weekStart = addDays(today, -6), prevStart = addDays(today, -13);
  const volume = (from: string, to: string) => {
    let kg = 0;
    for (const s of sessions) {
      const day = String(s.data.day);
      if (day < from || day > to) continue;
      // Working sets only, as the workout summary counts them: warm-ups and skipped exercises add nothing.
      for (const e of store.entries(s.id)) kg += entryVolumeKg(store, e);
    }
    return kg;
  };
  const perWeek = weeklyTarget(repo);
  const parsed = parseDay(today), monday = addDays(today, -((parsed.getDay() + 6) % 7));
  const records = (() => { try { return liftRecords(store); } catch { return []; } })();
  d.training = {
    goalMin: trainGoalOf(repo, trainGoalMin), weekVolumeKg: volume(weekStart, today), lastWeekVolumeKg: volume(prevStart, addDays(weekStart, -1)),
    sessions: sessions.filter(s => String(s.data.day) >= weekStart).length, perDay: days.map(day => count.get(day) ?? 0),
    active: active && activeMin != null ? { name: String(active.data.name ?? t('progressWorkout')), min: activeMin } : null,
    plan: { name: null, perWeek, done: sessions.filter(s => String(s.data.day) >= monday).length }, next: null,
    records: records.map(r => ({ name: r.exercise, kg: r.unit === 'lb' ? r.weight / LB : r.weight, reps: 0, day: r.day, unit: r.unit })),
    streak: streak(today, new Set([...byDay, ...minutes.keys()])),
  };

  /* the day score, each day: the same function Home's hero reads */
  const logsTraining = !!firstDay;
  const sleep = d.days.sleep;
  const all = scoreDays({ store, days, steps: d.days.steps, sleepHours: sleep, foods, now, trainGoalMin, sleepGoalMin: base.sleepGoalMin });
  d.days.score = all.map(dayScore);
  scoreFrom(d, all);
  d.dayNotes = daysEnding(today, 7).map((day, i) => {
    const parts: string[] = [], n = names.get(day), m = minutes.get(day), h = sleep[HISTORY - 7 + i];
    if (n?.length) parts.push(fill(t('progressNoteWorkout'), { name: n.filter(Boolean).join(', ') || t('progressWorkout'), min: m ?? 0 }));
    else if (day === today && d.training.active) parts.push(fill(t('progressNoteGoing'), { name: d.training.active.name, min: d.training.active.min }));
    else if (logsTraining) parts.push(t('progressNoteRest'));
    if (finite(h)) parts.push(fill(t('progressNoteSleep'), { hm: hm(h) }));
    return parts.join(' ');
  });
  return d;
}
const round = (n: number | null) => n == null ? null : Math.round(n);
/** Today's food against today's targets, from the days' food (today last). Nothing logged reads as unknown, never 0. */
function foodToday(repo: SourceInput['store']['repo'], today: string, foods: ReturnType<typeof foodDays>): ProgressData['food'] {
  const todayFood = foods[foods.length - 1];
  let targetsToday: ReturnType<typeof foodTargets>['targets'] = null;
  try { targetsToday = foodTargets(repo, today).targets; } catch { targetsToday = null; }
  return { goalKcal: targetsToday ? Math.round(targetsToday.energy_kj / KJ) : null, eatenKcal: todayFood.logged && finite(todayFood.kcal) ? Math.round(todayFood.kcal) : null,
    proteinG: todayFood.protein == null ? null : Math.round(todayFood.protein), proteinGoal: targetsToday ? Math.round(targetsToday.protein_g) : null,
    goalByDay: foods.map(f => finite(f.goalKcal) ? f.goalKcal : null) };
}
/** Today's pillars, the week's, each pillar's usual and what today's score is compared with, from each day's pillars. */
function scoreFrom(d: ProgressData, all: readonly DayPillars[]) {
  d.pillars = all[HISTORY - 1];
  d.weekPillars = all.slice(-7);
  const prior = all.slice(-29, -1);
  d.baseline = { training: round(avg(prior.map(p => p.training))), food: round(avg(prior.map(p => p.food))), sleep: round(avg(prior.map(p => p.sleep))) };
  compareToday(d, all);
}
/**
 * What today's score is compared with: yesterday, and the usual from the 28 days before, each only when it counted the same
 * pillars as today. A day without a sleep reading averages two pillars instead of three, so comparing it with a day that had
 * all three would show a missing reading as a better or worse day.
 */
function compareToday(d: ProgressData, all: readonly DayPillars[]) {
  const today = all[HISTORY - 1], yest = all[HISTORY - 2], prior = all.slice(-29, -1);
  const y = d.days.score[HISTORY - 2], yScored = finite(y), todayScored = !!today && dayScore(today) != null;
  d.yesterdayScore = yScored && sameMix(yest, today) ? y : null;
  d.usualScore = today ? usualFor(today, prior) : null;
  const scored = prior.filter(p => dayScore(p) != null).length;
  // Only said when today has a score: before anything is logged there is nothing to compare yet.
  d.scoreOther = { yesterday: todayScored && yScored && d.yesterdayScore == null, usual: todayScored && d.usualScore == null && scored >= USUAL_MIN_DAYS };
  d.weekUsual = Array.from({ length: 7 }, (_, j) => { const i = HISTORY - 7 + j; return all[i] ? usualFor(all[i], all.slice(Math.max(0, i - 28), i)) : null; });
}
function dayKeyOf(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
/** Days in a row with anything logged, ending today (or yesterday, while today is still empty). */
function streak(today: string, logged: Set<string>) {
  let day = logged.has(today) ? today : addDays(today, -1), n = 0;
  while (logged.has(day) && n < 3650) { n++; day = addDays(day, -1); }
  return n;
}
