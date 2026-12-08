import type { TileLiveLabel } from '@/features/tiles/types';
import { t } from '@/i18n/en';
import { trainingNav } from '../nav';

/**
 * What the session tile says and does as one VoiceOver button. The tile shows either the workout going now or the
 * Today card, so its catalogue words ("Workout in progress. Resume workout") are wrong half the time: the tile on the
 * page reports what it shows, and a tap (or VoiceOver's activate) does what its own primary button does.
 */
let said = '', named = '', act: (() => void) | null = null;
const heard = new Set<() => void>();

export const sessionTileLabel: TileLiveLabel = {
  subscribe: f => { heard.add(f); return () => { heard.delete(f); }; },
  get: () => said || t('trainingResumeWorkout'),
  whole: true,
  action: () => named || t('trainingResumeWorkout'),
};

/** The tile on the page reports its words, its primary button's name and what that button does. */
export function setSession(label: string, action: string, run: () => void) {
  act = run;
  if (label === said && action === named) return;
  said = label; named = action;
  heard.forEach(f => f());
}

/** A tap on the session tile: the shown card's primary action, or the logger before any card has reported. */
export function openSession() {
  if (act) act(); else trainingNav.logger();
}
