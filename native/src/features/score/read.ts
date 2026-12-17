import { localDay } from '@/core/workout/rules';
import type { WorkoutStore } from '@/data/workout/store';
import { attributedDay, foodTargets, totals } from '@/features/food/model';
import { loadSettingsPrefs } from '@/features/settings/prefs-model';
import { weeklyTarget } from '@/features/splits/store';
import type { HealthDays } from '../health/days';
import { SCORE_WEIGHTS_KEY, WINDOW_DAYS, cleanWeights, insightScore, type FoodDay, type Score, type Weights } from './model';

const KJ = 4.184;
export function readWeights(store: WorkoutStore): Weights {
  try { return cleanWeights(store.repo.localGet<unknown>(SCORE_WEIGHTS_KEY)); } catch { return cleanWeights(null); }
}
/** Saves the person's weights on this phone. Only the three weights: never a score or a health value. False when
 * the save failed, so the screen can say the change shows for now but was not kept. */
export function saveWeights(store: WorkoutStore, weights: Weights): boolean {
  try { store.repo.localSave(SCORE_WEIGHTS_KEY, weights); return true; } catch { return false; }
}
/** The chosen split's weekly target, as Home's score and Training use; the plan's only when no split is chosen. */
function workoutGoal(store: WorkoutStore): number {
  try { return weeklyTarget(store.repo); } catch { return 3; }
}
/** The sleep goal from Settings › Goals, in minutes; null (the default) when it can't be read. */
function sleepGoal(store: WorkoutStore): number | null {
  try { return loadSettingsPrefs(store.repo).goals.sleep; } catch { return null; }
}

/** Works the score out from what is logged on this phone plus, when given, steps and sleep held in memory. Saves nothing. */
export function readScore(store: WorkoutStore, now: Date, health: HealthDays | null, weights: Weights = readWeights(store), sleepGoalMin: number | null = sleepGoal(store)): Score {
  const days = Array.from({ length: WINDOW_DAYS }, (_, i) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (WINDOW_DAYS - 1) + i)));
  // Food follows the Food tab's day, which runs until 4 a.m. Until then "today" for food is still yesterday,
  // so the day that is still open is the one left out of the average, and nothing shifts at midnight.
  const foodEnd = attributedDay(now), [fy, fm, fd] = foodEnd.split('-').map(Number);
  const foodDays = Array.from({ length: WINDOW_DAYS }, (_, i) => localDay(new Date(fy, fm - 1, fd - (WINDOW_DAYS - 1) + i)));
  const recent = new Set(days), logged = new Set<string>(), trained = new Set<string>();
  const entries = store.repo.list('food_entries');
  for (const row of entries) logged.add(String(row.data.day));
  for (const session of store.trainingHistory()) {
    const day = String(session.data.day);
    logged.add(day);
    if (recent.has(day)) trained.add(session.id);
  }
  const food: FoodDay[] = foodDays.map(day => {
    const rows = entries.filter(row => String(row.data.day) === day), sum = totals(rows);
    let targets: ReturnType<typeof foodTargets>['targets'] = null;
    try { targets = foodTargets(store.repo, day).targets; } catch { /* a day without a target still counts when logged */ }
    return { logged: rows.length > 0, kcal: sum.energy_kj === null ? null : sum.energy_kj / KJ, protein: sum.protein_g,
      goalKcal: targets ? targets.energy_kj / KJ : null, goalProtein: targets ? targets.protein_g : null };
  });
  return insightScore({ daysLogged: logged.size, workouts: trained.size, workoutGoal: workoutGoal(store), food,
    steps: health?.steps ?? null, sleepHours: health?.sleepHours ?? null, sleepOpen: now.getHours() < 12, sleepGoalMin, weights });
}
