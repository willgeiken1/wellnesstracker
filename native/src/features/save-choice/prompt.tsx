import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import type { Repository } from '@/data/repository';
import { WorkoutStore } from '@/data/workout/store';
import { launchEnd } from '../onboarding/launch';
import { isCovered, subscribeCovered } from '../privacy-lock/covered';

/** When Insight last showed the question, so closing it without an answer isn't met with it again every time. */
export const SAVE_ASKED_KEY = 'saveChoiceAsked';
const AGAIN_MS = 7 * 86_400_000;
const SETTLE_MS = 900;
/** It only rises over a tab, never over a sheet, a form or a workout. */
const TAB = /^\/(?:|workouts|food|progress|routines)$/;

let launchedAt = Date.now();
/** Test hook: start as if Insight had just opened. */
export function resetSavePromptForTests() { launchedAt = Date.now(); }

/**
 * Shows Save these to your account? when Insight opens or comes back to the front, once a sync has said what the account
 * holds (`pulled`). At most once a week without an answer, and never again after one: Settings › Account and sync has it.
 * A workout going, or one left open (which has its own question), goes first.
 */
export function SaveChoicePrompt({ repository, pulled }: { repository: Repository | null | undefined; pulled: boolean }) {
  const path = usePathname(), reduced = useReducedMotion(), due = useRef(true), at = useRef(path);
  useEffect(() => { at.current = path; }, [path]);
  useEffect(() => {
    if (!repository || !pulled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (!due.current || AppState.currentState !== 'active' || isCovered()) return;
      // One look each time Insight opens: whatever is in the way now, the question waits for the next time.
      due.current = false;
      if (!TAB.test(at.current) || repository.routineSync?.().state !== 'ask') return;
      const asked = repository.localGet<number>(SAVE_ASKED_KEY), workout = new WorkoutStore(repository);
      if ((asked !== undefined && Date.now() - asked < AGAIN_MS) || workout.active() || workout.leftOpen()) return;
      repository.localSave(SAVE_ASKED_KEY, Date.now());
      router.push('/save-choice' as never);
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(check, Math.max(SETTLE_MS, launchedAt + launchEnd(reduced) + SETTLE_MS - Date.now())); };
    soon();
    const app = AppState.addEventListener('change', s => { if (s === 'active') { due.current = true; soon(); } });
    const cover = subscribeCovered(() => { if (!isCovered()) soon(); });
    return () => { clearTimeout(timer); app.remove(); cover(); };
  }, [repository, pulled, reduced]);
  return null;
}
