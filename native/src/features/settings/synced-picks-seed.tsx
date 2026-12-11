import { useEffect } from 'react';
import { MAP_DEFAULTS, MAP_PREFS_KEY, readMapPrefs } from '@/features/home/hero/prefs';
import { DEFAULT_PREFS, readSettingsPrefs, SETTINGS_PREFS_KEY } from './prefs-model';
import { forgetSettingsPulled, noteSettingsPulled, seedSyncedPicks } from './synced-picks';

interface PhoneStore { localGet<T>(key: string): T | undefined }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The look picks, Home map choices and workout screen choices this phone holds, and whether someone chose them. Every save of the settings
 * writes the whole set, defaults included, so a set that still equals the defaults is not counted as a choice (a pick
 * made while waiting for the account is sent from the waiting note instead). */
export function phonePicks(store: PhoneStore) {
  let prefs: unknown, map: unknown;
  try { prefs = store.localGet<unknown>(SETTINGS_PREFS_KEY); } catch { prefs = undefined; }
  try { map = store.localGet<unknown>(MAP_PREFS_KEY); } catch { map = undefined; }
  const { la, wk } = readSettingsPrefs(prefs).look, m = readMapPrefs(map);
  return { la, laChosen: !same(la, DEFAULT_PREFS.look.la), map: m, mapChosen: !same(m, MAP_DEFAULTS), wk, wkChosen: !same(wk, DEFAULT_PREFS.look.wk) };
}

/** Once the account's first pull since launch has finished, sends this phone's look picks and Home map choices that are
 * waiting, or that an account without any should get (see seedSyncedPicks). Each later pull runs it again. */
export function SyncedPicksSeed({ repository, pulled, pullRevision }: { repository: unknown; pulled: boolean; pullRevision: number }) {
  useEffect(() => {
    const store = repository as (PhoneStore & { owner?: string }) | null;
    if (!store || typeof store.localGet !== 'function') return;
    // Until the sync running now has pulled (or while Sync is off), choices wait on the phone.
    if (!pulled) { forgetSettingsPulled(store.owner); return; }
    noteSettingsPulled(store.owner);
    try { seedSyncedPicks(repository, phonePicks(store)); } catch { /* tried again after the next pull */ }
  }, [repository, pulled, pullRevision]);
  return null;
}
