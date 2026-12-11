import { randomUUID } from 'node:crypto';
import { localDatabase } from './server/sqlite';
import { Repository } from '../src/data/repository';
import { DEVICE_A } from '../fixtures/sync';
import { SplitStore, presetFor } from '../src/features/splits/store';
import { PlanStore } from '../src/features/plans/store';
import { presetSizes, sizedPreset, splitPreset } from '../src/features/splits/presets';
jest.mock('expo-sqlite', () => require('./server/expo-sqlite-stub'));

// Editing a split on the Training page: removing, moving and copying days, rest days, a day's exercises, and several
// saved splits. Nothing a user made is deleted by these edits, and Undo puts each back. Made-up days only.
const MON = new Date(2026, 10, 23, 9), TUE = new Date(2026, 10, 24, 9), WED = new Date(2026, 10, 25, 9), THU = new Date(2026, 10, 26, 9), FRI = new Date(2026, 10, 27, 9);

async function ppl() {
  const { db } = await localDatabase();
  const store = new SplitStore(new Repository(db, 'demo', DEVICE_A, randomUUID));
  const p = presetFor(store, 'ppl')!;
  store.choose({ key: 'ppl', name: p.preset.name, mode: 'rotate', perWeek: 5, days: p.drafts, start: 0 }, MON);
  return { db, store };
}
const names = (s: SplitStore) => s.view(MON)!.days.map(d => d.rest ? 'Rest' : d.name);

test('a 6-day PPL becomes 3 days by removing the B days, and Undo puts one back', async () => {
  const { store } = await ppl();
  const legsB = store.view(MON)!.days[5].routineId;
  store.removeDay(3, MON);
  store.removeDay(3, MON);
  const undo = store.removeDay(3, MON);
  expect(names(store)).toEqual(['Push A', 'Pull A', 'Legs A']);
  // The template is kept: removing a day only takes it out of the split.
  expect(store.workout.repo.get('routines', legsB)?.deleted_at).toBeNull();
  expect(new PlanStore(store.repo).read().days).toHaveLength(3);
  undo();
  expect(names(store)).toEqual(['Push A', 'Pull A', 'Legs A', 'Legs B']);
}, 60000);

test('a copied day keeps each exercise set to one side at a time', async () => {
  const { store } = await ppl();
  const src = store.view(MON)!.days[0].routineId, rows = store.rowsOf(src);
  store.repo.localSave(`routineUnilateral:${rows[1].id}`, true);
  store.duplicateDay(0, 'Push A copy', MON);
  const copy = store.view(MON)!.days[1].routineId;
  const s = store.startDay(copy, MON.getTime());
  const flags = store.workout.entries(s.id).map(e => store.repo.localGet<boolean>(`unilateral:${e.id}`));
  expect(flags).toEqual(rows.map((_, i) => i === 1));
}, 60000);

test('moving a day keeps the day that is up', async () => {
  const { store } = await ppl();
  // Push A done on Monday: Pull A is up.
  const s = store.startDay(store.view(MON)!.days[0].routineId, MON.getTime());
  store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: MON.getTime() + 3_600_000 }, s.id);
  expect(store.view(TUE)!.days[store.view(TUE)!.now.focus].name).toBe('Pull A');
  store.moveDay(2, 1, TUE);
  expect(names(store).slice(0, 3)).toEqual(['Push A', 'Legs A', 'Pull A']);
  expect(store.view(TUE)!.days[store.view(TUE)!.now.focus].name).toBe('Pull A');
}, 60000);

test('duplicating a day copies its exercises under a new template, and Undo deletes the copy', async () => {
  const { store } = await ppl();
  const undo = store.duplicateDay(0, 'Push A copy', MON);
  const v = store.view(MON)!;
  expect(v.days[1].name).toBe('Push A copy');
  expect(v.days[1].routineId).not.toBe(v.days[0].routineId);
  expect(v.days[1].exercises.map(e => e.name)).toEqual(v.days[0].exercises.map(e => e.name));
  const copy = v.days[1].routineId;
  undo();
  expect(names(store)).toHaveLength(6);
  expect(store.workout.repo.get('routines', copy)?.deleted_at).not.toBeNull();
}, 60000);

