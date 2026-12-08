import type { Repository } from '@/data/repository';
import type { ActiveSwapChoice, TemplateExercise, WorkoutStore } from '@/data/workout/store';
import { SplitStore } from './store';
import { eq } from './undo';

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
  /** The day's row keeping made (by id), so Today only takes back that row and no other, even with names alike. */
  rowId?: string;
  /** That row as keeping left it. Today only takes it back only while it still reads exactly so: anything changed on it
   * since (its sets, reps, range or superset) is a newer edit, which stays. */
  after?: TemplateExercise;
};
/** Why Today only left the day alone: a newer edit to the row, or a note saved before it held what the save left. */
export type UndoRefused = 'changed' | 'unproven';
export interface SplitNote {
  kind: 'add' | 'swap'; /** The exercise it replaced, for a swap. */ from?: string; choice: 'today' | 'split'; kept?: SplitKept;
  /** The day's row the swapped exercise came from (by id), so saving the swap changes that row, never another of the same name. */
  row?: string | null;
  /** That row as it read when the swap was made. Saving the swap changes it only while it still reads exactly so: a row
   * removed, made again or changed since (its sets, reps, range or superset) is a newer edit, and the save leaves the
   * day alone. */
  before?: TemplateExercise;
  /** Exercises added together share one strip: it names how many and saves them all at once. */
  batch?: string;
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

/** Note an exercise added to a split day's workout, for today only (several added at once share a `batch`). */
export function noteAdd(repo: Repository, sessionId: string, entryId: string, batch?: string) {
  if (!splitDayOf(repo, sessionId)) return;
  save(repo, sessionId, { ...splitNotes(repo, sessionId), [entryId]: { kind: 'add', choice: 'today', ...(batch ? { batch } : {}) } });
}

/** The entries whose notes go together: a batch added at once, or the one entry on its own. */
export function batchOf(notes: Record<string, SplitNote>, entryId: string): string[] {
  const b = notes[entryId]?.batch;
  return b ? Object.keys(notes).filter(k => notes[k].batch === b) : [entryId];
}

/** The day's row a workout's exercise came from: the one it is linked to, or the one row of its name (as the logger finds it). */
export function linkedRow(repo: Repository, entryId: string): string | null {
  const entry = repo.get('entries', entryId), routineId = repo.get('sessions', String(entry?.data.session_id ?? ''))?.data.routine_id;
  if (!entry || typeof routineId !== 'string') return null;
  const rows = new SplitStore(repo).rowsOf(routineId), linked = repo.localGet<string | null>(linkKey(entryId));
  if (linked !== undefined) return rows.some(r => r.id === linked) ? linked : null;
  const same = rows.filter(r => r.exercise === entry.data.exercise);
  return same.length === 1 ? same[0].id ?? null : null;
}

/**
 * Note a swap in a split day's workout, for today only. A swap of an exercise that was itself added or swapped today
 * carries its note on, and a change it had made to the day is put back first, so the day only changes on the new choice.
 */
export function noteSwap(repo: Repository, sessionId: string, oldEntryId: string, newEntryId: string, from: string, row?: string | null) {
  const day = splitDayOf(repo, sessionId);
  if (!day) return;
  const notes = splitNotes(repo, sessionId), old = notes[oldEntryId];
  // The row it came from, as it reads now, so saving later can tell whether the day still has exactly that.
  const source = (id: string | null | undefined): Pick<SplitNote, 'row' | 'before'> => {
    if (id === undefined) return {};
    const was = id ? new SplitStore(repo).rowsOf(day.routineId).find(r => r.id === id) : undefined;
    return was ? { row: id, before: was } : { row: null };
  };
  // The exercise swapped out keeps its logged sets under its own name; only the new one carries the note.
  delete notes[oldEntryId];
  if (old?.choice === 'split') {
    // Already saved to the day: that stays saved. This swap is for today only, in place of what the day now has.
    notes[newEntryId] = { kind: 'swap', from, choice: 'today', ...source(row ?? old.kept?.rowId ?? old.row) };
    save(repo, sessionId, notes);
    return;
  }
  notes[newEntryId] = old?.kind === 'add' ? { kind: 'add', choice: 'today' }
    : { kind: 'swap', from: old?.from ?? from, choice: 'today',
      // A swap of a swap still changes the row the first one came from, as it read then.
      ...(old?.kind === 'swap' && old.row !== undefined ? { row: old.row, ...(old.before ? { before: old.before } : {}) } : source(row)) };
  save(repo, sessionId, notes);
}

/**
 * Swap an exercise in a workout from the Swap sheet. In a split day's workout it is for today only, and its line offers
 * the day: sets already logged stay with the exercise they were logged on, under its own name, and the new one takes only
 * the work still to do (the workout store's swap). Another template's workout swaps there too, as before.
 */
/**
 * Swap an exercise in a workout. While it is going the swap is for this workout only, and `choice` pins it to the
 * logged sets the person saw (kept on the old exercise, or thrown away). A finished workout's correction is unchanged.
 */
export function swapInWorkout(repo: Repository, workout: WorkoutStore, entryId: string, name: string, choice?: ActiveSwapChoice) {
  const entry = repo.get('entries', entryId), sessionId = String(entry?.data.session_id ?? '');
  const session = sessionId ? repo.get('sessions', sessionId) : undefined;
  const day = splitDayOf(repo, sessionId), going = !!session && session.data.finished_at == null;
  return repo.atomic(() => {
    // The day's row it came from, read before the swap renames the exercise.
    const from = day ? linkedRow(repo, entryId) : null, was = String(entry?.data.exercise ?? '');
    // An answer to the question always goes to the store, which refuses it once the workout has moved on (finished
    // meanwhile included): only a swap asked of a finished workout is a correction.
    const r = going || choice ? workout.replaceExercise(entryId, name, 'swap', choice)
      : workout.replaceExercise(entryId, name, day || !session?.data.routine_id ? 'swap' : 'replace');
    if (day) noteSwap(repo, sessionId, entryId, r.id, was, from);
    return { row: r, day };
  });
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

/** Every field of a day's row that putting it back would overwrite, in one order, so two reads of a row compare alike. */
const rowFields = (r: TemplateExercise) => ({ id: r.id ?? null, exercise: r.exercise, target_sets: r.target_sets, target_reps: r.target_reps,
  rep_min: r.rep_min ?? null, rep_max: r.rep_max ?? null, superset_group: r.superset_group ?? null, restSeconds: r.restSeconds ?? null, restStyle: r.restStyle ?? null });
const sameRow = (a: TemplateExercise, b: TemplateExercise) => eq(rowFields(a), rowFields(b));

/**
 * Put back what keeping it in the day changed: the row it added out again, the row it swapped as it was. Only the exact
 * row keeping made (by id, wherever it has moved to), and only while every field of it still reads as keeping left it.
 * 'changed' when it has been changed or removed since: that newer edit stays. 'unproven' when the note was saved before
 * it recorded the row and what the save left, so nothing can show the row is still keeping's: the day is left alone.
 */
function canUndoKept(repo: Repository, routineId: string, kept: SplitKept | undefined): true | UndoRefused {
  if (!kept || kept.op === 'none') return true;
  if (!kept.rowId || !kept.after || kept.after.id !== kept.rowId) return 'unproven';
  const row = new SplitStore(repo).rowsOf(routineId).find(r => r.id === kept.rowId);
  return row && sameRow(row, kept.after) ? true : 'changed';
}
/**
 * Where saving a note changes the day: the index of the row a swap came from, found by id wherever it has moved to and
 * only while it reads exactly as it did at the swap, or -1 to add (an added exercise, or a swap that came from no row of
 * the day). 'changed' when that row has been removed, made again or changed since: the newer edit stays. 'unproven' when
 * the note was made before it recorded the row as it read, so nothing can show it is still the same.
 */
function saveAt(repo: Repository, routineId: string, note: SplitNote): number | UndoRefused {
  if (note.kind !== 'swap' || note.row === null) return -1;
  if (!note.row || !note.before || note.before.id !== note.row) return 'unproven';
  const rows = new SplitStore(repo).rowsOf(routineId), at = rows.findIndex(r => r.id === note.row);
  return at >= 0 && sameRow(rows[at], note.before) ? at : 'changed';
}
/** Take back one kept change that `canUndoKept` passed. */
function undoKept(repo: Repository, routineId: string, kept: SplitKept | undefined) {
  if (!kept || kept.op === 'none' || canUndoKept(repo, routineId, kept) !== true) return;
  const store = new SplitStore(repo), at = store.rowsOf(routineId).findIndex(r => r.id === kept.rowId);
  if (kept.op === 'add') store.removeExercise(routineId, at);
  else store.restoreExercise(routineId, at, kept.row);
}

const linkKey = (entryId: string) => `routineExercise:${entryId}`;
/** Link the workout's exercise to the day's row it now is, so a setting made in the workout (one side at a time) is kept
 * on that row. */
function link(repo: Repository, routineId: string, entryId: string, rowId: string | null, name: string, fresh: boolean) {
  const rows = new SplitStore(repo).rowsOf(routineId);
  const row = (rowId ? rows.find(r => r.id === rowId) : undefined) ?? (rows.filter(r => r.exercise === name).length === 1 ? rows.find(r => r.exercise === name) : undefined);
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

/**
 * Today only, or keep it in the split day: adds it to the day, or makes the swap there too (on the row it came from, by
 * id). Exercises added together go together, both ways. Back to Today only takes out exactly what keeping changed, for
 * every exercise of the batch or for none: when any of it can't be taken back, the whole day stays as it is (and so does
 * the line's Updated, true for all of them), and the answer says why: false when it was changed in the day since,
 * 'unproven' when the note is too old to show it is still keeping's. Keeping is all or nothing the same way: a swap whose
 * row was removed, made again or changed in the day since the swap leaves the day as it is and the line on Today only,
 * with the same two answers. The workout itself, its logged sets included, is never touched.
 */
export function chooseNote(repo: Repository, sessionId: string, entryId: string, choice: 'today' | 'split'): boolean | 'unproven' {
  const day = splitDayOf(repo, sessionId), all = splitNotes(repo, sessionId);
  if (!day || !all[entryId]) return false;
  const store = new SplitStore(repo);
  if (choice === 'today') {
    // All or nothing: one exercise of the batch changed since keeps every one of them in the day, so the shared line
    // never says Today only about an exercise still saved there.
    const refused = batchOf(all, entryId).map(id => all[id]?.choice === 'split' ? canUndoKept(repo, day.routineId, all[id].kept) : true);
    if (refused.includes('unproven')) return 'unproven';
    if (refused.includes('changed')) return false;
  } else {
    const refused = batchOf(all, entryId).map(id => all[id] && all[id].choice !== 'split' ? saveAt(repo, day.routineId, all[id]) : -1);
    if (refused.includes('unproven')) return 'unproven';
    if (refused.includes('changed')) return false;
  }
  repo.atomic(() => {
    const notes = { ...all };
    for (const id of batchOf(all, entryId)) {
      const note = notes[id], name = String(repo.get('entries', id)?.data.exercise ?? '');
      if (!note || note.choice === choice || !name) continue;
      if (choice === 'today') {
        undoKept(repo, day.routineId, note.kept);
        unlink(repo, day.routineId, id, note.kept);
        const { kept: _k, ...rest } = note;
        notes[id] = { ...rest, choice };
        continue;
      }
      const rows = store.rowsOf(day.routineId), found = saveAt(repo, day.routineId, note);
      // Checked above for the whole batch; a swap never falls back to adding.
      if (typeof found !== 'number') continue;
      const at = found;
      const before = repo.localGet<string | null>(linkKey(id)), ids = new Set(rows.map(r => r.id));
      let kept: SplitKept;
      if (rows.some(r => r.exercise === name)) kept = { op: 'none' };
      else if (at >= 0) { kept = { op: 'swap', name, row: rows[at] }; store.swapExercise(day.routineId, at, name); }
      else { kept = { op: 'add', name }; store.addExercises(day.routineId, [name]); }
      // The row keeping made, read back as the save left it, so Today only can tell later whether it is still that.
      const made = store.rowsOf(day.routineId).find(r => r.exercise === name && !ids.has(r.id));
      if (made?.id) { kept.rowId = made.id; if (kept.op !== 'none') kept.after = made; }
      if (before !== undefined) kept.link = before;
      link(repo, day.routineId, id, made?.id ?? null, name, kept.op !== 'none');
      notes[id] = { ...note, choice, kept };
    }
    save(repo, sessionId, notes);
  });
  return true;
}

/** Close a note's strip: the change stays for today only (nothing in the day changes) and the strip no longer shows. */
export function dismissNote(repo: Repository, sessionId: string, entryId: string) {
  const notes = { ...splitNotes(repo, sessionId) };
  let changed = false;
  for (const id of batchOf(notes, entryId)) {
    const note = notes[id];
    if (!note || note.choice !== 'today' || note.dismissed) continue;
    notes[id] = { ...note, dismissed: true };
    changed = true;
  }
  if (changed) save(repo, sessionId, notes);
}
