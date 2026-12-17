import { Stack } from 'expo-router';
import { fittedSheet } from '@/features/navigation/presentation';
import { SplitPickSheet } from '@/features/splits/split-sheets';

/** Train a different day: the split's days to pick from, as a sheet as tall as its list. */
export default function SplitPickRoute() {
  return <>
    <Stack.Screen options={fittedSheet} />
    <SplitPickSheet />
  </>;
}
