import { Stack, useLocalSearchParams } from 'expo-router';
import { ExercisePickerSheet, type PickerMode } from '@/features/workout/sheets/picker';
import { SplitAddSheet, SplitSwapSheet } from '@/features/splits/pickers';
import { trainingSheetOptions } from '@/features/workout/nav';

/**
 * The exercise picker as a large form sheet. Swapping (in a split day or a workout) and adding to a split day use the split
 * editor's sheets; adding to a workout (the logger's Add exercise) and browsing the library use the design's exercise picker.
 */
export default function ExercisePickerRoute() {
  const { mode, entry, routine, session, index } = useLocalSearchParams<{ mode?: PickerMode | 'swap'; entry?: string; routine?: string; session?: string; index?: string }>();
  return <>
    <Stack.Screen options={trainingSheetOptions.large} />
    {mode === 'swap' ? <SplitSwapSheet routine={routine} index={index} />
      : mode === 'replace' ? <SplitSwapSheet entry={entry} />
      : mode === 'routine' ? <SplitAddSheet routine={routine} />
      : <ExercisePickerSheet mode={mode ?? 'add'} entry={entry} routine={routine} session={session} />}
  </>;
}
