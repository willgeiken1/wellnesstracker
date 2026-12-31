import { Stack } from 'expo-router';
import { mediumSheet } from '@/features/navigation/presentation';
import { SaveChoiceSheet } from '@/features/save-choice/sheet';

/** Save these to your account? The question before anything this phone keeps to itself is uploaded. */
export default function SaveChoiceRoute() {
  return <>
    <Stack.Screen options={mediumSheet('save-choice')} />
    <SaveChoiceSheet />
  </>;
}