test('duplicating a training day made a rest day copies its template too, so the copy can train again with its exercises', async () => {
  const { store } = await ppl();
  const src = store.view(MON)!.days[0].routineId, rows = store.rowsOf(src).map(r => r.exercise);
  store.setRest(0, true, '', MON);
  const undo = store.duplicateDay(0, 'Push A copy', MON);
  const copy = store.def()!.days[1];
  expect(copy.rest).toBe(true);
  expect(copy.routineId).not.toBe(src);
  expect(copy.routineId.startsWith('rest:')).toBe(false);
  expect(store.rowsOf(copy.routineId).map(r => r.exercise)).toEqual(rows);
  // The original keeps its own template.
  expect(store.rowsOf(src).map(r => r.exercise)).toEqual(rows);
  store.setRest(1, false, '', MON);
  expect(store.def()!.days[1].routineId).toBe(copy.routineId);
  expect(store.view(MON)!.days[1].exercises.map(e => e.name)).toEqual(rows);
  store.setRest(1, true, '', MON);
  undo();
  expect(names(store)).toHaveLength(6);
  expect(store.repo.get('routines', copy.routineId)?.deleted_at).not.toBeNull();
}, 60000);

test('duplicating a rest day added as one still copies it as a plain rest day', async () => {
  const { store } = await ppl();
  store.addRestDay(MON);
  const at = store.def()!.days.length - 1;
  store.duplicateDay(at, 'Rest copy', MON);
  const copy = store.def()!.days[at + 1];
  expect(copy.rest).toBe(true);
  expect(copy.routineId.startsWith('rest:')).toBe(true);
}, 60000);

test('a rest day in the order is passed by a day without training, and never starts a workout', async () => {
  const { store } = await ppl();
  for (let i = 0; i < 3; i++) store.removeDay(3, MON);
  store.addRestDay(MON);
  expect(names(store)).toEqual(['Push A', 'Pull A', 'Legs A', 'Rest']);
  // Not shown to the plan store, which only reads days with a template.
  expect(new PlanStore(store.repo).read().days).toHaveLength(3);
  // Push, Pull and Legs done Monday to Wednesday: Thursday is the rest day, and it starts nothing.
  const finish = (i: number, at: Date) => {
    const s = store.startDay(store.view(at)!.days[i].routineId, at.getTime());
    store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: at.getTime() + 3_600_000 }, s.id);
  };
  finish(0, MON); finish(1, TUE); finish(2, WED);
  const thu = store.view(THU)!;
  expect(thu.now.kind).toBe('rest');
  // Friday, with nothing trained on Thursday: the rest day is passed and Push A is up.
  const fri = store.view(FRI)!;
  expect(fri.days[fri.now.focus].name).toBe('Push A');
}, 60000);

test('the rest day that is up, made a training day, stays up under its new template, and Undo puts the rest day back', async () => {
  const { store } = await ppl();
  for (let i = 0; i < 3; i++) store.removeDay(3, MON);
  store.addRestDay(MON);
  const finish = (i: number, at: Date) => {
    const s = store.startDay(store.view(at)!.days[i].routineId, at.getTime());
    store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: at.getTime() + 3_600_000 }, s.id);
  };
  finish(0, MON); finish(1, TUE); finish(2, WED);
  const before = store.view(THU)!, restId = before.days[3].routineId, def = store.def(), state = store.repo.localGet('split:state');
  expect(before.now.kind).toBe('rest');
  const undo = store.setRest(3, false, 'Arms', THU);
  const after = store.view(THU)!;
  expect(after.days[3].routineId).not.toBe(restId);
  // Today is still that day, now with something to train, and nothing in the order was skipped.
  expect(after.now.kind).toBe('planned');
  expect(after.now.focus).toBe(3);
  expect(after.days[3].name).toBe('Arms');
  const made = after.days[3].routineId;
  expect(undo()).not.toBe(false);
  expect(store.def()).toEqual(def);
  expect(store.repo.localGet('split:state')).toEqual(state);
  expect(store.view(THU)!.now.kind).toBe('rest');
  expect(store.repo.get('routines', made)?.deleted_at).not.toBeNull();
}, 60000);

test("a day's exercises can be moved, swapped and removed, each with Undo", async () => {
  const { store } = await ppl();
  const day = store.view(MON)!.days[0];
  const order = () => store.view(MON)!.days[0].exercises.map(e => e.name);
  const first = order();
  const u1 = store.moveExercise(day.routineId, 0, 2);
  expect(order()).toEqual([first[1], first[2], first[0], ...first.slice(3)]);
  u1();
  expect(order()).toEqual(first);
  const u2 = store.swapExercise(day.routineId, 0, 'Dumbbell Bench Press');
  expect(order()[0]).toBe('Dumbbell Bench Press');
  u2();
  expect(order()).toEqual(first);
  const u3 = store.removeExercise(day.routineId, 1);
  expect(order()).toEqual([first[0], ...first.slice(2)]);
  u3();
  expect(order()).toEqual(first);
  store.addExercises(day.routineId, ['Cable Fly', first[0]]);
  expect(order()).toEqual([...first, 'Cable Fly']);
}, 60000);

