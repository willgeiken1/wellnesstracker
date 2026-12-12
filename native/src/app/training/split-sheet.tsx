import { Stack, useLocalSearchParams } from 'expo-router';
import { SplitSheet } from '@/features/splits/split-sheets';
import { trainingSheetOptions } from '@/features/workout/nav';

/** The split's sheet: its name, how it runs, your splits and New split. `view` opens on a weekday (`cell`, with `w`) or New split. */
export default function SplitSheetRoute() {
  const { view, w } = useLocalSearchParams<{ view?: string; w?: string }>();
  const day = Number(w);
  const start = view === 'new' ? { t: 'new' as const, step: 'choose' as const }
    : view === 'cell' && Number.isInteger(day) && day >= 0 && day < 7 ? { t: 'cell' as const, w: day, back: false } : undefined;
  return <>
    <Stack.Screen options={trainingSheetOptions.large} />
    <SplitSheet start={start} />
  </>;
}
