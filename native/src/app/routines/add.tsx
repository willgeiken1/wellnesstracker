import { Stack, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/auth/provider';
import { NoRoutines, sheetOptions } from '@/features/routines/route-parts';
import { AddItem } from '@/features/routines/sheets';
import { routinesStoreFor } from '@/features/routines/store';

/** Add item: a large sheet from the + button, a tab's Add row or a routine's settings. With `edit`, an item's own sheet. */
export default function AddItemRoute() {
  const { repository } = useAuth(), { type, routine, edit } = useLocalSearchParams<{ type?: string; routine?: string; edit?: string }>();
  return <>
    <Stack.Screen options={sheetOptions} />
    {repository ? <AddItem key={`${repository.owner}:${edit ?? ''}`} store={routinesStoreFor(repository)} type={type} routine={routine} edit={edit} /> : <NoRoutines />}
  </>;
}
