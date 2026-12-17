import { useCallback, useLayoutEffect, useState } from 'react';
import { AuroraHero, loadAuroraCanvas, type AuroraProps } from './aurora';
import { LaunchCatch, useLaunchGuard } from './launch-catch';
import { auroraGuard } from './walk-guard';

/**
 * Aurora on Home, with the same launch catch as Ridgeline's walk (walk-guard.ts, under its own mark): it mounts only once this
 * launch's mark is kept, a launch that stopped before Aurora settled opens on Ridgeline instead, and anything Aurora throws
 * switches Home to Ridgeline at once (`onFail`). Where Skia can't load (a check without a phone) Aurora shows its words alone.
 */
export function AuroraMap(p: AuroraProps) {
  const [can] = useState(() => !!loadAuroraCanvas());
  const { on, decided, fail } = useLaunchGuard(auroraGuard, can);
  const { onFail } = p;
  const failAll = useCallback(() => { fail(); onFail(); }, [fail, onFail]);
  // Off for this launch: Home shows Ridgeline before the first paint.
  useLayoutEffect(() => { if (decided && can && !on) onFail(); }, [decided, can, on, onFail]);
  if (!decided || (can && !on)) return null;
  return <LaunchCatch onError={failAll}><AuroraHero {...p} onFail={failAll} /></LaunchCatch>;
}
