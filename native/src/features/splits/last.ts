import { displayWeight } from '@/core/workout/rules';
import type { WorkoutStore } from '@/data/workout/store';
import { tr } from '../workout/tr';

/** What an exercise came to the last time it was logged: its working sets, their most common reps and the top weight. */
export interface LastLog { sets: number; reps: number; weight: number; unit: string }

/**
 * The last log of each exercise, from finished workouts, newest first. One pass over the history, so a day's whole list
 * reads it at once. Warm-ups don't count. Split days plan no sets or reps: these are what the logger fills in from.
 */
export function lastLogs(workout: WorkoutStore, names: readonly string[]): Map<string, LastLog> {
  const want = new Set(names), out = new Map<string, LastLog>();
  if (!want.size) return out;
  const unit = workout.unit();
  for (const s of workout.history()) {
    for (const e of workout.entries(s.id)) {
      const name = String(e.data.exercise);
      if (!want.has(name) || out.has(name)) continue;
      // working() reads a warm-up where it is kept: on the set once synced columns are on, in the saved drafts before.
      const sets = workout.working(e).filter(x => !x.warmup && x.reps > 0);
      if (!sets.length) continue;
      const reps = sets.map(x => x.reps), count = new Map<number, number>();
      for (const r of reps) count.set(r, (count.get(r) ?? 0) + 1);
      const common = [...count.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
      const top = Math.max(...sets.map(x => x.weight || 0));
      out.set(name, { sets: sets.length, reps: common, weight: top > 0 ? displayWeight(top, unit) : 0, unit });
    }
    if (out.size === want.size) break;
  }
  return out;
}

/** "4 × 5 at 185 lb", or "3 × 12" with no weight. */
export function lastText(l: LastLog): string {
  return l.weight ? tr('sxSetsAt', { sets: l.sets, reps: l.reps, w: `${l.weight} ${l.unit}` }) : tr('sxSetsBody', { sets: l.sets, reps: l.reps });
}
