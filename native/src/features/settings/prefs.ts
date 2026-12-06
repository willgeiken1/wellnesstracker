import { useCallback, useMemo } from 'react';
import { useAuth } from '@/auth/provider';
import { useAwayStore } from '@/features/shell/scene-away';
import { useUnitOverride, withUnits } from './unit-override';
import { memoryStore, snapshot, withPref, SETTINGS_PREFS_KEY, type PrefsStorage, type SettingsPrefs } from './prefs-model';
import { formatLa, saveSyncedPair } from './synced-picks';

export * from './prefs-model';

function useStorage(): PrefsStorage {
  let repo: PrefsStorage | null = null;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- useAuth runs on every render; the catch only covers its missing-provider throw, which comes after its one useContext.
  try { repo = useAuth().repository ?? null; } catch { repo = null; }
  return repo ?? memoryStore;
}

/** The settings choices and a setter by dotted path. Changes save at once and every reader redraws. Inside a tile with
 * its own units (the tile editor's Units), `units` holds the tile's; the setter still writes Settings. */
export function useSettingsPrefs(): [SettingsPrefs, (path: string, value: unknown) => void] {
  const storage = useStorage();
  const subscribe = useCallback((listener: () => void) => storage.subscribe ? storage.subscribe(listener) : () => {}, [storage]);
  const saved = useAwayStore(subscribe, () => snapshot(storage));
  const own = useUnitOverride();
  const prefs = useMemo(() => withUnits(saved, own), [saved, own]);
  const set = useCallback((path: string, value: unknown) => {
    try {
      const next = withPref(snapshot(storage), path, value);
      storage.localSave(SETTINGS_PREFS_KEY, next);
      // A Live Activity look pick also goes to the account, so the person's other devices follow.
      if (path === 'look.la' || path.startsWith('look.la.')) saveSyncedPair(storage, 'la', formatLa(next.look.la));
    } catch { /* not kept: the screen stays as last saved */ }
  }, [storage]);
  return [prefs, set];
}

/** The clock a tile or screen shows: Settings, Units, Time, or the tile's own Time when the tile editor gave it one. */
export const useClockUnit = (): SettingsPrefs['units']['clock'] => useSettingsPrefs()[0].units.clock;
