import { localDay } from '@/core/workout/rules';
import { exerciseFor } from '@/core/workout/library';
import type { WorkoutStore } from '@/data/workout/store';
import { dailyWeights } from '@/features/body/model';
import { attributedDay, foodTargets, meals as mealList, recentFoods, totals } from '@/features/food/model';
import { drinksOn, litresOn, readWater } from '@/features/food/water';
import type { HealthDays } from '@/features/health/days';
import { dayScore } from '@/features/score/day';
import { lastOf, scoreDays } from '@/features/score/days';
import { nextPlanDay, TrainingData } from '@/features/workout/training-data';
import { demoState, nextItem, nowOf, stats, type RoutinesState } from '@/features/routines/model';
import { readStoredRoutines } from '@/features/routines/store';
import { entryVolumeKg } from '@/features/workout/volume';
import { pluralize } from '@/i18n/en';
import { DAYS, type ActiveWorkoutIn, type FoodDayIn, type HomeInput, type NewTilesIn, type ScoreDayIn, type WaterIn } from './data';

const KJ = 4.184;
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
/** The `count` local days ending on `now`'s day, oldest first. */
export function windowDays(now: Date, count = DAYS): string[] {
  return Array.from({ length: count }, (_, i) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - i))));
}
/** Muscle groups as the Volume tile names them. */
const GROUP: Record<string, string> = {
  chest: 'Chest', lats: 'Back', upperBack: 'Back', lowerBack: 'Back', traps: 'Back',
  quads: 'Legs', hamstrings: 'Legs', glutes: 'Legs', calves: 'Legs', adductors: 'Legs', abductors: 'Legs',
  frontDelts: 'Shoulders', sideDelts: 'Shoulders', rearDelts: 'Shoulders', biceps: 'Arms', triceps: 'Arms', forearms: 'Arms',
  abs: 'Core', obliques: 'Core',
};

/** Food for each day of the window. The last day is the Food tab's own day, which runs until 4 a.m. */
function readFood(store: WorkoutStore, days: string[], now: Date): { food: FoodDayIn[]; nextMeal: HomeInput['nextMeal'] } {
  const repo = store.repo, entries = repo.list('food_entries'), mealsInOrder = mealList(repo);
  const foodToday = attributedDay(now);
  const calendarToday = days[days.length - 1];
  const food = days.map((day, i) => {
    const last = i === days.length - 1, d = last ? foodToday : day;
    // Before 4 a.m. the Food tab still files food under yesterday. Home shows it under today, as the Food tab does, so
    // yesterday's column leaves it out; food filed under the calendar day itself in those hours still counts for today.
    const sources = last ? [...new Set([foodToday, calendarToday])] : day === foodToday && foodToday !== calendarToday ? [] : [day];
    const rows = entries.filter(r => sources.includes(String(r.data.day))), sum = totals(rows);
    let targets: ReturnType<typeof foodTargets>['targets'] = null;
    try { targets = foodTargets(repo, d).targets; } catch { /* a day without targets still shows what was logged */ }
    const meals = i === days.length - 1 ? mealsInOrder.map(m => {
      const mine = rows.filter(r => String(r.data.meal_id) === m.id), s = totals(mine);
      const at = mine.length ? Math.min(...mine.map(r => r.updated_at)) : null;
      return { id: m.id, name: m.name, kcal: s.energy_kj === null ? null : s.energy_kj / KJ, protein: s.protein_g, count: mine.length, loggedAt: at === null ? null : new Date(at) };
    }) : [];
    return {
      kcal: sum.energy_kj === null ? null : sum.energy_kj / KJ, protein: sum.protein_g, carbs: sum.carbs_g, fat: sum.fat_g,
      goalKcal: targets ? targets.energy_kj / KJ : null, goalProtein: targets ? targets.protein_g : null, meals, logged: rows.some(r => r.deleted_at === null),
    };
  });
  const today = food[food.length - 1].meals;
  const open = today.find(m => m.count === 0) ?? today[today.length - 1];
  return { food, nextMeal: open ? { id: open.id, name: open.name } : null };
}

function readTraining(store: WorkoutStore, days: string[]) {
  const index = new Map(days.map((d, i) => [d, i]));
  const volumeKg = days.map(() => 0), byGroup: Record<string, number> = {};
  let workouts = 0, lastWeek = 0;
  for (const session of store.trainingHistory()) {
    const i = index.get(String(session.data.day));
    if (i === undefined) continue;
    let total = 0;
    for (const entry of store.entries(session.id)) {
      const kg = entryVolumeKg(store, entry);
      total += kg;
      if (i >= days.length - 7) { const g = GROUP[exerciseFor(String(entry.data.exercise)).main ?? ''] ?? 'Other'; byGroup[g] = (byGroup[g] ?? 0) + kg; }
    }
    volumeKg[i] += total;
    if (i >= days.length - 7) workouts++;
    else if (i >= days.length - 14) lastWeek += total;
  }
  return { volumeKg, byGroup, workouts, lastWeek };
}

function readActive(store: WorkoutStore): ActiveWorkoutIn | null {
  const session = store.active();
  if (!session) return null;
  const order = store.loggerOrder(session.id);
  const done = order.filter(slot => !!store.drafts(slot.entryId)[slot.index]?.setId).length;
  const started = num(session.data.started_at);
  return { name: String(session.data.name ?? ''), startedAt: started === null ? null : new Date(started), setsDone: done, setsTotal: order.length };
}

