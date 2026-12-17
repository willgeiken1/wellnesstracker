import { router } from 'expo-router';
import { useWorkout } from '../workout/use-workout';
import { SheetPage, useAddSheet, useSwapSheet } from './a-sheets';
import { useSplit } from './tile';

/*
 * The exercise sheets as form sheets of their own (the workout's Swap and Add, and any older way in to a split day's):
 * the same sheets the split editor shows over its pages (split-editor-final SHEETS). A workout's change is for today
 * only, and its card then offers to keep it in the split day.
 */

/** Swap one exercise: in a split day (`routine` and `index`), or in a workout (`entry`) for today. */
export function SplitSwapSheet({ routine, index, entry }: { routine?: string; index?: string; entry?: string }) {
  const split = useSplit(), i = Number(index);
  const target = entry ? { entryId: entry } : routine && Number.isInteger(i) ? { routineId: routine, index: i } : null;
  const spec = useSwapSheet(target, split?.store ?? null, () => router.back());
  return <SheetPage spec={spec} testID="split-swap-page" />;
}

/** Add exercises: to a split day (`routine`), or to a workout (`session`, or the one going) for today. */
export function SplitAddSheet({ routine, session }: { routine?: string; session?: string }) {
  const split = useSplit(), { store: workout } = useWorkout();
  const live = session ? workout?.repo.get('sessions', session) : workout?.active();
  const sessionId = live && live.deleted_at === null ? live.id : '';
  const target = routine ? { routineId: routine } : sessionId ? { sessionId } : null;
  const spec = useAddSheet(target, split?.store ?? null, () => router.back());
  return <SheetPage spec={spec} testID="split-add-page" />;
}
