import { randomUUID } from 'node:crypto';
import { localDatabase } from './server/sqlite';
import { Repository } from '../src/data/repository';
import { DEVICE_A } from '../fixtures/sync';
import { SplitStore, presetFor } from '../src/features/splits/store';
import { batchOf, chooseNote, noteAdd, splitNotes, swapInWorkout } from '../src/features/splits/notes';
import { mergeList } from '../src/features/splits/undo';

// Mid-workout swaps keep the work already logged, a saved swap changes its own row by id, and every Undo takes back
// its own change and nothing newer. Made-up days and numbers only.
const MON = new Date(2026, 10, 23, 9);
async function split(key = 'ppl') {
  const { db } = await localDatabase();
  const repo = new Repository(db, 'demo', DEVICE_A, randomUUID), store = new SplitStore(repo);
  const p = presetFor(store, key)!;
  store.choose({ key, name: p.preset.name, mode: 'rotate', perWeek: 5, days: p.drafts, start: 0 }, MON);
  return { repo, store };
}
async function workout(key = 'ppl') {
  const { repo, store } = await split(key);
  const routineId = store.view(MON)!.days[0].routineId;
  store.startDay(routineId, MON.getTime());
  return { repo, store, routineId, session: store.workout.active()! };
}
const names = (store: SplitStore, id: string) => store.rowsOf(id).map(r => r.exercise);
function logTwo(store: SplitStore, entryId: string) {
  for (const i of [0, 1]) {
    store.workout.editDraft(entryId, i, { weight: '100', reps: '8' });
    store.workout.toggleDone(entryId, i, MON.getTime() + i * 60000);
  }
}

