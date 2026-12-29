// A workout that was never finished kept counting as going for days (Will, Dec 29: "every single time i open insight i have a
// workout going"). With no new set for four hours it is left open instead: nothing is lost, and only the person ends it.
// Made-up workouts on the real SQLite repository, and on the real sync engine and server functions for two phones.
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { DEVICE_A, OWNER_A } from '../../fixtures/sync';
import { localDay } from '../../src/core/workout/rules';
import { Repository } from '../../src/data/repository';
import { timeInId, validateRow } from '../../src/data/rows';
import { SyncEngine } from '../../src/data/sync/engine';
import { saveProfileUnit } from '../../src/features/onboarding/model';
import { LEFT_OPEN_AFTER_MS, WorkoutStore } from '../../src/data/workout/store';
import { serverDatabase, testTransport } from './pglite';
import { localDatabase } from './sqlite';

const MIN = 60_000, HOUR = 60 * MIN;
const START = new Date(2026, 10, 20, 17, 4).getTime(), LATER = START + 133 * HOUR;
const DEVICE_B = '20000000-0000-4000-8000-0000000000b2';
let now = START;
beforeEach(() => { now = START; jest.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => { jest.restoreAllMocks(); });

/** What Discard does (features/workout/logger/model.ts `discardSession`, which draws on the app's native parts). */
function discardSession(store: WorkoutStore, id: string) {
  store.repo.atomic(() => {
    for (const e of store.entries(id)) { for (const s of store.sets(e.id)) store.repo.remove('sets', s.id); store.repo.remove('entries', e.id); }
    store.repo.remove('sessions', id); store.recompute();
  });
}

const open: { close(): void }[] = [];
afterEach(() => { open.splice(0).forEach(o => o.close()); });
async function phone(device = DEVICE_A, owner = OWNER_A) {
  const local = await localDatabase(), repo = new Repository(local.db, owner, device, randomUUID);
  open.push(local.sqlite);
  /** Insight closed and opened again: nothing kept but what is on the phone. */
  const reopen = () => new WorkoutStore(new Repository(local.db, owner, device, randomUUID));
  return { repo, store: new WorkoutStore(repo), reopen };
}
/** A workout with two of its three sets logged, five and ten minutes in. */
function train(store: WorkoutStore) {
  now = START;
  const session = store.start(undefined, START), entry = store.addExercise(session.id, 'Pec Deck', 3);
  for (const i of [0, 1]) {
    now = START + (i + 1) * 5 * MIN;
    store.editDraft(entry.id, i, { weight: '100', reps: '8' });
    store.toggleDone(entry.id, i, now);
  }
  return { id: session.id, entry: entry.id };
}

describe('what is going when Insight opens', () => {
  test('nothing, with no workout', async () => {
    const { repo, reopen } = await phone();
    now = LATER;
    expect(reopen().active()).toBeUndefined();
    expect(reopen().leftOpen()).toBeUndefined();
    expect(repo.list('sessions')).toEqual([]);
  });
  test('nothing after Finish, and nothing after Discard', async () => {
    const a = await phone(), one = train(a.store);
    now = START + 20 * MIN;
    a.store.finish(one.id, { startedAt: START, finishedAt: a.store.endTime(one.id), notes: '' });
    expect(a.repo.get('sessions', one.id)!.data.duration_ms).toBe(20 * MIN);
    for (const at of [now, LATER]) { now = at; expect(a.reopen().active()).toBeUndefined(); expect(a.reopen().leftOpen()).toBeUndefined(); }
    const b = await phone(), two = train(b.store);
    discardSession(b.store, two.id);
    for (const at of [now, LATER]) { now = at; expect(b.reopen().active()).toBeUndefined(); expect(b.reopen().leftOpen()).toBeUndefined(); }
  });
  test('a workout really left running, up to four hours after its last set', async () => {
    const { store, reopen } = await phone(), { id, entry } = train(store);
    now = START + 10 * MIN + LEFT_OPEN_AFTER_MS - 1;
    expect(reopen().active()?.id).toBe(id);
    expect(reopen().leftOpen()).toBeUndefined();
    expect(reopen().sets(entry)).toHaveLength(2);
    // A long workout goes on for as long as sets are logged.
    store.editDraft(entry, 2, { weight: '100', reps: '6' }); store.toggleDone(entry, 2, now);
    now += LEFT_OPEN_AFTER_MS - 1;
    expect(reopen().active()?.id).toBe(id);
  });
  test('after four hours it is left open: kept whole, and no longer going', async () => {
    const { repo, store, reopen } = await phone(), { id, entry } = train(store);
    now = START + 10 * MIN + LEFT_OPEN_AFTER_MS;
    expect(reopen().active()).toBeUndefined();
    now = LATER;
    const after = reopen();
    expect(after.active()).toBeUndefined();
    expect(after.leftOpen()?.id).toBe(id);
    expect(after.sets(entry)).toHaveLength(2);
    expect(repo.get('sessions', id)!.data.finished_at).toBeNull();
  });
  test('looking around first keeps its sample workout going', async () => {
    const { store } = await phone(DEVICE_A, 'demo'), { id } = train(store);
    now = LATER;
    expect(store.active()?.id).toBe(id);
  });
  test('a new workout can be started beside it, and it is still there after', async () => {
    const { store } = await phone(), { id } = train(store);
    now = LATER;
    const next = store.start(undefined, LATER);
    expect(next.id).not.toBe(id);
    expect(store.active()?.id).toBe(next.id);
    expect(store.leftOpen()?.id).toBe(id);
  });
});

describe('what the person chooses', () => {
  test('Finish at last set saves it on its own day, to its last set, with every set', async () => {
    const { repo, store, reopen } = await phone(), { id, entry } = train(store);
    const before = store.sets(entry).map(s => s.data);
    now = LATER;
    store.finishAtLastSet(id);
    expect(repo.get('sessions', id)!.data).toMatchObject({ started_at: START, finished_at: START + 10 * MIN, duration_ms: 10 * MIN, day: localDay(new Date(START)) });
    expect(store.sets(entry).map(s => s.data)).toEqual(before);
    expect(reopen().active()).toBeUndefined();
    expect(reopen().leftOpen()).toBeUndefined();
    expect(reopen().history().map(s => s.id)).toEqual([id]);
  });
  test("the logger's own Finish ends it there too", async () => {
    const { store } = await phone(), { id } = train(store);
    now = START + HOUR;
    expect(store.endTime(id)).toBe(START + HOUR);
    now = LATER;
    expect(store.endTime(id)).toBe(START + 10 * MIN);
  });
  test('Keep going carries the clock on from the last set, and it stays going', async () => {
    const { store, reopen, repo } = await phone(), { id, entry } = train(store);
    now = LATER;
    store.keepGoing(id);
    expect(store.active()?.id).toBe(id);
    expect(repo.get('sessions', id)!.data).toMatchObject({ started_at: LATER - 10 * MIN, day: localDay(new Date(LATER)), finished_at: null });
    expect(store.sets(entry)).toHaveLength(2);
    now = LATER + 3 * HOUR;
    expect(reopen().active()?.id).toBe(id);
    now = LATER + LEFT_OPEN_AFTER_MS;
    expect(reopen().leftOpen()?.id).toBe(id);
  });
  test('left open again after Keep going, it still knows how long it ran', async () => {
    const { store, repo } = await phone(), { id } = train(store);
    now = LATER; store.keepGoing(id);
    now = LATER + 9 * HOUR;
    expect(store.leftOpen()?.id).toBe(id);
    expect(store.endTime(id) - Number(repo.get('sessions', id)!.data.started_at)).toBe(10 * MIN);
    store.keepGoing(id);
    expect(now - Number(repo.get('sessions', id)!.data.started_at)).toBeLessThanOrEqual(10 * MIN + 1000);
    store.finish(id, { startedAt: Number(repo.get('sessions', id)!.data.started_at), finishedAt: store.endTime(id), notes: '' });
    expect(Number(repo.get('sessions', id)!.data.duration_ms)).toBeGreaterThanOrEqual(10 * MIN);
  });
  test('a workout longer than the time away keeps its whole length when it is left open again', async () => {
    const { store, repo } = await phone(), s = store.start(undefined, START), e = store.addExercise(s.id, 'Squat', 4);
    // Six hours of sets, four hours away, then carried on: the moved start is before the last set.
    for (const [i, h] of [2, 4, 6].entries()) { now = START + h * HOUR; store.editDraft(e.id, i, { weight: '100', reps: '8' }); store.toggleDone(e.id, i, now); }
    now = START + 10 * HOUR; store.keepGoing(s.id);
    expect(repo.get('sessions', s.id)!.data.started_at).toBe(START + 4 * HOUR);
    now = START + 20 * HOUR;
    expect(store.leftOpen()?.id).toBe(s.id);
    store.finishAtLastSet(s.id);
    expect(repo.get('sessions', s.id)!.data.duration_ms).toBe(6 * HOUR);
  });
  test('logging a set in it carries it on the same way', async () => {
    const { store } = await phone(), { id, entry } = train(store);
    now = LATER;
    store.editDraft(entry, 2, { weight: '100', reps: '6' }); store.toggleDone(entry, 2, now);
    expect(store.active()?.id).toBe(id);
    expect(store.active()?.data.started_at).toBe(LATER - 10 * MIN);
    expect(store.sets(entry)).toHaveLength(3);
  });
  test('with no set logged there is no last set to finish at', async () => {
    const { store, repo } = await phone(), s = store.start(undefined, START);
    store.addExercise(s.id, 'Squat', 3);
    now = LATER;
    expect(store.leftOpen()?.id).toBe(s.id);
    expect(store.lastSetAt(s.id)).toBeUndefined();
    expect(() => store.finishAtLastSet(s.id)).toThrow();
    expect(repo.get('sessions', s.id)!.data.finished_at).toBeNull();
  });
});

describe('a change of unit', () => {
  test.each(['the profile', 'the exercise'] as const)('for %s keeps the load of a side logged in a workout left open beside a new one', async what => {
    const { repo, store } = await phone(); repo.save('profile', { name: 'Fixture', weight_unit: 'lb' });
    const s = store.start(undefined, START), e = store.addExercise(s.id, 'Dumbbell Row', 1);
    store.setUnilateral(e.id, true); store.editDraft(e.id, 0, { weight: '50', reps: '8' }); store.toggleSide(e.id, 0, 'left', START + MIN);
    now = LATER; store.start(undefined, LATER);
    if (what === 'the profile') saveProfileUnit(repo, 'kg');
    else store.preferences().saveMachine('Dumbbell Row', { text: '', unit_override: 'kg' }, 'lb');
    store.finishAtLastSet(s.id);
    expect(Number(store.sets(e.id)[0].data.weight_kg)).toBeCloseTo(22.7, 0);
  });
});

describe('the last set', () => {
  test('is when it was logged, not when it was edited or saved', async () => {
    const { store } = await phone(), { id, entry } = train(store);
    // A press on the Lock Screen at 12 minutes, saved when Insight next opens; then a weight fixed.
    now = LATER;
    store.editDraft(entry, 2, { weight: '100', reps: '6' }); store.toggleDone(entry, 2, START + 12 * MIN);
    store.editDraft(entry, 0, { weight: '105' });
    expect(store.lastSetAt(id)).toBe(START + 12 * MIN);
    expect(store.leftOpen()?.id).toBe(id);
  });
  test('of a workout from before Insight kept that time is its newest set, and stays so when it is edited or one is removed', async () => {
    const { repo, store } = await phone(), { id, entry } = train(store);
    repo.localSave(`draft:${entry}`, store.drafts(entry).map(({ loggedAt: _, ...d }) => d));
    now = LATER;
    const last = store.lastSetAt(id)!;
    expect(last).toBeGreaterThanOrEqual(START + 10 * MIN); expect(last).toBeLessThan(START + 11 * MIN);
    store.editDraft(entry, 1, { weight: '105' });
    expect(store.lastSetAt(id)).toBe(last);
    store.removeSet(entry, 0);
    expect(store.lastSetAt(id)).toBe(last);
    expect(store.leftOpen()?.id).toBe(id);
  });
  test('goes back when a set logged by mistake is taken off', async () => {
    const { store } = await phone(), { id, entry } = train(store);
    now = START + 2 * HOUR;
    store.editDraft(entry, 2, { weight: '100', reps: '6' }); store.toggleDone(entry, 2, now); store.toggleDone(entry, 2, now + MIN);
    now = LATER;
    expect(store.lastSetAt(id)).toBe(START + 10 * MIN);
  });
  test('of one side counts, and finishing keeps that side', async () => {
    const { store } = await phone(), s = store.start(undefined, START), e = store.addExercise(s.id, 'Dumbbell Row', 1);
    store.setUnilateral(e.id, true);
    store.editDraft(e.id, 0, { weight: '50', reps: '8' });
    now = START + 5 * MIN; store.toggleSide(e.id, 0, 'left', now);
    now = LATER;
    expect(store.lastSetAt(s.id)).toBe(START + 5 * MIN);
    store.finishAtLastSet(s.id);
    expect(store.sets(e.id)).toHaveLength(1);
  });
});

describe('two phones', () => {
  let db: PGlite;
  beforeAll(async () => { db = await serverDatabase(); });
  afterAll(async () => { await db?.close(); });
  test.each(['finished', 'discarded'] as const)('a workout %s on one never comes back, there or on the other', async how => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    const { id, entry } = train(a.store);
    await one.sync(); await two.sync();
    expect(b.store.active()?.id).toBe(id);
    now = LATER;
    expect(b.store.leftOpen()?.id).toBe(id);
    if (how === 'finished') a.store.finishAtLastSet(id); else discardSession(a.store, id);
    // The other phone still has the open copy, and syncs first, after and again.
    for (const engine of [two, one, two, one]) { now += MIN; await engine.sync(); }
    for (const p of [a, b]) {
      expect(p.reopen().active()).toBeUndefined();
      expect(p.reopen().leftOpen()).toBeUndefined();
      expect(p.reopen().sets(entry)).toHaveLength(how === 'finished' ? 2 : 0);
      expect(p.reopen().history().filter(s => s.id === id)).toHaveLength(how === 'finished' ? 1 : 0);
    }
  });
  // Before ids held their time, the set still at its own time, five minutes in, is the last one the other phone can be sure of.
  test.each([['now', 10], ['before the update', 5], ['before the update with an id that looks like a time', 5]])('a weight fixed days later is not a new set on the other phone, for sets logged %s', async (when, min) => {
    const a = await phone(), b = await phone(DEVICE_B);
    const looks = Math.floor((START + 290 * MIN) / 1000).toString(16);
    if (when !== 'now') jest.spyOn(a.repo, 'idAt').mockImplementation(() => when === 'before the update' ? randomUUID() : `${looks}${randomUUID().slice(8)}`);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    const { id, entry } = train(a.store);
    now = LATER; a.store.editDraft(entry, 1, { weight: '105' });
    await one.sync(); await two.sync();
    expect(b.store.sets(entry)).toHaveLength(2);
    expect(b.store.active()).toBeUndefined(); expect(b.store.leftOpen()?.id).toBe(id);
    b.store.finishAtLastSet(id);
    expect(b.repo.get('sessions', id)!.data.started_at).toBe(START);
    expect(Math.round(Number(b.repo.get('sessions', id)!.data.duration_ms) / MIN)).toBe(min);
    discardSession(b.store, id); await two.sync();
  });
  test.each([['unlogged', 0], ['edited', 1]])('a long workout whose earlier sets were %s keeps its last set on the other', async (_how, edits) => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    now = START;
    const s = a.store.start(undefined, START), e = a.store.addExercise(s.id, 'Squat', 4);
    for (const [i, h] of [1, 3, 5].entries()) { now = START + h * HOUR; a.store.editDraft(e.id, i, { weight: '100', reps: '8' }); a.store.toggleDone(e.id, i, now); }
    now += 2 * MIN;
    for (const i of [0, 1]) if (edits) a.store.editDraft(e.id, i, { weight: '105' }); else a.store.toggleDone(e.id, i, now);
    await one.sync(); await two.sync();
    now = START + 20 * HOUR; b.store.finishAtLastSet(s.id);
    const min = Number(b.repo.get('sessions', s.id)!.data.duration_ms) / MIN;
    expect(min).toBeGreaterThanOrEqual(5 * 60); expect(min).toBeLessThan(5 * 60 + 3);
    discardSession(b.store, s.id); await two.sync();
  });
  test('a set removed from another workout does not turn a fixed weight into a new set', async () => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    const older = a.store.start(undefined, START - 48 * HOUR), row = a.store.addExercise(older.id, 'Row', 1);
    a.store.editDraft(row.id, 0, { weight: '60', reps: '8' }); a.store.toggleDone(row.id, 0, START - 48 * HOUR + MIN);
    a.store.finish(older.id, { startedAt: START - 48 * HOUR, finishedAt: START - 47 * HOUR, notes: '' });
    now = START;
    const { id, entry } = train(a.store);
    now = START + 5 * HOUR; a.store.editDraft(entry, 1, { weight: '105' });
    now += MIN; a.store.toggleDone(row.id, 0, now);
    await one.sync(); await two.sync();
    now += MIN;
    expect(b.repo.list('sets', true).filter(r => r.deleted_at !== null).length).toBeGreaterThan(0);
    expect(b.store.wasLeftOpen(id)).toBe(true); expect(b.store.lastSetAt(id)).toBeLessThan(START + HOUR);
    discardSession(b.store, id); discardSession(b.store, older.id); await two.sync();
  });
  test('the time in the id wins over one kept wrongly on the phone, also when the edit came 40 days later', async () => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    const { id, entry } = train(a.store);
    now = START + 40 * 24 * HOUR; a.store.editDraft(entry, 1, { weight: '105' });
    await one.sync(); await two.sync();
    b.repo.localSave(`draft:${entry}`, b.store.drafts(entry).map(d => d.setId ? { ...d, loggedAt: now } : d));
    now += MIN;
    expect(b.store.wasLeftOpen(id)).toBe(true); expect(Math.round((b.store.lastSetAt(id)! - START) / MIN)).toBe(10);
    // Ids made this way pass the same checks as any other, and nothing else is read as one.
    const set = b.store.sets(entry)[1]!; expect(timeInId(set.id)).toBe(START + 10 * MIN); expect(() => validateRow(set)).not.toThrow();
    expect(timeInId(randomUUID())).toBeUndefined();
    discardSession(b.store, id); await two.sync();
  });
  test('a skipped set and one removed from another workout do not turn a fixed weight into a new set', async () => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    const older = a.store.start(undefined, START - 48 * HOUR), row = a.store.addExercise(older.id, 'Row', 1);
    a.store.editDraft(row.id, 0, { weight: '60', reps: '8' }); a.store.toggleDone(row.id, 0, START - 48 * HOUR + MIN);
    a.store.finish(older.id, { startedAt: START - 48 * HOUR, finishedAt: START - 47 * HOUR, notes: '' });
    now = START;
    const s = a.store.start(undefined, START), e = a.store.addExercise(s.id, 'Squat', 3);
    for (const [i, m] of [[0, 5], [2, 10]]) { now = START + m * MIN; a.store.editDraft(e.id, i, { weight: '100', reps: '8' }); a.store.toggleDone(e.id, i, now); }
    now = START + 5 * HOUR; a.store.editDraft(e.id, 2, { weight: '105' });
    now += MIN; a.store.toggleDone(row.id, 0, now);
    await one.sync(); await two.sync();
    now += MIN;
    expect(b.store.active()).toBeUndefined(); expect(b.store.wasLeftOpen(s.id)).toBe(true);
    expect(Math.round((b.store.lastSetAt(s.id)! - START) / MIN)).toBe(10);
    discardSession(b.store, s.id); discardSession(b.store, older.id); await two.sync();
  });
  test('a long workout carried on on one keeps its length on the other', async () => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    now = START;
    const s = a.store.start(undefined, START), e = a.store.addExercise(s.id, 'Squat', 4);
    for (const [i, h] of [2, 4, 6].entries()) { now = START + h * HOUR; a.store.editDraft(e.id, i, { weight: '100', reps: '8' }); a.store.toggleDone(e.id, i, now); }
    now = START + 10 * HOUR; a.store.keepGoing(s.id);
    await one.sync(); await two.sync();
    expect(b.store.active()?.id).toBe(s.id);
    now = START + 20 * HOUR; b.store.finishAtLastSet(s.id);
    expect(Math.round(Number(b.repo.get('sessions', s.id)!.data.duration_ms) / MIN)).toBe(6 * 60);
    discardSession(b.store, s.id); await two.sync();
  });
  test('a set logged on one keeps the workout going on the other', async () => {
    const a = await phone(), b = await phone(DEVICE_B);
    const one = new SyncEngine(a.repo, testTransport(db, OWNER_A)), two = new SyncEngine(b.repo, testTransport(db, OWNER_A));
    open.push(one, two);
    const { id, entry } = train(a.store);
    await one.sync(); await two.sync();
    now = START + 3 * HOUR;
    b.store.editDraft(entry, 2, { weight: '100', reps: '6' }); b.store.toggleDone(entry, 2, now);
    await two.sync(); await one.sync();
    now = START + 6 * HOUR;
    expect(a.store.active()?.id).toBe(id);
    // Fixing a weight the other phone logged isn't a new set.
    now = LATER;
    a.store.editDraft(entry, 2, { weight: '105' });
    expect(a.store.leftOpen()?.id).toBe(id);
    expect(a.store.lastSetAt(id)).toBeLessThan(START + 4 * HOUR);
    discardSession(a.store, id);
  });
});
