import { randomUUID } from 'node:crypto';
import { localDatabase } from './server/sqlite';
import { Repository } from '../src/data/repository';
import { DEVICE_A } from '../fixtures/sync';
import { SplitStore, presetFor } from '../src/features/splits/store';
import { chooseNote, dropNote, noteAdd, noteSwap, splitNotes } from '../src/features/splits/notes';
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));

// A workout's "today only or keep it in the day" choice puts back exactly what keeping it changed. Made-up days only.
const MON = new Date(2026, 10, 23, 9);
async function day() {
  const { db } = await localDatabase();
  const repo = new Repository(db, 'demo', DEVICE_A, randomUUID), store = new SplitStore(repo);
  const p = presetFor(store, 'ppl')!;
  store.choose({ key: 'ppl', name: p.preset.name, mode: 'rotate', perWeek: 5, days: p.drafts, start: 0 }, MON);
  const routineId = store.view(MON)!.days[0].routineId;
  store.startDay(routineId, MON.getTime());
  return { repo, store, routineId, session: store.workout.active()! };
}
const exercises = (store: SplitStore, id: string) => store.rowsOf(id).map(r => r.exercise);

test('Today only after keeping a swap puts the row back with its own sets and reps', async () => {
  const { repo, store, routineId, session } = await day();
  store.workout.saveTemplate(store.dayName(routineId), store.rowsOf(routineId).map((r, i) => i === 0 ? { ...r, target_sets: 5, rep_min: 3, rep_max: 5, target_reps: 5 } : r), routineId);
  const first = store.rowsOf(routineId)[0];
  const entry = store.workout.entries(session.id).find(e => e.data.exercise === first.exercise)!;
  const r = store.workout.replaceExercise(entry.id, 'Dumbbell Bench Press', 'swap');
  noteSwap(repo, session.id, entry.id, r.id, first.exercise, first.id);
  chooseNote(repo, session.id, r.id, 'split');
  expect(exercises(store, routineId)[0]).toBe('Dumbbell Bench Press');
  chooseNote(repo, session.id, r.id, 'today');
  // The same row comes back, so what is kept by row (one side at a time) comes with it.
  expect(store.rowsOf(routineId)[0]).toMatchObject({ id: first.id, exercise: first.exercise, target_sets: 5, rep_min: 3, rep_max: 5 });
}, 60000);

test('keeping an exercise the day already has changes nothing, so Today only removes nothing', async () => {
  const { repo, store, routineId, session } = await day();
  const have = exercises(store, routineId), name = have[1];
  const e = store.workout.addExercise(session.id, name, 3);
  noteAdd(repo, session.id, e.id);
  chooseNote(repo, session.id, e.id, 'split');
  chooseNote(repo, session.id, e.id, 'today');
  expect(exercises(store, routineId)).toEqual(have);
}, 60000);

test('a swap whose exercise was not in the day is added on keep and taken out again on Today only', async () => {
  const { repo, store, routineId, session } = await day();
  const have = exercises(store, routineId);
  const e = store.workout.addExercise(session.id, 'Cable Fly', 3);
  const r = store.workout.replaceExercise(e.id, 'Pec Deck', 'swap');
  noteSwap(repo, session.id, e.id, r.id, 'Cable Fly', null);
  // Not an add note here (no noteAdd first): a swap from an exercise the day doesn't have.
  chooseNote(repo, session.id, r.id, 'split');
  expect(exercises(store, routineId)).toEqual([...have, 'Pec Deck']);
  chooseNote(repo, session.id, r.id, 'today');
  expect(exercises(store, routineId)).toEqual(have);
}, 60000);

test("removing an exercise drops its note, and the removal's Undo brings the note back", async () => {
  const { repo, store, session } = await day();
  const e = store.workout.addExercise(session.id, 'Cable Fly', 3);
  noteAdd(repo, session.id, e.id);
  const back = dropNote(repo, session.id, e.id);
  expect(splitNotes(repo, session.id)[e.id]).toBeUndefined();
  back();
  expect(splitNotes(repo, session.id)[e.id]).toEqual({ kind: 'add', choice: 'today' });
}, 60000);

