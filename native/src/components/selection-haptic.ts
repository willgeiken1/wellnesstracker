import { useCallback } from 'react';
import { AppState } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/auth/provider';
import type { Repository } from '@/data/repository';

/** The repository when the app has one, or null (a screen drawn outside the app's providers, as in a test). */
function useOptionalRepository(): Repository | null {
  try { return useAuth().repository ?? null; } catch { return null; }
}

/** The one light tick the whole app uses. It follows the Haptics switch in Settings, stays quiet while the
 * app is in the background, and never throws. */
export function selectionTick(repository: Repository | null) {
  if (!repository || repository.localGet<boolean>('haptics') === false || AppState.currentState !== 'active') return;
  void Haptics.selectionAsync().catch(() => {});
}

/** A light bump when something is picked up to be moved, like a row lifted to reorder. Same rules as `selectionTick`. */
export function liftTick(repository: Repository | null) {
  if (!repository || repository.localGet<boolean>('haptics') === false || AppState.currentState !== 'active') return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** A light bump when a row is lifted to be dragged. */
export function useLiftHaptic() {
  const repository = useOptionalRepository();
  return useCallback(() => liftTick(repository), [repository]);
}

/** A light tick when a choice changes, like a tab or a segment. */
export function useSelectionHaptic() {
  const repository = useOptionalRepository();
  return useCallback(() => selectionTick(repository), [repository]);
}
