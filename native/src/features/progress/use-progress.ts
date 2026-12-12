import { useEffect, useMemo } from 'react';
import { useAuth } from '@/auth/provider';
import { useHealthDays } from '@/features/health/use-health-days';
import { useOuraRecovery } from '@/features/health/use-oura-recovery';
import { useRecovery } from '@/features/health/use-recovery';
import { useFocused } from '@/features/home/use-focused';
import { useSettingsPrefs } from '@/features/settings/prefs';
import { currentMinute, subscribeMinute } from '@/features/shell/minute';
import { useAwayStore } from '@/features/shell/scene-away';
import { useWorkoutStore } from '@/features/workout/use-workout';
import type { ProgressData } from './model';
import { buildProgress } from './source';
import { publishProgress, useProgressData } from './store';

/** The minute the local day of `minute` began. */
function dayStartMinute(minute: number) {
  const day = new Date(minute * 60_000);
  day.setHours(0, 0, 0, 0);
  return Math.floor(day.getTime() / 60_000);
}

/**
 * Works Progress out while a Progress screen is in front and shares it with the tiles and the other screens. Apple Health
 * and Oura are read only while the screen is in front (never prompting), and not at all in Look around first.
 */
export function useProgress(): ProgressData {
  const auth = useAuth(), store = useWorkoutStore(auth.repository), demo = !!auth.demo, focused = useFocused(), minute = useAwayStore(subscribeMinute, currentMinute);
  const live = focused && !demo && !!store;
  const health = useHealthDays(live, undefined, 30), recovery = useRecovery(live, undefined, 30), ring = useOuraRecovery(live, undefined, 30);
  const [prefs] = useSettingsPrefs(), sleepGoalMin = prefs.goals.sleep, trainGoalMin = prefs.goals.train;
  // Progress counts days: the minute matters only to a workout under way, whose minutes it adds to today. Otherwise it is
  // worked out again when the day turns, not every minute while the screen is in front.
  const clock = store?.active() ? minute : dayStartMinute(minute);
  const built = useMemo(() => store ? buildProgress({ store, now: new Date(clock * 60_000), demo, health, recovery: recovery.recovery, ring, appleAccess: recovery.access, sleepGoalMin, trainGoalMin }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, clock, demo, health, recovery.recovery, recovery.access, ring, sleepGoalMin, trainGoalMin]);
  useEffect(() => { if (built) publishProgress(built); }, [built]);
  const shared = useProgressData();
  return built ?? shared;
}
