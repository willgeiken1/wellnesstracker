import type { Repository } from '@/data/repository';
import { localDay } from '@/core/workout/rules';
import { WorkoutStore } from '@/data/workout/store';
import { t } from '@/i18n/en';
import { clockMs } from '../settings/clock';
import { loadSettingsPrefs } from '../settings/prefs-model';
import { showToast } from '../shell/toast';
import { actionSheet, type SheetAction } from './action-sheet';
import { discardSession } from './logger/model';
import { dayLabel, TrainingData } from './training-data';
import { tr, trCount } from './tr';

/** The first sheet has to be gone before iOS shows the next one. */
const NEXT_SHEET_MS = 280;

export interface LeftOpenNav {
  /** Keep going was chosen: open the workout. */
  resume: (sessionId: string) => void;
  /** It was finished or discarded: leave its screen, if it is open. */
  ended: (sessionId: string) => void;
}

/**
 * Asks what to do with a workout that was left open (Mockup v45 `askLeftOpen`): finish it at its last set, keep going, or
 * discard it, which asks once more. Not now changes nothing. False when no workout was left open, so nothing was asked.
 */
export function askAboutLeftOpen(repo: Repository, nav: LeftOpenNav, now = Date.now()): boolean {
  const left = new TrainingData(repo, now, t('workoutName')).leftOpen();
  if (!left) return false;
  const store = new WorkoutStore(repo), { id, name } = left, unit = loadSettingsPrefs(repo).units.clock;
  const day = dayLabel(left.day), time = clockMs(left.startedAt, unit);
  // Warm-ups and one-side sets count as logged here, though the tile's "8 of 18" leaves them out.
  const sets = store.entries(id).flatMap(e => store.skipped(e.id) ? [] : store.drafts(e.id)).filter(d => !!d.setId || !!d.half).length;
  /** Runs what was chosen, unless the workout was ended or carried on (here or on another phone) while the sheet was up. */
  const act = (run: () => void) => () => {
    if (!store.wasLeftOpen(id)) return;
    try { run(); } catch { showToast(t('trainingSaveError'), { color: 'warning' }); }
  };
  const actions: SheetAction[] = [
    { label: t('leftOpenKeep'), run: act(() => { store.keepGoing(id); nav.resume(id); }) },
    { label: t('trainingDiscardWorkout'), destructive: true, run: () => { setTimeout(() => actionSheet({
      title: t('trainingDiscardTitle'), message: t('trainingDiscardBody'), cancel: t('leftOpenKeepIt'),
      actions: [{ label: t('trainingDiscardWorkout'), destructive: true, run: act(() => { discardSession(store, id); nav.ended(id); showToast(t('trainingDiscarded'), { color: 'training' }); }) }],
    }), NEXT_SHEET_MS); } },
  ];
  if (left.lastAt !== null) actions.unshift({ label: t('leftOpenFinish'), run: act(() => {
    store.finishAtLastSet(id); nav.ended(id); showToast(tr('leftOpenSaved', { name, day, min: left.min }), { color: 'training' });
  }) });
  // A last set after midnight, or on another day, says which day it was.
  const last = left.lastAt === null ? '' : `${clockMs(left.lastAt, unit)}${localDay(new Date(left.lastAt)) === left.day ? '' : `, ${dayLabel(localDay(new Date(left.lastAt)))}`}`;
  actionSheet({ title: tr('leftOpenTitle', { name }), cancel: t('leftOpenNotNow'), actions,
    message: left.lastAt === null ? tr('leftOpenBodyNone', { day, time }) : trCount('leftOpenBody', sets, { day, time, last }) });
  return true;
}
