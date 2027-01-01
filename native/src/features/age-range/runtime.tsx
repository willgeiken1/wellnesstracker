import { useEffect, useRef } from 'react';
import { router } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { useAuth } from '@/auth/provider';
import { launchEnd } from '@/features/onboarding/launch';
import { useBlockSetup } from '@/features/onboarding/screen';
import { currentSignal } from './signal';

/** Lets the opening animation finish first, so Apple's sheet never lands on top of it. */
const AFTER_LAUNCH_MS = 400;

/** Asks for the age signal once the app is open (signal.ts). Renders nothing and holds nothing up: every screen is live
 * before, during and after it. An "under 13" answer does what typing an age under 13 in setup does: setup stops on the
 * page Insight already has for it and no account can be made. Someone already set up on this phone is left alone. */
export function AgeSignalRuntime() {
  const auth = useAuth(), blockSetup = useBlockSetup(), reduced = useReducedMotion();
  const outside = !auth.session && !auth.demo && auth.guest !== true;
  const latest = useRef({ blockSetup, outside });
  useEffect(() => { latest.current = { blockSetup, outside }; });
  // The phone-only build has no accounts and no permission from Apple to ask.
  const phoneOnly = auth.phoneOnly === true;
  useEffect(() => {
    if (phoneOnly) return;
    let active = true;
    const timer = setTimeout(() => {
      void currentSignal().then(signal => {
        if (!active || signal !== 'under') return;
        latest.current.blockSetup();
        // On Welcome, show the page at once rather than after they have picked a way in.
        if (latest.current.outside) router.replace('/onboarding');
      });
    }, launchEnd(reduced) + AFTER_LAUNCH_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [phoneOnly, reduced]);
  return null;
}
