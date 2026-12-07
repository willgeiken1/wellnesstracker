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
  noteSwap(repo, session.id, entry.id, r.id, first.exercise);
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
  noteSwap(repo, session.id, e.id, r.id, 'Cable Fly');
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
  noteSwap(repo, session.id, entry.id, r.id, first.exercise);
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
  noteSwap(repo, session.id, entry.id, r.id, first.exercise);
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
