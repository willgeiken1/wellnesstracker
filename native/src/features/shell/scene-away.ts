import { createContext, useContext, useState, useSyncExternalStore } from 'react';

/**
 * True inside a tab page that is resting: another tab is open and the page has been fully covered. Every tab rests rather
 * than being hidden (tab-scene.tsx), so its views, canvases and tiles stay built on the phone; while it rests, the stores read
 * through `useAwayStore` hold still, so a save made on another tab does not redraw it, and its clocks stop ticking.
 */
export const SceneAway = createContext(false);
export const useSceneAway = () => useContext(SceneAway);

const STILL = () => () => {};

/**
 * `useSyncExternalStore` that holds still while its page rests: no listener, and the value the page last showed. When the page
 * opens again it listens again, reads the store once and redraws only if the store changed while the page was away.
 */
export function useAwayStore<T>(subscribe: (listener: () => void) => () => void, getSnapshot: () => T, getServerSnapshot: () => T = getSnapshot): T {
  const away = useSceneAway();
  // What the page showed when it began to rest; let go when it opens again.
  const [held, setHeld] = useState<{ value: T } | null>(null);
  const still = away ? held : null;
  const read = still ? () => still.value : null;
  const value = useSyncExternalStore(still ? STILL : subscribe, read ?? getSnapshot, read ?? getServerSnapshot);
  if (away && !held) setHeld({ value });
  if (!away && held) setHeld(null);
  return value;
}
