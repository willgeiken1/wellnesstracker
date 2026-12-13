import { Stack } from 'expo-router';
import { SleepPillarScreen } from '@/features/score/sleep-screen';

/** The Sleep pillar: last night's score, how it works, when you woke and Oura Readiness. */
export default function SleepRoute() {
  return <><Stack.Screen options={{ headerShown: false }} /><SleepPillarScreen /></>;
}