test('one side at a time set after keeping a swap is kept on the day, and Today only links back to the old row', async () => {
  const { repo, store, routineId, session } = await day();
  const first = store.rowsOf(routineId)[0];
  const entry = store.workout.entries(session.id).find(e => e.data.exercise === first.exercise)!;
  const r = store.workout.replaceExercise(entry.id, 'Dumbbell Bench Press', 'swap');
  noteSwap(repo, session.id, entry.id, r.id, first.exercise, first.id);
  chooseNote(repo, session.id, r.id, 'split');
  store.workout.setUnilateral(r.id, true);
  const kept = store.rowsOf(routineId)[0];
  expect(kept.exercise).toBe('Dumbbell Bench Press');
  expect(repo.localGet(`routineUnilateral:${kept.id}`)).toBe(true);
  chooseNote(repo, session.id, r.id, 'today');
  expect(repo.localGet(`routineExercise:${r.id}`)).toBe(first.id);
}, 60000);

test('an exercise added today and kept, then Today only, links to nothing in the day', async () => {
  const { repo, store, routineId, session } = await day();
  const e = store.workout.addExercise(session.id, 'Cable Fly', 3);
  noteAdd(repo, session.id, e.id);
  chooseNote(repo, session.id, e.id, 'split');
  const row = store.rowsOf(routineId).find(x => x.exercise === 'Cable Fly')!;
  store.workout.setUnilateral(e.id, true);
  expect(repo.localGet(`routineUnilateral:${row.id}`)).toBe(true);
  chooseNote(repo, session.id, e.id, 'today');
  expect(store.rowsOf(routineId).some(x => x.exercise === 'Cable Fly')).toBe(false);
  expect(repo.localGet(`routineExercise:${e.id}`)).toBeNull();
}, 60000);

test('one side at a time set before keeping goes with the exercise into the day, for a swap and an add', async () => {
  const { repo, store, routineId, session } = await day();
  const first = store.rowsOf(routineId)[0];
  const entry = store.workout.entries(session.id).find(e => e.data.exercise === first.exercise)!;
  const r = store.workout.replaceExercise(entry.id, 'Dumbbell Bench Press', 'swap');
  noteSwap(repo, session.id, entry.id, r.id, first.exercise, first.id);
  store.workout.setUnilateral(r.id, true);
  chooseNote(repo, session.id, r.id, 'split');
  expect(repo.localGet(`routineUnilateral:${store.rowsOf(routineId)[0].id}`)).toBe(true);
  const e = store.workout.addExercise(session.id, 'Cable Fly', 3);
  noteAdd(repo, session.id, e.id);
  store.workout.setUnilateral(e.id, true);
  chooseNote(repo, session.id, e.id, 'split');
  const row = store.rowsOf(routineId).find(x => x.exercise === 'Cable Fly')!;
  expect(repo.localGet(`routineUnilateral:${row.id}`)).toBe(true);
}, 60000);

// Today only after keeping (Cole, C-20261207-007): it takes back only the exact row keeping made, while every field of it
// still reads as the save left it. A newer change to the day stays, an old note that can't show its row is refused, and
// the workout's logged sets are never touched either way.
function logOne(store: SplitStore, entryId: string) {
  store.workout.editDraft(entryId, 0, { weight: '100', reps: '8' });
  store.workout.toggleDone(entryId, 0);
  return store.workout.sets(entryId).map(s => s.id);
}
async function keptSwap() {
  const d = await day();
  const first = d.store.rowsOf(d.routineId)[0];
  const entry = d.store.workout.entries(d.session.id).find(e => e.data.exercise === first.exercise)!;
  const r = d.store.workout.replaceExercise(entry.id, 'Dumbbell Bench Press', 'swap');
  noteSwap(d.repo, d.session.id, entry.id, r.id, first.exercise, first.id);
  expect(chooseNote(d.repo, d.session.id, r.id, 'split')).toBe(true);
  const made = d.store.rowsOf(d.routineId)[0];
  expect(made.exercise).toBe('Dumbbell Bench Press');
  return { ...d, first, r, made, logged: logOne(d.store, r.id) };
}
async function keptAdd() {
  const d = await day();
  const e = d.store.workout.addExercise(d.session.id, 'Cable Fly', 3);
  noteAdd(d.repo, d.session.id, e.id);
  expect(chooseNote(d.repo, d.session.id, e.id, 'split')).toBe(true);
  const made = d.store.rowsOf(d.routineId).find(x => x.exercise === 'Cable Fly')!;
  return { ...d, e, made, logged: logOne(d.store, e.id) };
}
const setIds = (store: SplitStore, entryId: string) => store.workout.sets(entryId).map(s => s.id);
const kept = (repo: Repository, sessionId: string, entryId: string) => splitNotes(repo, sessionId)[entryId];

