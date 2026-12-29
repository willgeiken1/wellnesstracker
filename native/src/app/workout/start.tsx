import { Redirect, useLocalSearchParams } from 'expo-router';
import { useWorkout } from '@/features/workout/use-workout';

/**
 * `insight://workout/start`: starts the routine it names, or opens the workout that is going. The Live Activity links here too,
 * and it can still be tapped once its workout is over: with nothing going the link opens Training and never starts a workout.
 */
export default function StartWorkout() {
  const { routine } = useLocalSearchParams<{ routine?: string }>(), { store } = useWorkout();
  if (!routine && store && !store.active()) return <Redirect href="/workouts" />;
  return <Redirect href={{ pathname: '/workout', params: routine ? { routine } : {} }} />;
}
