import { useMemo } from 'react';
import { useAuth } from '@/auth/provider';
import { useHealthDays } from '@/features/health/use-health-days';
import { useOuraRecovery } from '@/features/health/use-oura-recovery';
import { useRecovery } from '@/features/health/use-recovery';
import { useTileRepository } from '@/features/tiles/use-tiles';
import { useWorkout } from '@/features/workout/use-workout';
import { withDemoSleep } from '../demo-sleep';
import { useFocused } from '../use-focused';
import { DAYS } from './data';
import { useHomeTiles } from './use-home-tiles';

/**
 * Home's tile data worked out live from the repository and the health readings, for the page in front: Home itself, or another
 * tab holding a Home tile. Health readings stay in memory. Sample data alone (the app's own flag and its namespace) gets the
 * example week's sleep, so no real account ever gets made-up readings.
 */
export function useLiveHomeTiles(focused: boolean) {
  const { store } = useWorkout();
  const read = useHealthDays(focused, undefined, DAYS);
  const apple = useRecovery(focused, undefined, DAYS);
  const oura = useOuraRecovery(focused, undefined, DAYS);
  const repo = store?.repo ?? null;
  const sample = useAuth().demo === true && repo?.owner === 'demo';
  const health = useMemo(() => withDemoSleep(read, sample ? 'demo' : null, DAYS), [read, sample]);
  const tiles = useHomeTiles({ store, focused, health, apple, oura, sample });
  return { store, repo, tiles };
}

function Live() { useLiveHomeTiles(useFocused()); return null; }
/** A Home tile on another tab (Workout calendar on Training) reads Home's shared tile data. Home works it out only while it is
 * in front, so the page holding the tile keeps it live in Home's place while that page is in front (nothing outside an account). */
export function HomeTileFeed() { return useTileRepository() ? <Live /> : null; }
