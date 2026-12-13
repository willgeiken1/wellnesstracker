import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { Repository } from '../data/repository';
import type { LosingVersion } from '../data/losing-version';

/* An edit another phone overwrote, kept on this phone for a while so it can be put back. Shared by the screens that offer
   it (Settings, Account and sync; the older Account screen in auth/). Its own file outside auth/, which the phone-only
   build never loads. Recovery payloads stay in SQLite; nothing here shows row values or sends telemetry. */

/** The copies that can be restored now, kept fresh on every data change, on return to the app and once a minute. */
export function useLosingVersions(repository: Repository | null) {
  const [versions, setVersions] = useState<LosingVersion[]>([]), [failed, setFailed] = useState(false);
  useEffect(() => {
    const refresh = () => {
      try { setVersions(repository?.losingVersions?.() ?? []); setFailed(false); }
      catch { setFailed(true); }
    };
    refresh();
    const unsubscribe = repository?.subscribe?.(refresh);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const timer = setInterval(refresh, 60_000);
    return () => { unsubscribe?.(); foreground.remove(); clearInterval(timer); };
  }, [repository]);
  // Number by key so reordering the recovery list does not change its labels.
  const copyNumbers = new Map(versions.map(version => version.key).sort().map((key, index) => [key, index + 1]));
  const restore = (key: string) => {
    try {
      if (!repository?.restoreLosingVersion(key)) { setVersions(repository?.losingVersions() ?? []); setFailed(true); }
    } catch { setFailed(true); }
  };
  return { versions, failed, copyNumbers, restore };
}
