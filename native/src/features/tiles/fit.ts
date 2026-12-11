import { useSyncExternalStore } from 'react';
import type { TileDef, TilePageId, TileSize } from './types';

/**
 * Heights of the tiles that size to what they show (TileDef.fit), as each last measured on the page: the frame draws at
 * it, and the grid lays the tiles out with it. A tile drawn small in the tray or the tile editor measures for itself and
 * leaves these alone.
 */
// Replaced, never changed in place, so a reader holding the map sees one moment and the grid recomputes when it changes.
let heights: ReadonlyMap<string, number> = new Map();
const listeners = new Set<() => void>();
const key = (page: TilePageId, id: string, size: TileSize) => `${page}:${id}:${size}`;

export const tileFit = {
  get: (page: TilePageId, id: string, size: TileSize): number | undefined => heights.get(key(page, id, size)),
  /** Half a point either way is the same height, so a tile settling by a fraction does not move the page. */
  set(page: TilePageId, id: string, size: TileSize, h: number) {
    const k = key(page, id, size), was = heights.get(k);
    if (was != null && Math.abs(was - h) < 0.5) return;
    heights = new Map(heights).set(k, h);
    listeners.forEach(f => f());
  },
  subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
  /** Every measured height at this moment, keyed page:id:size. */
  all: () => heights,
  key,
  /** Tests start from nothing measured. */
  reset() { heights = new Map(); listeners.forEach(f => f()); },
};

/** Whether a tile at this size takes its height from what it shows. Only full-width sizes do, so the two columns stay even. */
export const fits = (def: Pick<TileDef, 'fit'> | undefined, size: TileSize) => size !== 'S' && !!def?.fit?.includes(size);

/** The measured heights, read again whenever one changes. */
export const useTileFits = () => useSyncExternalStore(tileFit.subscribe, tileFit.all, tileFit.all);
