import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/auth/provider';
import { usePickAsked } from '@/features/routines/nav';
import { PickItems } from '@/features/routines/pick';
import { NoRoutines, sheetOptions } from '@/features/routines/route-parts';
import { routinesStoreFor } from '@/features/routines/store';

/** The pick sheet, over Add item or New routine: your items and the library. Opened by a link, with nothing to pick for, it goes to the tab. */
export default function PickItemsRoute() {
  const { repository } = useAuth(), ask = usePickAsked();
  if (!ask) return <Redirect href="/routines" />;
  return <>
    <Stack.Screen options={sheetOptions} />
    {repository ? <PickItems key={repository.owner} store={routinesStoreFor(repository)} ask={ask} /> : <NoRoutines />}
  </>;
}