describe('a swap mid-workout', () => {
  test('a swap saved to the day stays saved when the same exercise is swapped again for today, with or without sets logged', async () => {
    const { repo, store, routineId, session } = await workout();
    const row = store.rowsOf(routineId)[0];
    const entry = store.workout.entries(session.id).find(e => e.data.exercise === row.exercise)!;
    const first = swapInWorkout(repo, store.workout, entry.id, 'Dumbbell Bench Press').row;
    chooseNote(repo, session.id, first.id, 'split');
    const saved = store.rowsOf(routineId);
    expect(saved[0].exercise).toBe('Dumbbell Bench Press');
    // Two sets on the saved exercise, then a today-only swap that keeps them: the day is untouched.
    logTwo(store, first.id);
    const ids = store.workout.sets(first.id).map(x => x.id);
    const second = swapInWorkout(repo, store.workout, first.id, 'Pec Deck', { sourceExercise: 'Dumbbell Bench Press', loggedSetIds: ids, keepLogged: true }).row;
    expect(store.rowsOf(routineId)).toEqual(saved);
    expect(store.workout.sets(first.id).map(x => x.id)).toEqual(ids);
    expect(splitNotes(repo, session.id)[second.id]).toEqual({ kind: 'swap', from: 'Dumbbell Bench Press', choice: 'today', row: saved[0].id, before: saved[0] });
    // Saving this one later changes that same row, by id.
    chooseNote(repo, session.id, second.id, 'split');
    expect(names(store, routineId)[0]).toBe('Pec Deck');
    expect(store.rowsOf(routineId)).toHaveLength(saved.length);
  }, 60000);

  test('Discard while logging drops only that exercise’s logged sets; the day and other exercises are untouched', async () => {
    const { repo, store, routineId, session } = await workout();
    const [a, b] = store.workout.entries(session.id);
    logTwo(store, a.id);
    logTwo(store, b.id);
    const before = store.rowsOf(routineId), from = String(a.data.exercise);
    const ids = store.workout.sets(a.id).map(x => x.id);
    const r = swapInWorkout(repo, store.workout, a.id, 'Pec Deck', { sourceExercise: from, loggedSetIds: ids, keepLogged: false }).row;
    expect(r.id).toBe(a.id);
    expect(store.workout.sets(a.id)).toHaveLength(0);
    expect(store.workout.sets(b.id)).toHaveLength(2);
    expect(store.rowsOf(routineId)).toEqual(before);
    expect(splitNotes(repo, session.id)[a.id]).toEqual({ kind: 'swap', from, choice: 'today', row: before[0].id, before: before[0] });
  }, 60000);

  test('after two logged sets: the sets stay under the original exercise, the new one takes the rest, and saving changes that row', async () => {
    const { repo, store, routineId, session } = await workout();
    const row = store.rowsOf(routineId)[0];
    const entry = store.workout.entries(session.id).find(e => e.data.exercise === row.exercise)!;
    const planned = store.workout.drafts(entry.id).length;
    logTwo(store, entry.id);
    const { row: next } = swapInWorkout(repo, store.workout, entry.id, 'Dumbbell Bench Press');
    // Two sets logged on Bench Press stay there, under its name; the swap is a new exercise for what is left.
    expect(next.id).not.toBe(entry.id);
    expect(String(repo.get('entries', entry.id)!.data.exercise)).toBe(row.exercise);
    expect(store.workout.sets(entry.id)).toHaveLength(2);
    expect(store.workout.sets(next.id)).toHaveLength(0);
    expect(store.workout.drafts(next.id)).toHaveLength(planned - 2);
    expect(splitNotes(repo, session.id)[next.id]).toEqual({ kind: 'swap', from: row.exercise, choice: 'today', row: row.id, before: row });
    expect(splitNotes(repo, session.id)[entry.id]).toBeUndefined();
    // The day is untouched until Save; Save swaps that row, and Today only puts the same row back.
    expect(store.rowsOf(routineId)[0]).toEqual(row);
    chooseNote(repo, session.id, next.id, 'split');
    expect(names(store, routineId)[0]).toBe('Dumbbell Bench Press');
    chooseNote(repo, session.id, next.id, 'today');
    expect(store.rowsOf(routineId)[0]).toEqual(row);
    expect(store.workout.sets(entry.id)).toHaveLength(2);
  }, 60000);

  test('two rows swapped: each keeps its own note, and saving one leaves the other for today only', async () => {
    const { repo, store, routineId, session } = await workout();
    const [r0, r1] = store.rowsOf(routineId);
    const e0 = store.workout.entries(session.id).find(e => e.data.exercise === r0.exercise)!;
    const e1 = store.workout.entries(session.id).find(e => e.data.exercise === r1.exercise)!;
    const a = swapInWorkout(repo, store.workout, e0.id, 'Dumbbell Bench Press').row;
    const b = swapInWorkout(repo, store.workout, e1.id, 'Arnold Press').row;
    const notes = splitNotes(repo, session.id);
    expect(notes[a.id]).toMatchObject({ kind: 'swap', from: r0.exercise, row: r0.id, choice: 'today' });
    expect(notes[b.id]).toMatchObject({ kind: 'swap', from: r1.exercise, row: r1.id, choice: 'today' });
    chooseNote(repo, session.id, b.id, 'split');
    expect(names(store, routineId).slice(0, 2)).toEqual([r0.exercise, 'Arnold Press']);
    expect(splitNotes(repo, session.id)[a.id]).toMatchObject({ choice: 'today' });
    chooseNote(repo, session.id, a.id, 'split');
    expect(names(store, routineId).slice(0, 2)).toEqual(['Dumbbell Bench Press', 'Arnold Press']);
  }, 60000);

  test('with two rows of the same name, the one swapped is the one saved (by id, not by name)', async () => {
    const { repo, store } = await split();
    const routineId = store.view(MON)!.days[0].routineId;
    const rows = store.rowsOf(routineId);
    store.workout.saveTemplate(store.dayName(routineId), [...rows, { exercise: rows[0].exercise, target_sets: 2, target_reps: 12 }], routineId);
    const dup = store.rowsOf(routineId), first = dup[0], second = dup[dup.length - 1];
    expect(second.exercise).toBe(first.exercise);
    store.startDay(routineId, MON.getTime());
    const session = store.workout.active()!;
    const entries = store.workout.entries(session.id).filter(e => e.data.exercise === first.exercise);
    expect(entries).toHaveLength(2);
    // The workout links each of its entries to its own row; the second one is swapped.
    const target = entries.find(e => repo.localGet(`routineExercise:${e.id}`) === second.id) ?? entries[1];
    const { row: next } = swapInWorkout(repo, store.workout, target.id, 'Dumbbell Bench Press');
    chooseNote(repo, session.id, next.id, 'split');
    const after = store.rowsOf(routineId);
    expect(after[0]).toEqual(first);
    expect(after[after.length - 1].exercise).toBe('Dumbbell Bench Press');
    chooseNote(repo, session.id, next.id, 'today');
    expect(store.rowsOf(routineId)).toEqual(dup);
  }, 60000);

  test('Undo after an unrelated edit to the day takes back the saved swap only, and the newer edit stays', async () => {
    const { repo, store, routineId, session } = await workout();
    const rows = store.rowsOf(routineId);
    const e0 = store.workout.entries(session.id).find(e => e.data.exercise === rows[0].exercise)!;
    const { row: next } = swapInWorkout(repo, store.workout, e0.id, 'Dumbbell Bench Press');
    chooseNote(repo, session.id, next.id, 'split');
    // In the editor meanwhile: the day is renamed and its last exercise removed.
    store.renameDay(0, 'Chest day');
    store.removeExercise(routineId, rows.length - 1);
    expect(chooseNote(repo, session.id, next.id, 'today')).toBe(true);
    expect(store.dayName(routineId)).toBe('Chest day');
    expect(store.rowsOf(routineId)).toEqual(rows.slice(0, -1));
  }, 60000);

  test('Undo is refused when the saved row was changed again since; that newer change stays', async () => {
    const { repo, store, routineId, session } = await workout();
    const rows = store.rowsOf(routineId);
    const e0 = store.workout.entries(session.id).find(e => e.data.exercise === rows[0].exercise)!;
    const { row: next } = swapInWorkout(repo, store.workout, e0.id, 'Dumbbell Bench Press');
    chooseNote(repo, session.id, next.id, 'split');
    store.swapExercise(routineId, 0, 'Machine Chest Press');
    expect(chooseNote(repo, session.id, next.id, 'today')).toBe(false);
    expect(names(store, routineId)[0]).toBe('Machine Chest Press');
    expect(splitNotes(repo, session.id)[next.id]).toMatchObject({ choice: 'split' });
  }, 60000);

  test('several added at once share one note group: saving adds them all, Today only takes them all out', async () => {
    const { repo, store, routineId, session } = await workout();
    const have = names(store, routineId);
    const ids = ['Cable Fly', 'Dips', 'Face Pull'].map(n => { const e = store.workout.addExercise(session.id, n, 3); noteAdd(repo, session.id, e.id, 'b1'); return e.id; });
    const notes = splitNotes(repo, session.id);
    expect(batchOf(notes, ids[2]).sort()).toEqual([...ids].sort());
    chooseNote(repo, session.id, ids[2], 'split');
    expect(names(store, routineId)).toEqual([...have, 'Cable Fly', 'Dips', 'Face Pull']);
    chooseNote(repo, session.id, ids[0], 'today');
    expect(names(store, routineId)).toEqual(have);
  }, 60000);
});

