import { useEffect } from 'react';
import { MAP_PREFS_KEY, readMapPrefs } from '@/features/home/hero/prefs';
import { readSettingsPrefs, SETTINGS_PREFS_KEY } from './prefs-model';
import { seedSyncedPicks } from './synced-picks';

interface PhoneStore { localGet<T>(key: string): T | undefined }

/** The look picks and Home map choices this phone saved before they followed the account, if it saved any. */
export function phonePicks(store: PhoneStore) {
  let prefs: unknown, map: unknown;
  try { prefs = store.localGet<unknown>(SETTINGS_PREFS_KEY); } catch { prefs = undefined; }
  try { map = store.localGet<unknown>(MAP_PREFS_KEY); } catch { map = undefined; }
  const savedLa = !!prefs && typeof prefs === 'object' && !!(prefs as { look?: { la?: unknown } }).look?.la;
  return { la: savedLa ? readSettingsPrefs(prefs).look.la : undefined, map: map !== undefined ? readMapPrefs(map) : undefined };
}

/** Sends this phone's earlier look picks and Home map choices to an account that has none yet, once a pull allows it
 * (each pull runs it again until then). An account that already has them keeps its own, and this phone follows it. */
export function SyncedPicksSeed({ repository, pullRevision }: { repository: unknown; pullRevision: number }) {
  useEffect(() => {
    const store = repository as PhoneStore | null;
    if (!store || typeof store.localGet !== 'function') return;
    try { seedSyncedPicks(repository, phonePicks(store)); } catch { /* tried again after the next pull */ }
  }, [repository, pullRevision]);
  return null;
}
