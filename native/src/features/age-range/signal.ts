import { Platform } from 'react-native';
import { openLocalDatabase } from '../../data/database';

/*
 * The age signal: on a first open, Insight asks iOS for the person's age range where a law in their region requires apps
 * to ask (California from January 1, 2027, Civil Code 1798.501). Apple decides who that covers
 * (isEligibleForAgeFeatures), so nobody else sees a prompt and nothing is asked on an iPhone that can't tell.
 *
 * Only one gate is asked for, 13, the youngest age Insight is for, and only whether the answer is under it is kept: on
 * this phone, outside any account. The range itself is dropped here. It is never synced, exported, logged or sent to
 * Sentry or PostHog, and nothing else in the app reads it.
 */

/** Insight's minimum age, as in the terms. */
export const MINIMUM_AGE = 13;
/** Apple's check for whether a law applies exists from iOS 26.2. Older versions are never asked: expo-age-range answers
 * "18 or over" there without asking anyone, which is not a signal. */
const FIRST_IOS = [26, 2] as const;
/** Kept in the phone's own space beside the crash-report switch, never in an account. */
export const AGE_SIGNAL_KEY = 'ageSignal';

/** `under` and `over` the minimum age; `unclear` when the range spans it; `declined` when the person chose not to share. */
export type AgeSignal = 'under' | 'over' | 'unclear' | 'declined';
export interface AgeRange { lowerBound: number | null; upperBound: number | null }
export interface AgeRangeModule {
  isEligibleForAgeFeaturesAsync(): Promise<boolean | null>;
  requestAgeRangeAsync(options: { threshold1: number }): Promise<AgeRange>;
}

export function canAsk(os: string = Platform.OS, version: string | number = Platform.Version): boolean {
  if (os !== 'ios') return false;
  const [major = 0, minor = 0] = String(version).split('.').map(Number);
  return major > FIRST_IOS[0] || (major === FIRST_IOS[0] && minor >= FIRST_IOS[1]);
}

/** What a range says about the minimum age. Never a guess: some regions set their own brackets, so the range can be
 * wider than the gate asked for ("under 18", say), and that doesn't settle it. */
export function readRange({ lowerBound, upperBound }: AgeRange): AgeSignal {
  if (typeof lowerBound === 'number' && lowerBound >= MINIMUM_AGE) return 'over';
  // Apple's ranges end at the last age in them (12); an end written as the gate itself (13) means the same.
  if (typeof upperBound === 'number' && upperBound <= MINIMUM_AGE) return 'under';
  return 'unclear';
}

/** Loaded on first use, so a build without the native part runs on without it. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = (): AgeRangeModule => require('expo-age-range') as AgeRangeModule;

/** Asks iOS once. Null when no law asks for it, or iOS couldn't answer (not signed in to Apple, say): tried again on the
 * next open. */
export async function askForSignal(getModule: () => AgeRangeModule = load): Promise<AgeSignal | null> {
  try {
    const api = getModule();
    if (await api.isEligibleForAgeFeaturesAsync() !== true) return null;
    return readRange(await api.requestAgeRangeAsync({ threshold1: MINIMUM_AGE }));
  } catch (error) {
    return (error as { code?: unknown } | null)?.code === 'ERR_AGE_RANGE_USER_DECLINED' ? 'declined' : null;
  }
}

/** The signal for this open: the one kept, or a new one. An "under" is asked again each time, because a birthday or a
 * corrected age has to let the person in; until a new answer comes it still holds. Never throws. */
export async function currentSignal(getModule?: () => AgeRangeModule): Promise<AgeSignal | null> {
  if (!canAsk()) return null;
  try {
    const device = (await openLocalDatabase()).forOwner('device');
    const kept = device.localGet<AgeSignal>(AGE_SIGNAL_KEY) ?? null;
    if (kept && kept !== 'under') return kept;
    const fresh = await askForSignal(getModule);
    if (fresh && fresh !== kept) device.localSave(AGE_SIGNAL_KEY, fresh);
    return fresh ?? kept;
  } catch { return null; }
}
