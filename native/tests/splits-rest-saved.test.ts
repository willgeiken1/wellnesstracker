import { randomUUID } from 'node:crypto';
import { localDatabase } from './server/sqlite';
import { Repository } from '../src/data/repository';
import { DEVICE_A } from '../fixtures/sync';
import { SplitStore, presetFor } from '../src/features/splits/store';
import { dismissNote, noteAdd, splitNotes, chooseNote } from '../src/features/splits/notes';
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));

// The refined split editor's three new edits: a day made a rest day and back, a saved split deleted, and the mid-workout
// strip put away. None of them deletes a template or a workout. Made-up days only.
const MON = new Date(2026, 10, 23, 9);

async function ppl() {
  const { db } = await localDatabase();
  const repo = new Repository(db, 'demo', DEVICE_A, randomUUID), store = new SplitStore(repo);
  const p = presetFor(store, 'ppl')!;
  store.choose({ key: 'ppl', name: p.preset.name, mode: 'rotate', perWeek: 5, days: p.drafts, start: 0 }, MON);
  return { repo, store };
}
const names = (s: SplitStore) => s.view(MON)!.days.map(d => d.rest ? 'Rest' : d.name);

test('a day made a rest day keeps its place and its exercises, and training it again brings them back', async () => {
  const { store } = await ppl();
  const pull = store.view(MON)!.days[1], rows = store.rowsOf(pull.routineId).map(r => r.exercise);
  store.setRest(1, true, '', MON);
  expect(names(store)).toEqual(['Push A', 'Rest', 'Legs A', 'Push B', 'Pull B', 'Legs B']);
  expect(store.workout.repo.get('routines', pull.routineId)?.deleted_at).toBeNull();
  store.setRest(1, false, '', MON);
  expect(names(store)[1]).toBe('Pull A');
  expect(store.rowsOf(store.view(MON)!.days[1].routineId).map(r => r.exercise)).toEqual(rows);
}, 60000);

test('Undo puts a rested day back as it was', async () => {
  const { store } = await ppl();
  const undo = store.setRest(0, true, '', MON);
  expect(names(store)[0]).toBe('Rest');
  undo();
  expect(names(store)).toEqual(['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B']);
}, 60000);

test('an added rest day made a training day gets an empty day of its own, which Undo deletes', async () => {
  const { store } = await ppl();
  const at = store.addRestDay(MON);
  expect(store.view(MON)!.days[at].rest).toBe(true);
  const undo = store.setRest(at, false, 'Arms', MON);
  const d = store.view(MON)!.days[at];
  expect(d.rest).toBeFalsy();
  expect(d.name).toBe('Arms');
  expect(store.rowsOf(d.routineId)).toEqual([]);
  undo();
  expect(store.view(MON)!.days[at].rest).toBe(true);
  expect(store.workout.repo.get('routines', d.routineId)?.deleted_at).not.toBeNull();
}, 60000);

test('in Set weekdays a day made a rest day gives up its weekdays', async () => {
  const { store } = await ppl();
  store.setMode('weekdays');
  store.setWeekday(0, 0); store.setWeekday(3, 0); store.setWeekday(1, 1);
  store.setRest(0, true, '', MON);
  const week = store.view(MON)!.def.week;
  expect(week[0]).toBe(-1);
  expect(week[3]).toBe(-1);
  expect(week[1]).toBe(1);
}, 60000);

test('a rest day has no name of its own', async () => {
  const { store } = await ppl();
  const at = store.addRestDay(MON);
  expect(store.view(MON)!.days[at].name).toBe('');
}, 60000);

test('deleting a saved split keeps the one in use and every template, and Undo puts it back', async () => {
  const { store } = await ppl();
  const first = store.splits()[0];
  const p = presetFor(store, 'ul')!;
  store.choose({ key: 'x', name: 'Second', mode: 'rotate', perWeek: 4, days: p.drafts, start: 0 }, MON);
  const saved = store.splits().find(s => !s.active)!;
  expect(saved.id).toBe(first.id);
  const kept = store.view(MON)!.days.map(d => d.routineId);
  const undo = store.removeSaved(saved.id);
  expect(store.splits().map(s => s.name)).toEqual(['Second']);
  // The split in use can never be removed this way.
  store.removeSaved(store.splits()[0].id);
  expect(store.splits()).toHaveLength(1);
  for (const id of kept) expect(store.workout.repo.get('routines', id)?.deleted_at).toBeNull();
  undo();
  expect(store.splits().map(s => s.name)).toEqual(['Second', first.name]);
}, 60000);

test('putting the strip away keeps the change for today only and hides it', async () => {
  const { repo, store } = await ppl();
  const day = store.view(MON)!.days[0];
  const s = store.startDay(day.routineId, MON.getTime());
  const e = store.workout.addExercise(s.id, 'Cable Curl', 3);
  noteAdd(repo, s.id, e.id);
  dismissNote(repo, s.id, e.id);
  expect(splitNotes(repo, s.id)[e.id]).toMatchObject({ choice: 'today', dismissed: true });
  expect(store.rowsOf(day.routineId).map(r => r.exercise)).not.toContain('Cable Curl');
  // A note already kept in the split is not put away this way.
  const f = store.workout.addExercise(s.id, 'Hammer Curl', 3);
  noteAdd(repo, s.id, f.id);
  chooseNote(repo, s.id, f.id, 'split');
  dismissNote(repo, s.id, f.id);
  expect(splitNotes(repo, s.id)[f.id].dismissed).toBeUndefined();
}, 60000);
