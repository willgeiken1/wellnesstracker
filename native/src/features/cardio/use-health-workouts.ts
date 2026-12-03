import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { sharedAppleHealth } from '../health/shared';
import type { HealthSource, HealthWorkout } from '../health/source';
import { same, useFocusRead } from '../health/focus-read';

/** Local midnight on the Monday of `now`'s week. */
export function mondayOf(now: Date): Date {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return monday;
}

/** This week's Apple Health workouts, read when the screen first shows, when the app is reopened, and on returning to it once
 * the last read is a minute old (focus-read.ts). An answer that says the same keeps its object.
 * Kept in memory for this screen only: never saved, synced or sent. Null until Apple Health is connected,
 * when a read fails, and wherever Apple Health is not available. Never shows Apple's permission sheet. */
export function useHealthWorkouts(focused = true, injected?: HealthSource | null): HealthWorkout[] | null {
  const source = useMemo(() => injected !== undefined ? injected : sharedAppleHealth(), [injected]);
  const [read, setRead] = useState<{ source: HealthSource; value: HealthWorkout[] | null } | null>(null);
  const when = useFocusRead();
  useEffect(() => {
    if (!source || !focused) return;
    // Only the newest read may land: a slow earlier one must not overwrite it.
    let latest = 0, live = true;
    const load = () => {
      const mine = ++latest, current = () => live && mine === latest, now = new Date(), started = when.begin();
      const land = (value: HealthWorkout[] | null, done: boolean) => {
        if (!current()) return;
        setRead(prev => prev && prev.source === source && same(prev.value, value) === prev.value ? prev : { source, value });
        if (done) when.mark([source, mondayOf(now).getTime()], started);
      };
      (async () => {
        const value = await source.access() === 'asked' ? await source.workouts(mondayOf(now), now) : null;
        land(value, true);
      })().catch(() => land(null, false));
    };
    const cancel = when.arrive([source, mondayOf(new Date()).getTime()], load);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => { live = false; cancel(); sub?.remove(); };
  }, [source, focused]); // eslint-disable-line react-hooks/exhaustive-deps
  return read && read.source === source ? read.value : null;
}