describe('Undo in the editor takes back its own change only', () => {
  test('a removed day comes back in its place, and a newer change to how it runs stays', async () => {
    const { store } = await split('ul');
    const days = store.view(MON)!.days.map(d => d.name);
    const undo = store.removeDay(3, MON);
    store.setPerWeek(2);
    store.rename('Upper Lower (heavy)');
    expect(undo()).not.toBe(false);
    const v = store.view(MON)!;
    expect(v.days.map(d => d.name)).toEqual(days);
    expect(v.def.perWeek).toBe(2);
    expect(v.def.name).toBe('Upper Lower (heavy)');
  }, 60000);

  test('two days removed: undoing the first brings back that day only', async () => {
    const { store } = await split('ul');
    const days = store.view(MON)!.days.map(d => d.name);
    const first = store.removeDay(3, MON);
    store.removeDay(1, MON);
    first();
    expect(store.view(MON)!.days.map(d => d.name)).toEqual([days[0], days[2], days[3]]);
  }, 60000);

  test('an added day comes out again, and a day moved since keeps its new place', async () => {
    const { store } = await split('ul');
    const days = store.view(MON)!.days.map(d => d.name);
    const { undo } = store.addDayWithUndo(false, 'Day 5', MON);
    store.moveDay(0, 1, MON);
    undo();
    expect(store.view(MON)!.days.map(d => d.name)).toEqual([days[1], days[0], days[2], days[3]]);
  }, 60000);

  test('weekdays: undoing a rest day puts back its weekdays, and a weekday set since stays', async () => {
    const { store } = await split('ul');
    store.setMode('weekdays');
    const before = store.def()!.week.slice();
    const undo = store.setRest(0, true, '', MON);
    const free = store.def()!.week.findIndex(w => w < 0);
    store.setWeekday(free, 2);
    undo();
    const week = store.def()!.week;
    expect(week[free]).toBe(2);
    before.forEach((w, i) => { if (i !== free) expect(week[i]).toBe(w); });
    expect(store.def()!.days[0].rest).toBeUndefined();
  }, 60000);

  test('an exercise removed comes back with its own row, and a swap made since on another row stays', async () => {
    const { store } = await split();
    const routineId = store.view(MON)!.days[0].routineId, rows = store.rowsOf(routineId);
    const undo = store.removeExercise(routineId, 1);
    store.swapExercise(routineId, 0, 'Dumbbell Bench Press');
    expect(undo()).not.toBe(false);
    const after = store.rowsOf(routineId);
    expect(after[1]).toEqual(rows[1]);
    expect(after[0].exercise).toBe('Dumbbell Bench Press');
    expect(after).toHaveLength(rows.length);
  }, 60000);

  test('a swap whose new exercise was removed since is not undone, so the removal stays', async () => {
    const { store } = await split();
    const routineId = store.view(MON)!.days[0].routineId;
    const undo = store.swapExercise(routineId, 0, 'Dumbbell Bench Press');
    store.removeExercise(routineId, 0);
    const now = store.rowsOf(routineId);
    expect(undo()).toBe(false);
    expect(store.rowsOf(routineId)).toEqual(now);
  }, 60000);

  test('an added day filled in since is not taken out: Undo is refused, and the day and its exercises stay', async () => {
    const { store } = await split('ul');
    const { index, undo } = store.addDayWithUndo(false, 'Day 5', MON);
    const routineId = store.def()!.days[index].routineId;
    store.addExercises(routineId, ['Barbell Curl', 'Cable Crunch']);
    expect(undo()).toBe(false);
    expect(store.def()!.days.map(d => d.routineId)).toContain(routineId);
    expect(store.repo.get('routines', routineId)?.deleted_at).toBeNull();
    expect(names(store, routineId)).toEqual(['Barbell Curl', 'Cable Crunch']);
  }, 60000);

  test('a duplicated day changed since is not taken out either', async () => {
    const { store } = await split('ul');
    const undo = store.duplicateDay(0, 'Upper A copy', MON);
    const copy = store.def()!.days[1].routineId;
    store.removeExercise(copy, 0);
    const rows = store.rowsOf(copy);
    expect(undo()).toBe(false);
    expect(store.def()!.days[1].routineId).toBe(copy);
    expect(store.rowsOf(copy)).toEqual(rows);
  }, 60000);

  test('a rest day made a training day and filled in since keeps its day and template', async () => {
    const { store } = await split('ul');
    store.addDayWithUndo(true, '', MON);
    const at = store.def()!.days.length - 1;
    const undo = store.setRest(at, false, 'Arms', MON);
    const routineId = store.def()!.days[at].routineId;
    store.addExercises(routineId, ['Barbell Curl']);
    expect(undo()).toBe(false);
    expect(store.def()!.days[at]).toMatchObject({ routineId });
    expect(store.def()!.days[at].rest).toBeUndefined();
    expect(names(store, routineId)).toEqual(['Barbell Curl']);
  }, 60000);

  test('an added day left as made still comes out, with its empty template', async () => {
    const { store } = await split('ul');
    const days = store.def()!.days.length;
    const { index, undo } = store.addDayWithUndo(false, 'Day 5', MON);
    const routineId = store.def()!.days[index].routineId;
    expect(undo()).not.toBe(false);
    expect(store.def()!.days).toHaveLength(days);
    expect(store.repo.get('routines', routineId)?.deleted_at).not.toBeNull();
  }, 60000);

  test('a saved split deleted comes back, and one deleted since stays deleted', async () => {
    const { store } = await split('ul');
    const p = presetFor(store, 'ppl')!, f = presetFor(store, 'fb3') ?? presetFor(store, 'ppl')!;
    store.choose({ key: 'ppl', name: p.preset.name, mode: 'rotate', perWeek: 3, days: p.drafts }, MON);
    store.choose({ key: f.preset.key, name: 'Third', mode: 'rotate', perWeek: 3, days: f.drafts }, MON);
    const saved = store.splits().filter(x => !x.active);
    expect(saved).toHaveLength(2);
    const undo = store.removeSaved(saved[0].id);
    store.removeSaved(saved[1].id);
    undo();
    expect(store.splits().filter(x => !x.active).map(x => x.id)).toEqual([saved[0].id]);
  }, 60000);
});

test('mergeList: back to before for what is unchanged since, newer changes stay', () => {
  const id = (x: { id: string }) => x.id;
  const b = [{ id: 'a' }, { id: 'b' }, { id: 'c' }], a = [{ id: 'a' }, { id: 'c' }];
  expect(mergeList(b, a, [{ id: 'c' }, { id: 'a' }], id).map(id)).toEqual(['c', 'a', 'b']);
  expect(mergeList(b, a, [{ id: 'a' }, { id: 'c' }, { id: 'd' }], id).map(id)).toEqual(['a', 'b', 'c', 'd']);
  // A move taken back while the moved items still stand where it put them; a newer order stays.
  const moved = [{ id: 'b' }, { id: 'a' }, { id: 'c' }];
  expect(mergeList(b, moved, moved, id).map(id)).toEqual(['a', 'b', 'c']);
  expect(mergeList(b, moved, [{ id: 'c' }, { id: 'b' }, { id: 'a' }], id).map(id)).toEqual(['c', 'b', 'a']);
});
