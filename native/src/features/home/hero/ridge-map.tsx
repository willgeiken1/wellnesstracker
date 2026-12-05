import { Component, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useAuth } from '@/auth/provider';
import type { HeroView } from './model';
import { RidgeHero } from './ridge';
import { loadRidgeCanvas, RidgeWalk } from './ridge-walk';
import { SwipeDays } from './swipe-days';
import { currentRun, walkFailed, walkSettled, walkStart, WALK_SETTLE_MS, type WalkStore } from './walk-guard';

/**
 * Ridgeline on Home: the walk along the week's range where the phone can draw it (ridge-walk.tsx), and otherwise the still
 * picture of the day that changes day with a swipe (ridge.tsx). walk-guard.ts decides once per launch, so a walk that ever fails
 * to start leaves the next launch on the still picture instead of stopping the app again; an error in the walk switches to the
 * still picture at once.
 */
export interface RidgeMapProps {
  view: HeroView; days: readonly HeroView[]; width: number; colors: Record<string, string>; mode: 'dark' | 'light';
  reduceMotion: boolean; calm: boolean; labels: boolean; glow: number;
  swipe: SharedValue<number>; onSwipeDay: (sel: number) => void; onPeak?: (i: number) => void;
}

/** Catches anything the walk throws while it renders or in its effects. */
class WalkCatch extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

let memoryMark: unknown;
const memoryStore: WalkStore = { localGet: <T,>() => memoryMark as T, localSave: (_k, v) => { memoryMark = v; } };
/** Test hooks: forget, or read, the mark kept in memory. */
export function resetMemoryWalkMark() { memoryMark = undefined; }
export function memoryWalkMark() { return memoryMark; }
function useWalkStore(): WalkStore { try { return useAuth().repository ?? memoryStore; } catch { return memoryStore; } }

export function RidgeMap(p: RidgeMapProps) {
  const store = useWalkStore();
  const [run] = useState(currentRun);
  const [canWalk] = useState(() => !!loadRidgeCanvas());
  // The walk mounts only once its mark is kept: Skia builds its shaders while the walk renders, so a launch that stops there
  // has already left the mark for the next one. Set before the first paint, so Home shows no still picture on the way.
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the walk may draw only after its mark is kept.
    if (canWalk && walkStart(store, run)) setOn(true);
  }, [canWalk, store, run]);
  useEffect(() => {
    if (!on) return;
    // A walk that has run a while, or that the person leaves the app with, started fine.
    const settle = () => walkSettled(store, run);
    const timer = setTimeout(settle, WALK_SETTLE_MS);
    const sub = AppState.addEventListener('change', s => { if (s === 'background') settle(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [on, store, run]);
  const fail = useCallback(() => { walkFailed(store, run); setOn(false); }, [store, run]);

  const { view, days, width, colors, mode, reduceMotion, calm, labels, glow, swipe, onSwipeDay, onPeak } = p;
  if (on && days.length === 7) return <WalkCatch onError={fail}>
    <RidgeWalk view={view} days={days} width={width} colors={colors} mode={mode} reduceMotion={reduceMotion} calm={calm} labels={labels} glow={glow}
      swipe={swipe} onSwipeDay={onSwipeDay} onPeak={onPeak} onFail={fail} />
  </WalkCatch>;
  return <SwipeDays sel={view.sel} swipe={swipe} reduceMotion={reduceMotion} onSwipeDay={onSwipeDay}>
    <RidgeHero view={view} width={width} colors={colors} mode={mode} reduceMotion={reduceMotion} calm={calm} labels={labels} glow={glow} onPeak={onPeak} />
  </SwipeDays>;
}
