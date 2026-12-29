import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import type { Repository } from '@/data/repository';
import { LEFT_OPEN_AFTER_MS, WorkoutStore } from '@/data/workout/store';
import { launchEnd } from '../onboarding/launch';
import { isCovered, subscribeCovered } from '../privacy-lock/covered';
import { askAboutLeftOpen } from './left-open';
import { loggerOnTop, loggerOpen } from './logger/on-screen';
import { trainingNav } from './nav';

let launchedAt = Date.now();
/** Test hook: start as if Insight had just opened. */
export function resetLeftOpenForTests() { launchedAt = Date.now(); }

/** When Insight last asked about a workout, so coming straight back to the app doesn't ask again. */
const askedKey = (sessionId: string) => `leftOpenAsked:${sessionId}`;
/** A beat after the app comes to the front, so the sheet rises over a page that is drawn, not over the app opening. */
const SETTLE_MS = 400;
/** Setting up, signing in and importing come first; the question waits for them. */
const BUSY = /^\/(?:onboarding|sign-in|auth|import|paywall)(?:\/|$)/;

let ask: (() => boolean) | null = null;
/** Asks about the workout left open now (its tile's Finish up). False when there is none. */
export const askLeftOpen = () => ask?.() ?? false;

/**
 * Asks about a workout that was left open when Insight opens, and when it comes back to the front if it hasn't asked for a
 * while (Mockup v45). Mounted once at the app's root. It waits for the launch cover and for Face ID, and never asks while
 * another workout is going or in Look around first. While a sync runs (`syncing`) it leaves another phone's workout for
 * when that is done: its sets may not be down yet, or that phone may have ended it. The first sync after opening then asks.
 */
export function LeftOpenPrompt({ repository, access, syncing = false }: { repository: Repository | null | undefined; access: boolean; syncing?: boolean }) {
  const path = usePathname(), reduced = useReducedMotion(), busy = BUSY.test(path);
  const at = useRef(path);
  const sync = useRef(syncing), due = useRef(true), again = useRef<(() => void) | null>(null);
  useEffect(() => { at.current = path; }, [path]);
  useEffect(() => {
    if (!repository || !access) return;
    const now = () => askAboutLeftOpen(repository, {
      resume: id => { if (!loggerOpen(id)) trainingNav.logger(); },
      ended: id => {
        if (!loggerOpen(id)) return;
        // Its logger has nothing to show now. With a sheet or a page over it, both go.
        if (at.current === '/workout' && loggerOnTop(id) && router.canGoBack()) router.back(); else router.dismissTo('/workouts');
      },
    });
    ask = now;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (AppState.currentState !== 'active' || isCovered()) return;
      const store = new WorkoutStore(repository), left = store.active() ? undefined : store.leftOpen();
      if (!left || (sync.current && left.device_id !== repository.device)) return;
      const asked = repository.localGet<number>(askedKey(left.id));
      if (asked !== undefined && asked >= launchedAt && Date.now() - asked < LEFT_OPEN_AFTER_MS) return;
      // Saving it also redraws every screen, so none still shows the workout as going.
      repository.localSave(askedKey(left.id), Date.now());
      now();
    };
    const soon = () => {
      clearTimeout(timer);
      if (!busy) timer = setTimeout(check, Math.max(SETTLE_MS, launchedAt + launchEnd(reduced) + SETTLE_MS - Date.now()));
    };
    soon();
    again.current = soon; due.current = true;
    const app = AppState.addEventListener('change', s => { if (s === 'active') { due.current = true; soon(); } });
    const cover = subscribeCovered(() => { if (!isCovered()) soon(); });
    return () => { clearTimeout(timer); app.remove(); cover(); again.current = null; if (ask === now) ask = null; };
  }, [repository, access, busy, reduced]);
  useEffect(() => {
    const done = sync.current && !syncing;
    sync.current = syncing;
    // Only the first one after opening: a sync while Insight is in use never puts a question over what is being done.
    if (done && due.current) { due.current = false; again.current?.(); }
  }, [syncing]);
  return null;
}
