import { implementTileFeed } from '../../tiles/registry';
import { useTileRepository } from '../../tiles/use-tiles';
import { useProgress } from '../use-progress';

/* A Progress tile placed on another tab (Home's or Training's) reads the data the Progress tab works out. While such a
   tile is on a page, the page mounts this, which works Progress out and shares it with the tiles, as the tab does. */
function Live() { useProgress(); return null; }
/** Keeps Progress's data live on a page showing one of its tiles (nothing outside an account). */
export function ProgressTileFeed() { return useTileRepository() ? <Live /> : null; }
implementTileFeed('progress', ProgressTileFeed);