function readUpNext(store: WorkoutStore, now: Date): string | null {
  try {
    const id = nextPlanDay(store.repo, now)?.routineId;
    const routine = id === undefined ? undefined : store.templates().find(r => r.id === id);
    if (!routine) return null;
    const n = store.templateExercises(routine.id).length;
    return `${String(routine.data.name ?? '')} · ${pluralize(n, 'exercise')}`;
  } catch { return null; }
}

/** The day score for each day of the window, from the same day-score model as Home's hero and Progress, so every
 * surface shows the same number for a day. The tile's third pillar is the day score's Sleep. Held in memory only. */
function readScores(store: WorkoutStore, days: string[], health: HealthDays | null, now: Date): ScoreDayIn[] {
  try {
    return scoreDays({ store, days, steps: lastOf(health?.steps, days.length), sleepHours: lastOf(health?.sleepHours, days.length), now })
      .map(p => ({ value: dayScore(p), training: p.training, food: p.food, recovery: p.sleep }));
  } catch { return days.map(() => ({ value: null, training: null, food: null, recovery: null })); }
}

/**
 * Water from the app's own water model, the one the Food tab's tile and the water sheet read. The last day is the Food
 * tab's own day, which runs until 4 a.m., so a drink logged there shows here too.
 */
export function readWaterIn(repo: WorkoutStore['repo'], days: string[], now: Date): WaterIn {
  const s = readWater(repo), today = attributedDay(now);
  // Before 4 a.m. today's column holds yesterday's drinks, so yesterday's own column leaves them out rather than count them twice.
  const end = days.length - 1;
  const litres = days.map((day, i) => i === end ? litresOn(s, today) : day === today && today !== days[end] ? 0 : litresOn(s, day));
  return {
    unit: s.unit, goal: s.goal, litres,
    drinks: drinksOn(s, today).map(d => ({ at: new Date(d.at), oz: d.oz })),
    containers: s.containers.map(c => ({ id: c.id, name: c.name, oz: c.oz, icon: c.icon, quick: c.quick })),
  };
}

/** This account's routines: the saved ones, or the sample routines for the sample account (the Routines tab seeds the same). */
function readRoutines(repo: WorkoutStore['repo'], now: Date): RoutinesState | null {
  try { return readStoredRoutines(repo) ?? (repo.owner === 'demo' ? demoState(nowOf(now)) : null); } catch { return null; }
}

/**
 * What the newer Home tiles read from the app's own stores: training minutes by day (finished workouts, logged cardio and
 * the workout going now), strength sessions by week against the plan, the days with food logged, routine days and the
 * first weigh-in. Read-only; held in memory.
 */
export function readNewTiles(store: WorkoutStore, now: Date, weighIns: { kg: number }[]): NewTilesIn {
  const repo = store.repo;
  let trainingByDay: Record<string, number> = {}, weekHits: number[] = [], perWeek: number | null = null, nextWorkout: string | null = null;
  try {
    const td = new TrainingData(repo, now.getTime());
    trainingByDay = Object.fromEntries([...td.minutesByDay()].filter(([, m]) => Number.isFinite(m) && m > 0));
    // Every week back to the first strength session, so a streak longer than the eight weeks the tile draws still counts.
    const first = td.history().reduce<string | null>((m, x) => { const d = String(x.data.day); return !m || d < m ? d : m; }, null);
    const span = first ? Math.floor((Date.parse(td.monday) - Date.parse(first)) / (7 * 864e5)) + 2 : 8;
    weekHits = td.weekHits(Math.min(Math.max(span, 8), 520)).map(([, n]) => n);
    const plan = td.plan();
    perWeek = plan.perWeek;
    nextWorkout = plan.next?.name || null;
  } catch { /* no training data: the tiles say so */ }
  const foodDays = [...new Set(repo.list('food_entries').filter(r => r.deleted_at === null).map(r => String(r.data.day)))].sort();
  const rs = readRoutines(repo, now);
  let routines: NewTilesIn['routines'] = null;
  if (rs && rs.items.length) {
    const n = nowOf(now), st = stats(rs, rs.items, n), next = nextItem(rs, n);
    routines = { days: st.days, from: st.from, streak: st.streak, next: next ? next.name : null };
  }
  return { trainingByDay, weekHits, perWeek, foodDays, routines, weightStartKg: weighIns[0]?.kg ?? null, nextWorkout };
}

/** Everything Home's tiles read from the app's own stores (food, workouts, weigh-ins, plans), for the window ending today. */
export function readAppData(store: WorkoutStore, now: Date, health: HealthDays | null) {
  const days = windowDays(now);
  const { food, nextMeal } = readFood(store, days, now);
  const training = readTraining(store, days);
  const weighIns = dailyWeights(store.repo.list('weigh_ins')).map(w => ({ day: w.day, kg: w.kg, at: null }));
  const recent = recentFoods(store.repo).slice(0, 6).map(f => ({
    name: String(f.name ?? ''), serving: num(f.amount_g) ? `${Math.round(num(f.amount_g)!)} g` : '',
    // A value the food doesn't give stays unknown, shown as a dash, never 0.
    kcal: num(f.energy_kj) == null ? null : num(f.energy_kj)! / KJ, protein: num(f.protein_g) ?? null,
  })).filter(f => f.name);
  return {
    days, food, nextMeal, recentFoods: recent, weighIns, water: readWaterIn(store.repo, days, now),
    volumeKg: training.volumeKg, volumeByGroupKg: training.byGroup, volumeLastWeekKg: training.lastWeek, workoutsThisWeek: training.workouts,
    active: readActive(store), upNext: readUpNext(store, now), score: readScores(store, days, health, now),
    weightUnit: store.unit(), newTiles: readNewTiles(store, now, weighIns),
  };
}