test('keeping records the row it made, as the save left it', async () => {
  const { repo, session, r, made } = await keptSwap();
  expect(kept(repo, session.id, r.id).kept).toMatchObject({ op: 'swap', rowId: made.id, after: { id: made.id, exercise: 'Dumbbell Bench Press' } });
}, 60000);

test('Today only on an unchanged kept swap puts the row back, and the logged set stays', async () => {
  const { repo, store, routineId, session, first, r, logged } = await keptSwap();
  expect(chooseNote(repo, session.id, r.id, 'today')).toBe(true);
  expect(store.rowsOf(routineId)[0]).toMatchObject({ id: first.id, exercise: first.exercise });
  expect(setIds(store, r.id)).toEqual(logged);
  expect(logged).toHaveLength(1);
}, 60000);

test('Today only finds a kept swap that was moved since, and puts the old row back where it now is', async () => {
  const { repo, store, routineId, session, first, r, made, logged } = await keptSwap();
  const n = store.rowsOf(routineId).length;
  store.moveExercise(routineId, 0, n - 1);
  const others = store.rowsOf(routineId).slice(0, -1);
  expect(chooseNote(repo, session.id, r.id, 'today')).toBe(true);
  const now = store.rowsOf(routineId);
  expect(now.at(-1)).toMatchObject({ id: first.id, exercise: first.exercise });
  expect(now.slice(0, -1)).toEqual(others);
  expect(now.some(x => x.id === made.id)).toBe(false);
  expect(setIds(store, r.id)).toEqual(logged);
}, 60000);

test('Today only takes out a kept add that was moved since, and nothing else', async () => {
  const { repo, store, routineId, session, e, made, logged } = await keptAdd();
  const at = store.rowsOf(routineId).findIndex(x => x.id === made.id);
  store.moveExercise(routineId, at, 0);
  const others = store.rowsOf(routineId).slice(1);
  expect(chooseNote(repo, session.id, e.id, 'today')).toBe(true);
  expect(store.rowsOf(routineId)).toEqual(others);
  expect(setIds(store, e.id)).toEqual(logged);
}, 60000);

test('a kept swap whose row was changed since (six sets, same id and name) is left alone, and says it changed', async () => {
  const { repo, store, routineId, session, first, r, made, logged } = await keptSwap();
  store.workout.saveTemplate(store.dayName(routineId), store.rowsOf(routineId).map(x => x.id === made.id ? { ...x, target_sets: 6 } : x), routineId);
  const before = store.rowsOf(routineId);
  expect(chooseNote(repo, session.id, r.id, 'today')).toBe(false);
  expect(store.rowsOf(routineId)).toEqual(before);
  expect(store.rowsOf(routineId)[0]).toMatchObject({ id: made.id, exercise: 'Dumbbell Bench Press', target_sets: 6 });
  expect(store.rowsOf(routineId).some(x => x.id === first.id)).toBe(false);
  expect(kept(repo, session.id, r.id).choice).toBe('split');
  expect(setIds(store, r.id)).toEqual(logged);
}, 60000);

