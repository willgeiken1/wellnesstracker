import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { lastDays } from './days';
import { oura } from './oura-client';
import { readOuraRecovery, type OuraRecovery, type OuraSource } from './oura';
import { same, useFocusRead } from './focus-read';

/** Oura's part of Insights › Recovery for the last `count` days, read when the screen first shows, when the app is reopened,
 * on returning to the screen once the last read is a minute old (focus-read.ts), and again once a refresh from Oura lands. Null when Oura is not connected or cannot be read:
 * the Apple Health part then shows on its own. Kept in memory for this screen only. */
export function useOuraRecovery(focused = true, injected?: OuraSource | null, count = 7): OuraRecovery | null {
  const source = useMemo(() => injected !== undefined ? injected : oura(), [injected]);
  const [read, setRead] = useState<{ source: OuraSource; value: OuraRecovery | null } | null>(null);
  const when = useFocusRead();
  useEffect(() => {
    if (!source || !focused) return;
    // Only the newest read may land: a slow earlier one must not overwrite it.
    let latest = 0, live = true;
    // An answer that says the same as the last keeps its object, so Home and Progress do not redraw for it.
    const keep = (value: OuraRecovery | null) => setRead(prev => prev && prev.source === source && same(prev.value, value) === prev.value ? prev : { source, value });
    const load = () => {
      const mine = ++latest, current = () => live && mine === latest, now = new Date(), days = lastDays(now, count), started = when.begin();
      const land = (value: OuraRecovery | null) => { if (!current()) return; keep(value); when.mark([source, days.join()], started); };
      readOuraRecovery(source, days, now, () => { if (live) load(); }).then(land).catch(() => land(null));
    };
    const cancel = when.arrive([source, lastDays(new Date(), count).join()], load);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => { live = false; cancel(); sub?.remove(); };
  }, [source, focused, count]); // eslint-disable-line react-hooks/exhaustive-deps
  return source && read?.source === source ? read.value : null;
}
