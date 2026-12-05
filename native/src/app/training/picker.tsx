import { Stack, useLocalSearchParams } from 'expo-router';
import { ExercisePickerSheet, type PickerMode } from '@/features/workout/sheets/picker';
import { SplitAddSheet, SplitSwapSheet } from '@/features/splits/pickers';
import { trainingSheetOptions } from '@/features/workout/nav';

/**
 * The exercise picker as a large form sheet. Swapping (in a split day or a workout) and adding (to a day or a workout)
 * use the split editor's sheets, so they work the same everywhere; browsing the library keeps its own.
 */
export default function ExercisePickerRoute() {
  const { mode, entry, routine, session, index } = useLocalSearchParams<{ mode?: PickerMode | 'swap'; entry?: string; routine?: string; session?: string; index?: string }>();
  return <>
    <Stack.Screen options={trainingSheetOptions.large} />
    {mode === 'swap' ? <SplitSwapSheet routine={routine} index={index} />
      : mode === 'replace' ? <SplitSwapSheet entry={entry} />
      : mode === 'routine' ? <SplitAddSheet routine={routine} />
      : mode === 'add' || mode == null ? <SplitAddSheet session={session} />
      : <ExercisePickerSheet mode={mode} entry={entry} routine={routine} session={session} />}
  </>;
}
