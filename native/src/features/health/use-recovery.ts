import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { sharedAppleHealth } from './shared';
import { lastDays } from './days';
import { readRecovery, type Recovery } from './recovery';
import type { HealthAccess, HealthSource } from './source';
import { same, useFocusRead } from './focus-read';

export type RecoveryRead = { access: HealthAccess; recovery: Recovery | null };

/** Recovery for the last `count` days, read fresh from Apple Health when the screen first shows, when the app is reopened,
 * and on returning to the screen once the last read is a minute old (focus-read.ts). Kept in memory for this screen only.
 * `unavailable` where Apple Health cannot exist. */
export function useRecovery(focused = true, injected?: HealthSource | null, count = 7): RecoveryRead {
  const source = useMemo(() => injected !== undefined ? injected : sharedAppleHealth(), [injected]);
  const [read, setRead] = useState<{ source: HealthSource; value: RecoveryRead } | null>(null);
  const when = useFocusRead();
  useEffect(() => {
    if (!source || !focused) return;
    // Only the newest read may land: a slow earlier one must not overwrite it.
    let latest = 0, live = true;
    // An answer that says the same as the last keeps its object, so Home and Progress do not redraw for it.
    const keep = (value: RecoveryRead) => setRead(prev => prev && prev.source === source && same(prev.value, value) === prev.value ? prev : { source, value });
    const load = () => {
      const mine = ++latest, current = () => live && mine === latest, now = new Date(), days = lastDays(now, count), started = when.begin();
      const land = (value: RecoveryRead) => { if (!current()) return; keep(value); when.mark([source, days.join()], started); };
      (async () => {
        const access = await source.access();
        const recovery = access === 'asked' ? await readRecovery(source, days, now) : null;
        land({ access, recovery });
      })().catch(() => land({ access: 'asked', recovery: null }));
    };
    const cancel = when.arrive([source, lastDays(new Date(), count).join()], load);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => { live = false; cancel(); sub?.remove(); };
  }, [source, focused, count]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!source) return { access: 'unavailable', recovery: null };
  return read && read.source === source ? read.value : { access: 'ask', recovery: null };
}