test('a kept add replaced since by a new row of the same name is left alone', async () => {
  const { repo, store, routineId, session, e, made, logged } = await keptAdd();
  store.removeExercise(routineId, store.rowsOf(routineId).findIndex(x => x.id === made.id));
  store.addExercises(routineId, ['Cable Fly']);
  store.workout.saveTemplate(store.dayName(routineId), store.rowsOf(routineId).map(x => x.exercise === 'Cable Fly' ? { ...x, target_sets: 6 } : x), routineId);
  const before = store.rowsOf(routineId), newer = before.find(x => x.exercise === 'Cable Fly')!;
  expect(newer.id).not.toBe(made.id);
  expect(chooseNote(repo, session.id, e.id, 'today')).toBe(false);
  expect(store.rowsOf(routineId)).toEqual(before);
  expect(setIds(store, e.id)).toEqual(logged);
}, 60000);

test('a kept swap replaced since by a new row of the same name is left alone, and the old row does not come back over it', async () => {
  const { repo, store, routineId, session, first, r, made, logged } = await keptSwap();
  store.swapExercise(routineId, 0, 'Cable Fly');
  store.swapExercise(routineId, 0, 'Dumbbell Bench Press');
  const before = store.rowsOf(routineId);
  expect(before[0].exercise).toBe('Dumbbell Bench Press');
  expect(before[0].id).not.toBe(made.id);
  expect(chooseNote(repo, session.id, r.id, 'today')).toBe(false);
  expect(store.rowsOf(routineId)).toEqual(before);
  expect(store.rowsOf(routineId).some(x => x.id === first.id)).toBe(false);
  expect(setIds(store, r.id)).toEqual(logged);
}, 60000);

test('an old kept swap note with no row id is refused as unproven, even when a row of that name is there', async () => {
  const { repo, store, routineId, session, r, logged } = await keptSwap();
  const note = kept(repo, session.id, r.id);
  const { rowId: _r, after: _a, ...old } = note.kept!;
  repo.localSave(`splitNote:${session.id}`, { ...splitNotes(repo, session.id), [r.id]: { ...note, kept: old } });
  // A newer row of the same name: the old note can't tell it from the one it made.
  store.workout.saveTemplate(store.dayName(routineId), store.rowsOf(routineId).map((x, i) => i === 0 ? { ...x, id: undefined, target_sets: 6 } : x), routineId);
  const before = store.rowsOf(routineId);
  expect(chooseNote(repo, session.id, r.id, 'today')).toBe('unproven');
  expect(store.rowsOf(routineId)).toEqual(before);
  expect(kept(repo, session.id, r.id).choice).toBe('split');
  expect(setIds(store, r.id)).toEqual(logged);
}, 60000);

test('an old kept add note with no row id is refused as unproven and removes nothing', async () => {
  const { repo, store, routineId, session, e, logged } = await keptAdd();
  const note = kept(repo, session.id, e.id);
  const { rowId: _r, after: _a, ...old } = note.kept!;
  repo.localSave(`splitNote:${session.id}`, { ...splitNotes(repo, session.id), [e.id]: { ...note, kept: old } });
  const before = store.rowsOf(routineId);
  expect(chooseNote(repo, session.id, e.id, 'today')).toBe('unproven');
  expect(store.rowsOf(routineId)).toEqual(before);
  expect(setIds(store, e.id)).toEqual(logged);
}, 60000);

test('a kept note with a row id but not what the save left is refused as unproven, even with the row unchanged', async () => {
  const { repo, store, routineId, session, r, logged } = await keptSwap();
  const note = kept(repo, session.id, r.id);
  const { after: _a, ...old } = note.kept!;
  repo.localSave(`splitNote:${session.id}`, { ...splitNotes(repo, session.id), [r.id]: { ...note, kept: old } });
  const before = store.rowsOf(routineId);
  expect(chooseNote(repo, session.id, r.id, 'today')).toBe('unproven');
  expect(store.rowsOf(routineId)).toEqual(before);
  expect(setIds(store, r.id)).toEqual(logged);
}, 60000);

