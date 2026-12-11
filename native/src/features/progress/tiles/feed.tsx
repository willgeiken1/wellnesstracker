import { useEffect } from 'react';
import { implementTileFeed, type TileFeedProps } from '../../tiles/registry';
import { useTileRepository } from '../../tiles/use-tiles';
import { weekReport } from '../model';
import { usePageRange, useProgressData } from '../store';
import { useProgress } from '../use-progress';

/** What the Progress tiles' headers read (the page's range, the last body-fat and measurement days, the weekly report's
 * days, the number of photos), as one string: it changes when a header may have. The Progress tab hands it to its grid. */
export function useProgressHeadKey() {
  const d = useProgressData(), range = usePageRange(), R = weekReport(d);
  return [range, d.today, d.bodyFat.at(-1)?.day ?? '', d.measures.at(-1)?.day ?? '', d.photos.length, R.from, R.to].join('|');
}

/* A Progress tile placed on another tab (Home's or Training's) reads the data the Progress tab works out. While such a
   tile is on a page, the page mounts this, which works Progress out and shares it with the tiles, as the tab does, and
   has the tile's header worked out again when what it reads changes. */
function Live({ refresh }: TileFeedProps) {
  useProgress();
  const key = useProgressHeadKey();
  useEffect(() => { refresh?.(key); }, [key, refresh]);
  return null;
}
/** Keeps Progress's data live on a page showing one of its tiles (nothing outside an account). */
export function ProgressTileFeed({ refresh }: TileFeedProps) { return useTileRepository() ? <Live refresh={refresh} /> : null; }
implementTileFeed('progress', ProgressTileFeed);
