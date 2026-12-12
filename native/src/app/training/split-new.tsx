import { Stack, useLocalSearchParams } from 'expo-router';
import { SplitNewSheet } from '@/features/splits/sheets';
import { trainingSheetOptions } from '@/features/workout/nav';

/** Build your own split from blank, as a large form sheet; opened from Change split it has a back arrow to it. */
export default function SplitNewRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return <>
    <Stack.Screen options={trainingSheetOptions.large} />
    <SplitNewSheet fromLibrary={from === 'library'} />
  </>;
}
