import { Stack, useLocalSearchParams } from 'expo-router';
import { fittedSheet } from '@/features/navigation/presentation';
import { RestEditSheet } from '@/features/workout/sheets/rest-edit';

/** One exercise's rest, a short sheet with a stepper (mockup v36 `rest-edit`), as tall as what it holds. */
export default function RestEditRoute() {
  const { entry } = useLocalSearchParams<{ entry?: string }>();
  return <>
    <Stack.Screen options={fittedSheet} />
    <RestEditSheet entry={entry} />
  </>;
}
