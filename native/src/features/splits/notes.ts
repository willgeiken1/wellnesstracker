import type { Repository } from '@/data/repository';
import type { TemplateExercise } from '@/data/workout/store';
import { SplitStore } from './store';

/*
 * A workout's split notes (Split Editor mockup, final, the logger's `.strip`): an exercise added or swapped mid-workout in
 * a split day is for today only, and its card offers to keep it in the day. Kept on this phone with the workout, by entry.
 */

/**
 * What keeping it in the day changed, so Today only puts back exactly that: an exercise added to the day (it wasn't
 * there), or a row swapped (the row as it was, with its own sets and reps). Nothing, when the day already had it.
 */
export type SplitKept = ({ op: 'add'; name: string } | { op: 'swap'; name: string; row: TemplateExercise } | { op: 'none' }) & {
  /** The day's row the workout's exercise was linked to before keeping (what one side at a time is saved on). */
  link?: string | null;
};
export interface SplitNote {
  kind: 'add' | 'swap'; /** The exercise it replaced, for a swap. */ from?: string; choice: 'today' | 'split'; kept?: SplitKept;
  /** Closed with its ×: kept for today only, and the strip stays out of the way for the rest of the workout. */
  dismissed?: true;
}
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
  if (old?.choice === 'split') {
    undoKept(repo, day.routineId, old.kept);
    unlink(repo, day.routineId, newEntryId, old.kept);
  }
  delete notes[oldEntryId];
  notes[newEntryId] = old?.kind === 'add' ? { kind: 'add', choice: 'today' } : { kind: 'swap', from: old?.from ?? from, choice: 'today' };
  save(repo, sessionId, notes);
}

/** Forget a removed exercise's note. Returns a function that puts it back, for the removal's Undo. A change already
 * kept in the day stays there: taking it out of today's workout isn't taking it out of the plan. */
export function dropNote(repo: Repository, sessionId: string, entryId: string): () => void {
  const notes = splitNotes(repo, sessionId), note = notes[entryId];
  if (!note) return () => {};
  delete notes[entryId];
  save(repo, sessionId, notes);
  return () => save(repo, sessionId, { ...splitNotes(repo, sessionId), [entryId]: note });
}

/** Put back what keeping it in the day changed: an added exercise out again, a swapped row as it was. */
function undoKept(repo: Repository, routineId: string, kept: SplitKept | undefined) {
  if (!kept || kept.op === 'none') return;
  const store = new SplitStore(repo), at = store.rowsOf(routineId).findIndex(r => r.exercise === kept.name);
  if (at < 0) return;
  if (kept.op === 'add') store.removeExercise(routineId, at);
  else store.restoreExercise(routineId, at, kept.row);
}

const linkKey = (entryId: string) => `routineExercise:${entryId}`;
/** Link the workout's exercise to the day's row it now is, so a setting made in the workout (one side at a time) is kept
 * on that row. */
function link(repo: Repository, routineId: string, entryId: string, name: string, fresh: boolean) {
  const row = new SplitStore(repo).rowsOf(routineId).find(r => r.exercise === name);
  if (!row?.id) return;
  repo.localSave(linkKey(entryId), row.id);
  // A row made just now by keeping takes the workout's one side at a time, so the next workout from the day starts the same.
  if (fresh && repo.localGet<boolean>(`unilateral:${entryId}`) === true) repo.localSave(`routineUnilateral:${row.id}`, true);
}
/** Put back the link from before keeping. With none recorded (an exercise added today), the day's row of the same
 * name if there is just one, as the workout would find it. */
function unlink(repo: Repository, routineId: string, entryId: string, kept: SplitKept | undefined) {
  if (!kept) return;
  if (kept.link !== undefined) { repo.localSave(linkKey(entryId), kept.link); return; }
  const name = String(repo.get('entries', entryId)?.data.exercise ?? '');
  const rows = new SplitStore(repo).rowsOf(routineId).filter(r => r.exercise === name);
  repo.localSave(linkKey(entryId), rows.length === 1 ? rows[0].id ?? null : null);
}

/** Today only, or keep it in the split day: adds it to the day, or makes the swap there too. */
export function chooseNote(repo: Repository, sessionId: string, entryId: string, choice: 'today' | 'split') {
  const day = splitDayOf(repo, sessionId), notes = splitNotes(repo, sessionId), note = notes[entryId];
  const name = String(repo.get('entries', entryId)?.data.exercise ?? '');
  if (!day || !note || note.choice === choice || !name) return;
  const store = new SplitStore(repo);
  repo.atomic(() => {
    if (choice === 'today') {
      undoKept(repo, day.routineId, note.kept);
      unlink(repo, day.routineId, entryId, note.kept);
      save(repo, sessionId, { ...notes, [entryId]: { kind: note.kind, ...(note.from ? { from: note.from } : {}), choice } });
      return;
    }
    const rows = store.rowsOf(day.routineId), at = note.kind === 'swap' ? rows.findIndex(r => r.exercise === note.from) : -1;
    const before = repo.localGet<string | null>(linkKey(entryId));
    let kept: SplitKept;
    if (rows.some(r => r.exercise === name)) kept = { op: 'none' };
    else if (at >= 0) { kept = { op: 'swap', name, row: rows[at] }; store.swapExercise(day.routineId, at, name); }
    else { kept = { op: 'add', name }; store.addExercises(day.routineId, [name]); }
    if (before !== undefined) kept.link = before;
    link(repo, day.routineId, entryId, name, kept.op !== 'none');
    save(repo, sessionId, { ...notes, [entryId]: { ...note, choice, kept } });
  });
}

/** Close a note's strip: the change stays for today only (nothing in the day changes) and the strip no longer shows. */
export function dismissNote(repo: Repository, sessionId: string, entryId: string) {
  const notes = splitNotes(repo, sessionId), note = notes[entryId];
  if (!note || note.choice !== 'today' || note.dismissed) return;
  save(repo, sessionId, { ...notes, [entryId]: { ...note, dismissed: true } });
}