test('a batch kept together goes back together, or not at all when one of its rows was changed since', async () => {
  const { repo, store, routineId, session } = await day();
  const have = store.rowsOf(routineId);
  const a = store.workout.addExercise(session.id, 'Cable Fly', 3), b = store.workout.addExercise(session.id, 'Pec Deck', 3);
  noteAdd(repo, session.id, a.id, 'b1');
  noteAdd(repo, session.id, b.id, 'b1');
  const logged = [logOne(store, a.id), logOne(store, b.id)];
  expect(chooseNote(repo, session.id, b.id, 'split')).toBe(true);
  const saved = store.rowsOf(routineId);
  expect(saved.map(r => r.exercise)).toEqual([...have.map(r => r.exercise), 'Cable Fly', 'Pec Deck']);
  // Cable Fly changed in the day since: Undo on the shared line leaves both in the day, both still saved.
  store.workout.saveTemplate(store.dayName(routineId), saved.map(x => x.exercise === 'Cable Fly' ? { ...x, target_sets: 6 } : x), routineId);
  const changed = store.rowsOf(routineId);
  expect(chooseNote(repo, session.id, b.id, 'today')).toBe(false);
  expect(store.rowsOf(routineId)).toEqual(changed);
  expect([kept(repo, session.id, a.id).choice, kept(repo, session.id, b.id).choice]).toEqual(['split', 'split']);
  expect([setIds(store, a.id), setIds(store, b.id)]).toEqual(logged);
  // Put back as kept: both come out together.
  store.workout.saveTemplate(store.dayName(routineId), changed.map(x => x.exercise === 'Cable Fly' ? { ...x, target_sets: saved.find(s => s.id === x.id)!.target_sets } : x), routineId);
  expect(chooseNote(repo, session.id, b.id, 'today')).toBe(true);
  expect(store.rowsOf(routineId)).toEqual(have);
  expect([kept(repo, session.id, a.id).choice, kept(repo, session.id, b.id).choice]).toEqual(['today', 'today']);
  expect([setIds(store, a.id), setIds(store, b.id)]).toEqual(logged);
}, 60000);

// Save to split after a swap (Cole, C-20261207-009): it changes the row the swap came from only while that row still
// reads exactly as it did at the swap. A row removed, made again or changed since is a newer edit: the day stays as it
// is, the line stays on Today only, and the workout's logged sets are never touched. Moving the row is no change.
/** A row as the phone keeps it (fields left unset are not stored). */
const asStored = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
async function todaySwap() {
  const d = await day();
  const first = d.store.rowsOf(d.routineId)[0];
  const entry = d.store.workout.entries(d.session.id).find(e => e.data.exercise === first.exercise)!;
  const r = d.store.workout.replaceExercise(entry.id, 'Dumbbell Bench Press', 'swap');
  noteSwap(d.repo, d.session.id, entry.id, r.id, first.exercise, first.id);
  return { ...d, first, r, logged: logOne(d.store, r.id) };
}
function refusedSave(d: Awaited<ReturnType<typeof todaySwap>>, answer: false | 'unproven') {
  const before = d.store.rowsOf(d.routineId);
  expect(chooseNote(d.repo, d.session.id, d.r.id, 'split')).toBe(answer);
  expect(d.store.rowsOf(d.routineId)).toEqual(before);
  expect(d.store.rowsOf(d.routineId).some(x => x.exercise === 'Dumbbell Bench Press')).toBe(false);
  expect(kept(d.repo, d.session.id, d.r.id)).toMatchObject({ choice: 'today' });
  expect(kept(d.repo, d.session.id, d.r.id).kept).toBeUndefined();
  expect(setIds(d.store, d.r.id)).toEqual(d.logged);
}

test('a swap records the row it came from, as it read at the swap', async () => {
  const { repo, session, first, r } = await todaySwap();
  expect(kept(repo, session.id, r.id)).toMatchObject({ kind: 'swap', choice: 'today', row: first.id, before: asStored(first) });
}, 60000);

