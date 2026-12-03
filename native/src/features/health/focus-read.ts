import { useRef } from 'react';

/** A read this recent still stands when its screen comes back to the front. */
export const FRESH_MS = 60_000;
/** An older read waits this long when its screen comes back, so it starts once the tab has opened (a 40 ms wait and a 180 ms
 * fade, then a few frames to spare) rather than in the middle of it. */
export const SETTLE_MS = 400;

/**
 * When a screen's health reads run. The first read runs at once. Coming back to the front, the screen keeps a read less
 * than a minute old (for the same sources and days) and reads again after the tab has opened when it is older, so a quick
 * look at another tab costs nothing and the reads never compete with the tab's fade. The app coming back to the front
 * always reads at once: that is when Apple Health and Oura most likely have something new.
 */
export function useFocusRead() {
  const last = useRef<{ key: unknown[]; at: number } | null>(null);
  return {
    /** Call when a read starts, with what it reads (sources, days). */
    mark(key: unknown[]) { last.current = { key, at: Date.now() }; },
    /** Runs `load` as this arrival needs; gives back a cancel for the effect's cleanup. */
    arrive(key: unknown[], load: () => void): () => void {
      const prev = last.current;
      const same = !!prev && prev.key.length === key.length && prev.key.every((k, i) => Object.is(k, key[i]));
      if (!same) { load(); return () => {}; }
      if (Date.now() - prev.at < FRESH_MS) return () => {};
      const timer = setTimeout(load, SETTLE_MS);
      return () => clearTimeout(timer);
    },
  };
}

/** Keeps the old answer when a new one says the same, so screens that work things out from it do not redo that work. */
export function same<T>(prev: T, next: T): T {
  if (prev === next) return prev;
  try { return JSON.stringify(prev) === JSON.stringify(next) ? prev : next; } catch { return next; }
}
