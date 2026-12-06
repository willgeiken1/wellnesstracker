import { useEffect } from 'react';
import { MAP_DEFAULTS, MAP_PREFS_KEY, readMapPrefs } from '@/features/home/hero/prefs';
import { DEFAULT_PREFS, readSettingsPrefs, SETTINGS_PREFS_KEY } from './prefs-model';
import { isWaiting, noteSettingsPulled, seedSyncedPicks } from './synced-picks';

interface PhoneStore { localGet<T>(key: string): T | undefined }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The look picks and Home map choices this phone holds that someone chose. Every save of the settings writes the
 * whole set, defaults included, so a set that still equals the defaults is not a choice and is left out, unless it was
 * picked while waiting for the account (a pick back to the defaults is still a pick). */
export function phonePicks(store: PhoneStore) {
  let prefs: unknown, map: unknown;
  try { prefs = store.localGet<unknown>(SETTINGS_PREFS_KEY); } catch { prefs = undefined; }
  try { map = store.localGet<unknown>(MAP_PREFS_KEY); } catch { map = undefined; }
  const la = readSettingsPrefs(prefs).look.la, m = readMapPrefs(map);
  return {
    la: same(la, DEFAULT_PREFS.look.la) && !isWaiting(store, 'la') ? undefined : la,
    map: same(m, MAP_DEFAULTS) && !isWaiting(store, 'map') ? undefined : m,
  };
}

/** Once the account's first pull since launch has finished, sends this phone's look picks and Home map choices that are
 * waiting, or that an account without any should get (see seedSyncedPicks). Each later pull runs it again. */
export function SyncedPicksSeed({ repository, pulled, pullRevision }: { repository: unknown; pulled: boolean; pullRevision: number }) {
  useEffect(() => {
    const store = repository as (PhoneStore & { owner?: string }) | null;
    if (!pulled || !store || typeof store.localGet !== 'function') return;
    noteSettingsPulled(store.owner);
    try { seedSyncedPicks(repository, phonePicks(store)); } catch { /* tried again after the next pull */ }
  }, [repository, pulled, pullRevision]);
  return null;
}