test('choosing another split saves the old one, and switching back carries on where it was', async () => {
  const { store } = await ppl();
  const ul = presetFor(store, 'ul')!;
  store.choose({ key: 'ul', name: ul.preset.name, mode: 'rotate', perWeek: 4, days: ul.drafts, start: 0 }, TUE);
  expect(store.splits().map(s => [s.name, s.active])).toEqual([['Upper Lower', true], ['Push Pull Legs', false]]);
  const old = store.splits()[1].id;
  const undo = store.switchTo(old);
  expect(store.view(WED)!.def.name).toBe('Push Pull Legs');
  expect(names(store)).toHaveLength(6);
  expect(store.splits().map(s => s.name)).toEqual(['Push Pull Legs', 'Upper Lower']);
  undo();
  expect(store.view(WED)!.def.name).toBe('Upper Lower');
}, 60000);

test('PPL comes in 3 or 6 days, Upper Lower in 2 or 4', () => {
  expect(presetSizes('ppl')).toEqual([3, 6]);
  expect(presetSizes('ul')).toEqual([2, 4]);
  expect(presetSizes('fb')).toEqual([3]);
  const three = sizedPreset(splitPreset('ppl')!, 3);
  expect(three.days.map(d => d.name)).toEqual(['Push', 'Pull', 'Legs']);
  expect(three.perWeek).toBe(3);
  expect(sizedPreset(splitPreset('ppl')!, 6).days).toHaveLength(6);
});

test('saving the plan builder with nothing changed keeps rest days and the day that is up', async () => {
  const { store } = await ppl();
  for (let i = 0; i < 3; i++) store.removeDay(3, MON);
  store.addRestDay(MON);
  const s = store.startDay(store.view(MON)!.days[0].routineId, MON.getTime());
  store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: MON.getTime() + 3_600_000 }, s.id);
  const up = store.view(TUE)!.days[store.view(TUE)!.now.focus].name;
  // The builder holds the training days only.
  const train = store.view(TUE)!.days.filter(d => !d.rest);
  store.applyPlan({ mode: 'rotation', daysPerWeek: 5, days: train.map(d => ({ routineId: d.routineId, weekdays: [] })) });
  expect(names(store)).toEqual(['Push A', 'Pull A', 'Legs A', 'Rest']);
  expect(store.view(TUE)!.days[store.view(TUE)!.now.focus].name).toBe(up);
  // A day moved in the builder keeps the rest day after the day it followed.
  store.applyPlan({ mode: 'rotation', daysPerWeek: 5, days: [train[2], train[0], train[1]].map(d => ({ routineId: d.routineId, weekdays: [] })) });
  expect(names(store)).toEqual(['Legs A', 'Rest', 'Push A', 'Pull A']);
}, 60000);

test('switching to Set weekdays never gives a rest day a weekday', async () => {
  const { store } = await ppl();
  for (let i = 0; i < 3; i++) store.removeDay(3, MON);
  store.addRestDay(MON);
  store.setMode('weekdays');
  const def = store.def()!;
  expect(def.week.some(w => w >= 0)).toBe(true);
  expect(def.week.every(w => w < 0 || !def.days[w].rest)).toBe(true);
}, 60000);

test('picking a day after today is done carries the order on from it', async () => {
  const { store } = await ppl();
  const s = store.startDay(store.view(MON)!.days[0].routineId, MON.getTime());
  store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: MON.getTime() + 3_600_000 }, s.id);
  const later = new Date(MON.getTime() + 7_200_000);
  store.pickDay(5, later);
  // Legs B (the last day) is next, then the order wraps to Push A.
  const t = store.view(TUE)!;
  expect(t.days[t.now.focus].name).toBe('Legs B');
  const s2 = store.startDay(t.days[5].routineId, TUE.getTime());
  store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: TUE.getTime() + 3_600_000 }, s2.id);
  const w = store.view(WED)!;
  expect(w.days[w.now.focus].name).toBe('Push A');
}, 60000);

test('picking a day while a workout is going: it comes next, and finishing the workout keeps it next', async () => {
  const { store } = await ppl();
  const s = store.startDay(store.view(MON)!.days[0].routineId, MON.getTime());
  store.pickDay(3, new Date(MON.getTime() + 600_000));
  store.workout.repo.save('sessions', { ...store.workout.active()!.data, finished_at: MON.getTime() + 3_600_000 }, s.id);
  const t = store.view(TUE)!;
  expect(t.days[t.now.focus].name).toBe('Push B');
}, 60000);
