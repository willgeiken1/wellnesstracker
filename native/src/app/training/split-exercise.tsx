import { Stack, useLocalSearchParams } from 'expo-router';
import { fittedSheet } from '@/features/navigation/presentation';
import { SplitExerciseSheet } from '@/features/splits/split-sheets';

/** One exercise of a split day: what Insight learned from its logs, Swap and Remove. */
export default function SplitExerciseRoute() {
  const { routine, name } = useLocalSearchParams<{ routine?: string; name?: string }>();
  return <>
    <Stack.Screen options={fittedSheet} />
    <SplitExerciseSheet routine={routine} name={name} />
  </>;
}