test('Save to split after the row only moved swaps that row where it now is', async () => {
  const { repo, store, routineId, session, first, r, logged } = await todaySwap();
  const n = store.rowsOf(routineId).length;
  store.moveExercise(routineId, 0, n - 1);
  const others = store.rowsOf(routineId).slice(0, -1);
  expect(chooseNote(repo, session.id, r.id, 'split')).toBe(true);
  const now = store.rowsOf(routineId);
  expect(now.slice(0, -1)).toEqual(others);
  expect(now.at(-1)!.exercise).toBe('Dumbbell Bench Press');
  expect(now.some(x => x.id === first.id)).toBe(false);
  expect(kept(repo, session.id, r.id).choice).toBe('split');
  expect(setIds(store, r.id)).toEqual(logged);
}, 60000);

test('Save to split after the row was removed from the day adds nothing and stays today only', async () => {
  const d = await todaySwap();
  d.store.removeExercise(d.routineId, 0);
  refusedSave(d, false);
}, 60000);

test('Save to split after the row was made again under a new id leaves the newer row alone', async () => {
  const d = await todaySwap();
  d.store.removeExercise(d.routineId, 0);
  d.store.addExercises(d.routineId, [d.first.exercise]);
  expect(d.store.rowsOf(d.routineId).find(x => x.exercise === d.first.exercise)!.id).not.toBe(d.first.id);
  refusedSave(d, false);
}, 60000);

test('Save to split after the row was changed (same id, new sets and reps) keeps the newer targets', async () => {
  const d = await todaySwap();
  d.store.workout.saveTemplate(d.store.dayName(d.routineId), d.store.rowsOf(d.routineId).map(x => x.id === d.first.id ? { ...x, target_sets: 6, target_reps: 12 } : x), d.routineId);
  refusedSave(d, false);
  expect(d.store.rowsOf(d.routineId)[0]).toMatchObject({ id: d.first.id, exercise: d.first.exercise, target_sets: 6, target_reps: 12 });
}, 60000);

test('an old swap note that never recorded its row as it read is refused as unproven, even with the row unchanged', async () => {
  const d = await todaySwap();
  const { before: _b, ...old } = kept(d.repo, d.session.id, d.r.id);
  d.repo.localSave(`splitNote:${d.session.id}`, { ...splitNotes(d.repo, d.session.id), [d.r.id]: old });
  refusedSave(d, 'unproven');
  const { row: _r, ...older } = old;
  d.repo.localSave(`splitNote:${d.session.id}`, { ...splitNotes(d.repo, d.session.id), [d.r.id]: older });
  refusedSave(d, 'unproven');
}, 60000);

test('a swap of a swap keeps the first row as it read then, so a change in between is still caught', async () => {
  const { repo, store, routineId, session, first, r } = await todaySwap();
  const again = store.workout.replaceExercise(r.id, 'Machine Chest Press', 'swap');
  noteSwap(repo, session.id, r.id, again.id, 'Dumbbell Bench Press', null);
  expect(kept(repo, session.id, again.id)).toMatchObject({ kind: 'swap', from: first.exercise, row: first.id, before: asStored(first) });
  store.workout.saveTemplate(store.dayName(routineId), store.rowsOf(routineId).map(x => x.id === first.id ? { ...x, target_sets: 6 } : x), routineId);
  const before = store.rowsOf(routineId);
  expect(chooseNote(repo, session.id, again.id, 'split')).toBe(false);
  expect(store.rowsOf(routineId)).toEqual(before);
}, 60000);

test('a swap of an exercise already saved to the day records the saved row, and saving changes that row', async () => {
  const { repo, store, routineId, session, r, made } = await keptSwap();
  const again = store.workout.replaceExercise(r.id, 'Machine Chest Press', 'swap');
  noteSwap(repo, session.id, r.id, again.id, 'Dumbbell Bench Press', made.id);
  expect(kept(repo, session.id, again.id)).toMatchObject({ kind: 'swap', choice: 'today', row: made.id, before: asStored(made) });
  expect(chooseNote(repo, session.id, again.id, 'split')).toBe(true);
  expect(store.rowsOf(routineId)[0].exercise).toBe('Machine Chest Press');
}, 60000);
