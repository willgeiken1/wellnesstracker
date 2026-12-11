import { useSyncExternalStore } from 'react';
import { t } from '@/i18n/en';
import { fill } from '@/features/tiles/ui';
import { showsWeightOrEnergy } from '@/features/tiles/look';
import { splitTileId } from '@/features/tiles/registry';
import type { TileCover, TileOptionValues } from '@/features/tiles/types';
import { homeTileState, subscribeHomeTileState } from './tiles/state';

/*
 * Hide numbers (Settings, Privacy and security; pages/home.js "MASKED"): while it is on, the Home tiles that show weight or
 * energy sit under a cover of dots and the hero's food energy reads as dots. One tap on a cover, or on the hero's food value,
 * shows Home's numbers until Home is left; coming back covers them again. The setting itself rides on Home's tile state, so
 * a tile never draws its figures before Home knows whether to hide them.
 */
/** Home tiles whose figures are body weight or energy: weight, body fat, calories eaten, active energy, training volume, Log a
 * meal, Weigh in, Goal date, Next while it shows the day's food (it shows sets during a workout), Pinned numbers while
 * Weight or Calories left is one of its numbers, and Week vs last while its number is Calories. */
export const HIDDEN_TILES: ReadonlySet<string> = new Set(['weight', 'bodyFat', 'calories', 'active', 'volume', 'logMeal', 'next', 'weighin', 'eta', 'pinned', 'compare']);
/** Pinned numbers' numbers that are weight or energy, and the list a new Pinned numbers tile starts with. */
const PINNED_COVERED = ['weight', 'left'];
const PINNED_DEFAULT = 'steps,left,protein,sleep';
const pinnedShowsNumbers = (options?: TileOptionValues) =>
  (options?.pick || PINNED_DEFAULT).split(',').some(x => PINNED_COVERED.includes(x));
/** Week vs last's numbers that are energy (catalog/home.ts METRIC); a new one starts on Steps. */
const compareShowsNumbers = (options?: TileOptionValues) => options?.metric === 'cal';
/** Whether a tile shows weight or energy figures now. A tile from another tab on Home ('progress:weight', 'food:cal') does
 * when it shows weight or energy on its own tab. */
export function showsNumbers(id: string, options?: TileOptionValues): boolean {
  if (splitTileId(id)) return showsWeightOrEnergy(id);
  if (!HIDDEN_TILES.has(id)) return false;
  if (id === 'pinned') return pinnedShowsNumbers(options);
  if (id === 'compare') return compareShowsNumbers(options);
  return id !== 'next' || !homeTileState()?.data.next.activeWorkout;
}

let revealed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

/** Shows Home's numbers until Home is left. */
export function revealNumbers() { if (revealed) return; revealed = true; emit(); }
/** Covers them again: on leaving Home, and when the setting changes. */
export function coverNumbers() { if (!revealed) return; revealed = false; emit(); }
/** Whether Home's weight and energy figures are covered now. */
export const numbersHidden = () => !!homeTileState()?.hide && !revealed;
export function subscribeNumbers(listener: () => void) {
  listeners.add(listener);
  const off = subscribeHomeTileState(listener);
  return () => { listeners.delete(listener); off(); };
}
export const useNumbersHidden = () => useSyncExternalStore(subscribeNumbers, numbersHidden, numbersHidden);

/** Whether this tile's figures are covered now. `options` are the tile's own (Pinned numbers and Week vs last are covered only while they show weight or energy). */
export const tileCovered = (id: string, options?: TileOptionValues) => numbersHidden() && showsNumbers(id, options);
export const useTileCovered = (id: string, options?: TileOptionValues) =>
  useSyncExternalStore(subscribeNumbers, () => tileCovered(id, options), () => tileCovered(id, options));

/** What the tile grid uses for a covered tile: VoiceOver says it is hidden, and a tap shows the numbers instead of opening it. */
export const numbersCover = (id: string): TileCover => ({
  subscribe: subscribeNumbers, covered: options => tileCovered(id, options), reveal: revealNumbers,
  label: title => fill(t('homeNumbersHidden'), { title }),
});
