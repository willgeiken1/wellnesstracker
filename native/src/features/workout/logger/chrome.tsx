import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { WorkoutStore } from '@/data/workout/store';
import { clock } from '../training-data';
import { restBuzz } from '../haptics';
import { LT } from './parts';

/** The elapsed clock ticks on its own, so the sets don't redraw every second. */
export function ElapsedClock({ startedAt, color, size = 13 }: { startedAt: number; color: string; size?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => { if (AppState.currentState === 'active') setNow(Date.now()); }, 1000);
    return () => clearInterval(id);
  }, []);
  return <LT w={600} s={size} num color={color} style={{ textAlign: 'center' }}>{clock(now - startedAt)}</LT>;
}

/** Seconds left on the running rest, ticking; null when no rest is running for this session. With `buzz` it buzzes once at zero. */
export function useRest(store: WorkoutStore, sessionId: string, buzz = true) {
  const timer = store.timer();
  const mine = timer && timer.sessionId === sessionId ? timer : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!mine) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [mine]);
  const left = mine ? Math.max(0, (mine.endAt - now) / 1000) : 0, done = !!mine && left <= 0;
  useEffect(() => { if (done && buzz) restBuzz(store.repo); }, [done, buzz, mine?.setId, store.repo]);
  if (!mine) return null;
  return { timer: mine, left, done, total: Math.max(1, mine.duration) };
}
