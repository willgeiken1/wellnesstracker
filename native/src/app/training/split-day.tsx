import { useLocalSearchParams } from 'expo-router';
import { SplitDayScreen } from '@/features/splits/day';

/** A split day's own page, pushed from the split's days. */
export default function SplitDayRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <SplitDayScreen routineId={id} />;
}
