import { Stack } from 'expo-router';
import { LogWeightSheet } from '@/features/progress/screens/log-weight';
import { centredCard } from '@/features/navigation/presentation';

/** Log weight: a card in the middle of the screen (Flow Fit). */
export default function LogWeightRoute() {
  return <>
    <Stack.Screen options={centredCard} />
    <LogWeightSheet />
  </>;
}
