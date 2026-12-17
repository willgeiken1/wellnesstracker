import { Component, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/auth/provider';
import { currentRun, WALK_SETTLE_MS, type LaunchGuard, type WalkStore } from './walk-guard';

/** Catches anything a guarded map throws while it renders or in its effects. */
export class LaunchCatch extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const memoryMarks = new Map<string, unknown>();
const memoryStore: WalkStore = { localGet: <T,>(k: string) => memoryMarks.get(k) as T, localSave: (k, v) => { memoryMarks.set(k, v); } };
/** Test hooks: forget, or read, the marks kept in memory where the app's local settings aren't there. */
export function resetMemoryMarks() { memoryMarks.clear(); }
export function memoryMark(key: string) { return memoryMarks.get(key); }
function useGuardStore(): WalkStore { try { return useAuth().repository ?? memoryStore; } catch { return memoryStore; } }

/**
 * Whether a guarded map draws on this launch (walk-guard.ts), and how it reports an error. It mounts only once its mark is kept:
 * Skia builds shaders while the map renders, so a launch that stops there has already left the mark for the next one. Decided
 * before the first paint, so Home shows nothing else on the way. `can` is false where the map can't draw at all (no Skia).
 */
export function useLaunchGuard(guard: LaunchGuard, can: boolean): { on: boolean; decided: boolean; fail: () => void } {
  const store = useGuardStore();
  const [run] = useState(currentRun);
  const [state, setState] = useState({ on: false, decided: false });
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the map may draw only after its mark is kept.
    setState({ on: can && guard.start(store, run), decided: true });
  }, [guard, can, store, run]);
  const { on } = state;
  useEffect(() => {
    if (!on) return;
    // A map that has run a while, or that the person leaves the app with, started fine.
    const settle = () => guard.settled(store, run);
    const timer = setTimeout(settle, WALK_SETTLE_MS);
    const sub = AppState.addEventListener('change', s => { if (s === 'background') settle(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [guard, on, store, run]);
  const fail = useCallback(() => { guard.failed(store, run); setState({ on: false, decided: true }); }, [guard, store, run]);
  return { on, decided: state.decided, fail };
}
