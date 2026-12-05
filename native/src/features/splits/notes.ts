import type { Repository } from '@/data/repository';
import { SplitStore } from './store';

/*
 * A workout's split notes (Split Editor mockup, final, the logger's `.strip`): an exercise added or swapped mid-workout in
 * a split day is for today only, and its card offers to keep it in the day. Kept on this phone with the workout, by entry.
 */

export interface SplitNote { kind: 'add' | 'swap'; /** The exercise it replaced, for a swap. */ from?: string; choice: 'today' | 'split' }
const key = (sessionId: string) => `splitNote:${sessionId}`;

export function splitNotes(repo: Repository, sessionId: string): Record<string, SplitNote> {
  return repo.localGet<Record<string, SplitNote>>(key(sessionId)) ?? {};
}
function save(repo: Repository, sessionId: string, notes: Record<string, SplitNote>) {
  repo.localSave(key(sessionId), Object.keys(notes).length ? notes : null);
}

/** The split day a workout came from, if it is a day of the split in use. */
export function splitDayOf(repo: Repository, sessionId: string): { routineId: string; name: string } | null {
  const routineId = repo.get('sessions', sessionId)?.data.routine_id;
  if (typeof routineId !== 'string' || !routineId) return null;
  const store = new SplitStore(repo), def = store.def();
  if (!def?.days.some(d => d.routineId === routineId && !d.rest)) return null;
  return { routineId, name: store.dayName(routineId) };
}

/** Note an exercise added to a split day's workout, for today only. */
export function noteAdd(repo: Repository, sessionId: string, entryId: string) {
  if (!splitDayOf(repo, sessionId)) return;
  save(repo, sessionId, { ...splitNotes(repo, sessionId), [entryId]: { kind: 'add', choice: 'today' } });
}

/**
 * Note a swap in a split day's workout, for today only. A swap of an exercise that was itself added or swapped today
 * carries its note on, and a change it had made to the day is put back first, so the day only changes on the new choice.
 */
export function noteSwap(repo: Repository, sessionId: string, oldEntryId: string, newEntryId: string, from: string) {
  const day = splitDayOf(repo, sessionId);
  if (!day) return;
  const notes = splitNotes(repo, sessionId), old = notes[oldEntryId];
  if (old?.choice === 'split') undoChoice(repo, day.routineId, old, String(repo.get('entries', oldEntryId)?.data.exercise ?? ''), from);
  delete notes[oldEntryId];
  notes[newEntryId] = old?.kind === 'add' ? { kind: 'add', choice: 'today' } : { kind: 'swap', from: old?.from ?? from, choice: 'today' };
  save(repo, sessionId, notes);
}

/** Forget a removed exercise's note. */
export function dropNote(repo: Repository, sessionId: string, entryId: string) {
  const notes = splitNotes(repo, sessionId);
  if (!notes[entryId]) return;
  delete notes[entryId];
  save(repo, sessionId, notes);
}

/** Put a split change back: an added exercise out of the day, a swapped one back to what it was. */
function undoChoice(repo: Repository, routineId: string, note: SplitNote, name: string, fallbackFrom: string) {
  const store = new SplitStore(repo), rows = store.rowsOf(routineId), at = rows.findIndex(r => r.exercise === name);
  if (at < 0) return;
  if (note.kind === 'add') store.removeExercise(routineId, at);
  else store.swapExercise(routineId, at, note.from ?? fallbackFrom);
}

/** Today only, or keep it in the split day: adds it to the day, or makes the swap there too. */
export function chooseNote(repo: Repository, sessionId: string, entryId: string, choice: 'today' | 'split') {
  const day = splitDayOf(repo, sessionId), notes = splitNotes(repo, sessionId), note = notes[entryId];
  const name = String(repo.get('entries', entryId)?.data.exercise ?? '');
  if (!day || !note || note.choice === choice || !name) return;
  const store = new SplitStore(repo);
  repo.atomic(() => {
    if (choice === 'today') undoChoice(repo, day.routineId, note, name, note.from ?? '');
    else if (note.kind === 'add') store.addExercises(day.routineId, [name]);
    else {
      const rows = store.rowsOf(day.routineId), at = rows.findIndex(r => r.exercise === note.from);
      if (at >= 0) store.swapExercise(day.routineId, at, name);
      else store.addExercises(day.routineId, [name]);
    }
    save(repo, sessionId, { ...notes, [entryId]: { ...note, choice } });
  });
}
