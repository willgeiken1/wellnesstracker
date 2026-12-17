import { useState } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import type { HeroView } from './model';
import { RidgeHero } from './ridge';
import { loadRidgeCanvas, RidgeWalk } from './ridge-walk';
import { SwipeDays } from './swipe-days';
import { LaunchCatch, memoryMark, resetMemoryMarks, useLaunchGuard } from './launch-catch';
import { walkGuard, WALK_KEY } from './walk-guard';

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

/** Test hooks: forget, or read, the walk's mark kept in memory. */
export function resetMemoryWalkMark() { resetMemoryMarks(); }
export function memoryWalkMark() { return memoryMark(WALK_KEY); }

export function RidgeMap(p: RidgeMapProps) {
  const [canWalk] = useState(() => !!loadRidgeCanvas());
  const { on, fail } = useLaunchGuard(walkGuard, canWalk);

  const { view, days, width, colors, mode, reduceMotion, calm, labels, glow, swipe, onSwipeDay, onPeak } = p;
  if (on && days.length === 7) return <LaunchCatch onError={fail}>
    <RidgeWalk view={view} days={days} width={width} colors={colors} mode={mode} reduceMotion={reduceMotion} calm={calm} labels={labels} glow={glow}
      swipe={swipe} onSwipeDay={onSwipeDay} onPeak={onPeak} onFail={fail} />
  </LaunchCatch>;
  return <SwipeDays sel={view.sel} swipe={swipe} reduceMotion={reduceMotion} onSwipeDay={onSwipeDay}>
    <RidgeHero view={view} width={width} colors={colors} mode={mode} reduceMotion={reduceMotion} calm={calm} labels={labels} glow={glow} onPeak={onPeak} />
  </SwipeDays>;
}
