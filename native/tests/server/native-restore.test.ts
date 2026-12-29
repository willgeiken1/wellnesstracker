import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { sqliteClient } from './sqlite';
import migrations from '../../src/data/migrations';
import { Repository } from '../../src/data/repository';
import { createPhoneBackup } from '../../src/phone-only/backup';
import { commitImport, commitPendingAccountImport, nativeBackup, nativeBackupPlan, previewImport, restoreNativeLocal } from '../../src/features/importer/local';
import { DEVICE_A, OWNER_A, OWNER_B } from '../../fixtures/sync';
import { createLocalRoutinesStore, readStoredRoutines } from '../../src/features/routines/store';

/** Photo files are kept in their own test; this restore holds no photo addresses. */
const noPhotos = { names: () => null, settle: () => {} };
const ids = { custom: '30000000-0000-4000-8000-000000000011', plan: '30000000-0000-4000-8000-000000000012', pause: '30000000-0000-4000-8000-000000000013', session: '30000000-0000-4000-8000-000000000014' };
/** A backup made on another phone, signed out, holding the rows that save writes. */
async function backupOf(save: (r: Repository) => void, local: Record<string, unknown>) {
  const { sqlite, repo } = await setup();
  try { save(repo); return { ...nativeBackup(JSON.parse(createPhoneBackup(repo)))!, local }; } finally { sqlite.close(); }
}
async function setup() {
  const sqlite = new DatabaseSync(':memory:');
  const db = drizzle(sqliteClient(sqlite));
  await migrate(db, migrations);
  let n = 100;
  const repo = new Repository(db, 'guest', DEVICE_A, () => `30000000-0000-4000-8000-000000000${n++}`);
  return { sqlite, repo };
}

test('a Replace restore from this app\'s own backup keeps its custom exercises, split and breaks', async () => {
  const { sqlite, repo } = await setup();
  try {
    repo.save('custom_exercises', { name: 'Fixture press' }, ids.custom);
    repo.save('plans', { mode: 'fixed', days_per_week: 4 }, ids.plan);
    repo.save('pauses', { start_day: '2026-01-02', end_day: '2026-01-09' }, ids.pause);
    repo.save('sessions', {}, ids.session);
    const backup = nativeBackup(JSON.parse(createPhoneBackup(repo)))!;
    const plan = nativeBackupPlan(backup);
    expect(plan.rows.map(r => r.table)).toEqual(expect.arrayContaining(['custom_exercises', 'plans', 'pauses', 'sessions']));
    commitImport(repo, previewImport(repo, plan, 'replace', true), true, true);
    expect(repo.get('custom_exercises', ids.custom)?.deleted_at).toBeNull();
    expect(repo.get('plans', ids.plan)?.data.days_per_week).toBe(4);
    expect(repo.get('pauses', ids.pause)?.data.end_day).toBe('2026-01-09');
    expect(repo.get('sessions', ids.session)?.deleted_at).toBeNull();
  } finally { sqlite.close(); }
});

test('a web app import still refuses the tables only this app writes', async () => {
  const { sqlite, repo } = await setup();
  try {
    const plan = { version: 1 as const, rows: [{ table: 'plans', id: ids.plan, data: { mode: 'fixed' } }], issues: [], unmapped: [], legacy: {} };
    expect(() => previewImport(repo, plan, 'merge')).toThrow('Invalid import table.');
  } finally { sqlite.close(); }
});

test('Replace puts the file\'s phone-side details back over the phone\'s, and a merge keeps the phone\'s', async () => {
  const { sqlite, repo } = await setup();
  try {
    const backup = { format: 'insight-phone-only' as const, version: 1 as const, rows: {}, local: { timer: { seconds: 90 }, 'unilateral:fixture': true, pwaImportedIds: ['x'], foodAi: { synthetic: true } } };
    repo.localSave('timer', { seconds: 30 });
    repo.localSave('unilateral:fixture', false);
    repo.localSave('pwaImportedIds', ['kept']);
    restoreNativeLocal(repo, backup, new Set(), 'merge', noPhotos);
    expect(repo.localGet('timer')).toEqual({ seconds: 30 });
    expect(repo.localGet('unilateral:fixture')).toBe(false);
    restoreNativeLocal(repo, backup, new Set(), 'replace', noPhotos);
    expect(repo.localGet('timer')).toEqual({ seconds: 90 });
    expect(repo.localGet('unilateral:fixture')).toBe(true);
    // The importer's own bookkeeping and AI photos are never taken from the file.
    expect(repo.localGet('pwaImportedIds')).toEqual(['kept']);
    expect(repo.localGet('foodAi')).toBeUndefined();
  } finally { sqlite.close(); }
});

test('a backup restored while signed out follows the first account with its custom exercises, split and breaks', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    let n = 500;
    const account = new Repository(db, '20000000-0000-4000-8000-000000000001', DEVICE_A, () => `30000000-0000-4000-8000-000000000${n++}`);
    const from = new Repository(db, 'guest', DEVICE_A, () => '30000000-0000-4000-8000-000000000099');
    from.save('custom_exercises', { name: 'Fixture press' }, ids.custom);
    from.save('plans', { mode: 'fixed', days_per_week: 4 }, ids.plan);
    from.save('pauses', { start_day: '2026-01-02', end_day: '2026-01-09' }, ids.pause);
    const plan = nativeBackupPlan(nativeBackup(JSON.parse(createPhoneBackup(from)))!);
    commitImport(guest, previewImport(guest, plan, 'merge', true), true);
    expect(commitPendingAccountImport(guest, account)).toBe(3);
    expect(account.get('custom_exercises', ids.custom)?.data.name).toBe('Fixture press');
    expect(account.get('plans', ids.plan)?.data.days_per_week).toBe(4);
    expect(account.get('pauses', ids.pause)?.data.end_day).toBe('2026-01-09');
    // It goes once.
    expect(guest.localGet('pwaPendingAccountPlan')).toBeNull();
    expect(commitPendingAccountImport(guest, account)).toBeNull();
  } finally { sqlite.close(); }
});

test('an interrupted signed-out restore rolls back, retries once and leaves the next account alone', async () => {
  const backup = await backupOf(r => r.save('sessions', { name: 'Fixture workout' }, ids.session), { timer: { seconds: 90 } });
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    let n = 500;
    const nextId = () => `30000000-0000-4000-8000-000000000${n++}`;
    const first = new Repository(db, OWNER_A, DEVICE_A, nextId);
    const other = new Repository(db, OWNER_B, DEVICE_A, nextId);
    other.save('sessions', { name: 'Other workout' }, ids.session);
    other.localSave('timer', { seconds: 30 });
    const otherQueue = other.pending();
    expect(otherQueue.map(p => p.row.id)).toEqual([ids.session]);
    commitImport(guest, previewImport(guest, nativeBackupPlan(backup), 'merge', true), true);
    restoreNativeLocal(guest, backup, new Set(), 'merge', noPhotos);

    // Interrupt the last cleanup write, after the account rows and local details have been staged.
    const save = guest.localSave.bind(guest);
    let interrupted = false;
    const cleanup = jest.spyOn(guest, 'localSave').mockImplementation((key, value) => {
      save(key, value);
      if (key === 'pwaPendingAccountLocal' && value === null) {
        interrupted = true;
        throw new Error('Synthetic interruption');
      }
    });
    try { expect(() => commitPendingAccountImport(guest, first)).toThrow(); }
    finally { cleanup.mockRestore(); }
    expect(interrupted).toBe(true);
    expect(first.list('sessions', true)).toEqual([]);
    expect(first.localGet('timer')).toBeUndefined();
    expect(first.pending()).toEqual([]);

    expect(commitPendingAccountImport(guest, first)).toBe(1);
    expect(first.get('sessions', ids.session)?.data.name).toBe('Fixture workout');
    expect(first.pending().map(p => [p.row.owner_id, p.row.id])).toEqual([[OWNER_A, ids.session]]);
    expect(first.localGet('timer')).toEqual({ seconds: 90 });
    expect(commitPendingAccountImport(guest, other)).toBeNull();
    expect(other.get('sessions', ids.session)?.data.name).toBe('Other workout');
    expect(other.localGet('timer')).toEqual({ seconds: 30 });
    expect(other.pending()).toEqual(otherQueue);
  } finally { sqlite.close(); }
});

test('a merge adds the records of a water, routine or body history that only the file has, and keeps the phone\'s own', async () => {
  const { sqlite, repo } = await setup();
  try {
    const drink = (id: string, oz: number) => ({ id, c: 'glass', name: 'Glass', oz, icon: 'glass', at: 1 });
    repo.localSave('foodWater', { v: 1, unit: 'ml', goal: 3, containers: [], log: { '2026-01-10': [drink('w2', 8)] } });
    repo.localSave('progressBodyFat', [{ day: '2026-01-10', pct: 20 }]);
    repo.localSave('routines', { v: 1, routines: [{ id: 'r1', name: 'Morning' }], hidden: [], items: [{ id: 'i1', name: 'Fixture vitamin' }], log: { '2026-01-10': { i1: 'd' } } });
    const backup = { format: 'insight-phone-only' as const, version: 1 as const, rows: {}, local: {
      foodWater: { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-09': [drink('w1', 16)], '2026-01-10': [drink('w2', 99), drink('w3', 12)] } },
      progressBodyFat: [{ day: '2026-01-09', pct: 21 }, { day: '2026-01-10', pct: 25 }],
      routines: { v: 1, routines: [{ id: 'r1', name: 'Renamed' }, { id: 'r2', name: 'Evening' }], hidden: [], items: [{ id: 'i2', name: 'Fixture tea' }],
        log: { '2026-01-09': { i1: 'd' }, '2026-01-10': { i1: 's', i2: 'd' } } },
    } };
    restoreNativeLocal(repo, backup, new Set(), 'merge', noPhotos);
    expect(repo.localGet('foodWater')).toEqual({ v: 1, unit: 'ml', goal: 3, containers: [],
      log: { '2026-01-10': [drink('w2', 8), drink('w3', 12)], '2026-01-09': [drink('w1', 16)] } });
    expect(repo.localGet('progressBodyFat')).toEqual([{ day: '2026-01-10', pct: 20 }, { day: '2026-01-09', pct: 21 }]);
    expect(repo.localGet('routines')).toEqual({ v: 1, routines: [{ id: 'r1', name: 'Morning' }, { id: 'r2', name: 'Evening' }], hidden: [],
      items: [{ id: 'i1', name: 'Fixture vitamin' }, { id: 'i2', name: 'Fixture tea' }],
      log: { '2026-01-10': { i1: 'd', i2: 'd' }, '2026-01-09': { i1: 'd' } } });
  } finally { sqlite.close(); }
});

/* Routines live in the phone's own daily_* tables. These restores go through the Routines store, as the app does. */
const fixtureItem = (name: string) => ({ name, type: 'Supplement' as const, kind: 'check' as const, amt: null, unit: '', routines: ['morning'], time: 8, hand: '', mixed: '', note: null });

test('a merge keeps the routines kept in the tables and adds the ones only the file has', async () => {
  const { sqlite, repo } = await setup();
  try {
    const store = createLocalRoutinesStore(repo);
    const { item: mine } = store.addItem(fixtureItem('Fixture vitamin'));
    store.toggleDone(mine.id);
    expect(repo.localGet('routines')).toBeFalsy();
    const theirs = { ...readStoredRoutines(repo)!, items: [{ ...readStoredRoutines(repo)!.items[0], id: 'ifile', name: 'Fixture tea' }], log: {} };
    restoreNativeLocal(repo, { format: 'insight-phone-only', version: 1, rows: {}, local: { routines: theirs } }, new Set(), 'merge', noPhotos);
    const after = createLocalRoutinesStore(repo).read();
    expect(after.items.map(i => i.name)).toEqual(['Fixture vitamin', 'Fixture tea']);
    expect(Object.values(after.log).flatMap(m => Object.keys(m))).toEqual([mine.id]);
    expect(repo.localGet('routines')).toBeFalsy();
  } finally { sqlite.close(); }
});

test('a backup made after the move to the tables brings the routines back, and a Replace without them clears the tables', async () => {
  const made = await setup(), fresh = await setup();
  try {
    createLocalRoutinesStore(made.repo).addItem(fixtureItem('Fixture vitamin'));
    const backup = nativeBackup(JSON.parse(createPhoneBackup(made.repo)))!;
    expect(backup.local.routines).toBeTruthy();
    restoreNativeLocal(fresh.repo, backup, new Set(), 'merge', noPhotos);
    expect(createLocalRoutinesStore(fresh.repo).read().items.map(i => i.name)).toEqual(['Fixture vitamin']);
    restoreNativeLocal(fresh.repo, { ...backup, local: {} }, new Set(), 'replace', noPhotos);
    expect(createLocalRoutinesStore(fresh.repo).read().items).toEqual([]);
  } finally { made.sqlite.close(); fresh.sqlite.close(); }
});

test('a backup restored while signed out brings its phone-side details to the first account, but not its photo addresses', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    const account = new Repository(db, '20000000-0000-4000-8000-000000000002', DEVICE_A, () => '30000000-0000-4000-8000-000000000777');
    const backup = { format: 'insight-phone-only' as const, version: 1 as const, rows: {}, local: {
      progressNeck: [{ day: '2026-01-09', cm: 38 }], timer: { seconds: 90 },
      progressPhotos: [{ id: 'p1', uri: 'file:///docs/progress-photos/p1.jpg' }], profilePhoto: 'file:///docs/profile-photo/a1.jpg',
    } };
    const plan = nativeBackupPlan(backup);
    commitImport(guest, previewImport(guest, plan, 'merge', true), true);
    restoreNativeLocal(guest, backup, new Set(), 'merge', noPhotos);
    account.localSave('timer', { seconds: 30 });
    commitPendingAccountImport(guest, account);
    expect(account.localGet('progressNeck')).toEqual([{ day: '2026-01-09', cm: 38 }]);
    expect(account.localGet('timer')).toEqual({ seconds: 30 });
    expect(account.localGet('progressPhotos')).toBeUndefined();
    expect(account.localGet('profilePhoto')).toBeUndefined();
    expect(guest.localGet('pwaPendingAccountLocal')).toBeNull();
  } finally { sqlite.close(); }
});

test('a Replace updates a Routines screen that is already open, so its next tap keeps the Replace', async () => {
  for (const local of [{}, { routines: { v: 1, routines: [], hidden: [], items: [], log: {} } }]) {
    const { sqlite, repo } = await setup();
    try {
      const open = createLocalRoutinesStore(repo);
      const { item } = open.addItem(fixtureItem('Fixture vitamin'));
      let told = 0;
      open.subscribe(() => { told++; });
      // A file without routines, and one whose routines are empty of everything.
      restoreNativeLocal(repo, { format: 'insight-phone-only', version: 1, rows: {}, local }, new Set(), 'replace', noPhotos);
      expect(told).toBeGreaterThan(0);
      expect(open.read().items).toEqual([]);
      open.toggleDone(item.id);
      expect(createLocalRoutinesStore(repo).read().items).toEqual([]);
    } finally { sqlite.close(); }
  }
});

test('routines restored while signed out reach the first account after the Routines tab took them into the tables', async () => {
  const made = await setup(), { sqlite, repo: guest } = await setup();
  try {
    createLocalRoutinesStore(made.repo).addItem(fixtureItem('Fixture vitamin'));
    const backup = nativeBackup(JSON.parse(createPhoneBackup(made.repo)))!;
    commitImport(guest, previewImport(guest, nativeBackupPlan(backup), 'merge', true), true);
    restoreNativeLocal(guest, backup, new Set(), 'merge', noPhotos);
    // Opening the tab moves the document into the guest's tables and clears the key.
    expect(createLocalRoutinesStore(guest).read().items.map(i => i.name)).toEqual(['Fixture vitamin']);
    expect(guest.localGet('routines')).toBeFalsy();
    const account = new Repository(drizzle(sqliteClient(sqlite)), '20000000-0000-4000-8000-000000000002', DEVICE_A, () => '30000000-0000-4000-8000-000000000778');
    commitPendingAccountImport(guest, account);
    expect(createLocalRoutinesStore(account).read().items.map(i => i.name)).toEqual(['Fixture vitamin']);
  } finally { made.sqlite.close(); sqlite.close(); }
});

test('a merge keeps one copy of a routine the phone shows that the file still has hidden, and the other way round', async () => {
  const { sqlite, repo } = await setup();
  try {
    repo.localSave('routines', { v: 1, routines: [{ id: 'r1', name: 'Morning' }], hidden: [{ id: 'r2', name: 'Evening', sub: '' }], items: [], log: {} });
    const backup = { format: 'insight-phone-only' as const, version: 1 as const, rows: {}, local: {
      routines: { v: 1, routines: [{ id: 'r2', name: 'Evening' }, { id: 'r3', name: 'Noon' }], hidden: [{ id: 'r1', name: 'Morning', sub: '' }, { id: 'r4', name: 'Late', sub: '' }], items: [], log: {} },
    } };
    restoreNativeLocal(repo, backup, new Set(), 'merge', noPhotos);
    const merged = repo.localGet<{ routines: { id: string }[]; hidden: { id: string }[] }>('routines')!;
    expect(merged.routines.map(r => r.id)).toEqual(['r1', 'r3']);
    expect(merged.hidden.map(r => r.id)).toEqual(['r2', 'r4']);
  } finally { sqlite.close(); }
});

test('two backups merged in while signed out both follow the first account, rows and histories alike', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    const account = new Repository(db, '20000000-0000-4000-8000-000000000003', DEVICE_A, () => '30000000-0000-4000-8000-000000000888');
    const drink = (id: string, oz: number) => ({ id, c: 'glass', name: 'Glass', oz, icon: 'glass', at: 1 });
    const restore = async (rows: (r: Repository) => void, local: Record<string, unknown>) => {
      const backup = await backupOf(rows, local);
      commitImport(guest, previewImport(guest, nativeBackupPlan(backup), 'merge', true), true);
      restoreNativeLocal(guest, backup, new Set(), 'merge', noPhotos);
    };
    await restore((r) => r.save('custom_exercises', { name: 'Fixture press' }, ids.custom),
      { foodWater: { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-09': [drink('w1', 16)] } }, timer: { seconds: 90 } });
    await restore((r) => r.save('plans', { mode: 'fixed', days_per_week: 4 }, ids.plan),
      { foodWater: { v: 1, unit: 'ml', goal: 3, containers: [], log: { '2026-01-10': [drink('w2', 8)] } }, timer: { seconds: 30 } });
    expect(commitPendingAccountImport(guest, account)).toBe(2);
    expect(account.get('custom_exercises', ids.custom)?.data.name).toBe('Fixture press');
    expect(account.get('plans', ids.plan)?.data.days_per_week).toBe(4);
    // The first file's settings stay, as they did on the phone, and both days of water come.
    expect(account.localGet('foodWater')).toEqual({ v: 1, unit: 'oz', goal: 2, containers: [],
      log: { '2026-01-09': [drink('w1', 16)], '2026-01-10': [drink('w2', 8)] } });
    expect(account.localGet('timer')).toEqual({ seconds: 90 });
  } finally { sqlite.close(); }
});

test('a Replace while signed out leaves only its own file waiting for the account', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    const account = new Repository(db, '20000000-0000-4000-8000-000000000004', DEVICE_A, () => '30000000-0000-4000-8000-000000000889');
    const first = await backupOf((r) => r.save('custom_exercises', { name: 'Fixture press' }, ids.custom), { progressNeck: [{ day: '2026-01-09', cm: 38 }] });
    commitImport(guest, previewImport(guest, nativeBackupPlan(first), 'merge', true), true);
    restoreNativeLocal(guest, first, new Set(), 'merge', noPhotos);
    const second = await backupOf((r) => r.save('plans', { mode: 'fixed', days_per_week: 4 }, ids.plan), { progressNeck: [{ day: '2026-01-10', cm: 37 }] });
    commitImport(guest, previewImport(guest, nativeBackupPlan(second), 'replace', true), true, true);
    restoreNativeLocal(guest, second, new Set(), 'replace', noPhotos);
    expect(commitPendingAccountImport(guest, account)).toBe(1);
    expect(account.get('custom_exercises', ids.custom)).toBeUndefined();
    expect(account.get('plans', ids.plan)?.data.days_per_week).toBe(4);
    expect(account.localGet('progressNeck')).toEqual([{ day: '2026-01-10', cm: 37 }]);
  } finally { sqlite.close(); }
});

test('a drink removed after a signed-out restore stays removed when the first account takes the restore', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    const account = new Repository(db, '20000000-0000-4000-8000-000000000005', DEVICE_A, () => '30000000-0000-4000-8000-000000000890');
    const drink = (id: string, oz: number) => ({ id, c: 'glass', name: 'Glass', oz, icon: 'glass', at: 1 });
    const backup = await backupOf((r) => r.save('custom_exercises', { name: 'Fixture press' }, ids.custom),
      { foodWater: { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-09': [drink('w1', 16), drink('w2', 8)] } },
        progressNeck: [{ day: '2026-01-09', cm: 38 }] });
    commitImport(guest, previewImport(guest, nativeBackupPlan(backup), 'merge', true), true);
    restoreNativeLocal(guest, backup, new Set(), 'merge', noPhotos);
    // After the restore, still signed out: one drink taken back, and the neck history cleared.
    guest.localSave('foodWater', { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-09': [drink('w1', 16)] } });
    guest.localSave('progressNeck', null);
    commitPendingAccountImport(guest, account);
    expect(account.localGet('foodWater')).toEqual({ v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-09': [drink('w1', 16)] } });
    expect(account.localGet('progressNeck')).toBeUndefined();
  } finally { sqlite.close(); }
});

test('Replace from a backup made before any water, routine or measurement clears those histories, and a merge keeps them', async () => {
  const { sqlite, repo } = await setup();
  try {
    const history = { foodWater: { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-10': [{ id: 'w1', oz: 8 }] } },
      routines: { v: 1, routines: [{ id: 'r1', name: 'Morning' }], hidden: [], items: [], log: {} },
      progressNeck: [{ day: '2026-01-10', cm: 38 }], progressBodyFat: [{ day: '2026-01-10', pct: 20 }] };
    const older = { format: 'insight-phone-only' as const, version: 1 as const, rows: {}, local: { timer: { seconds: 90 } } };
    for (const [key, value] of Object.entries(history)) repo.localSave(key, value);
    repo.localSave('settings-fixture', { on: true });
    const plan = { 'split:def': { v: 1, key: 'ul', name: 'Fixture split', days: [] }, 'split:state': { focus: 0 }, 'plans:definition': { days: [] },
      'plans:name': 'Fixture plan', 'draft:30000000-0000-4000-8000-000000000555': [{ weight: '50', reps: '5' }] };
    for (const [key, value] of Object.entries(plan)) repo.localSave(key, value);
    restoreNativeLocal(repo, older, new Set(), 'merge', noPhotos);
    for (const [key, value] of Object.entries(history)) expect(repo.localGet(key)).toEqual(value);
    restoreNativeLocal(repo, older, new Set(), 'replace', noPhotos);
    for (const key of Object.keys(history)) expect(repo.localGet(key)).toBeNull();
    // The split, the plan's days and a workout's unsaved sets the file never had go too.
    for (const key of Object.keys(plan)) expect(repo.localGet(key)).toBeNull();
    expect(repo.localGet('timer')).toEqual({ seconds: 90 });
    // A detail that isn't a history stays as the phone has it.
    expect(repo.localGet('settings-fixture')).toEqual({ on: true });
  } finally { sqlite.close(); }
});

test('a row deleted or changed after a signed-out restore reaches the first account as the guest left it', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    const account = new Repository(db, '20000000-0000-4000-8000-000000000006', DEVICE_A, () => '30000000-0000-4000-8000-000000000891');
    const backup = await backupOf((r) => {
      r.save('custom_exercises', { name: 'Fixture press' }, ids.custom);
      r.save('plans', { mode: 'fixed', days_per_week: 4 }, ids.plan);
      r.save('pauses', { start_day: '2026-01-02', end_day: '2026-01-09' }, ids.pause);
    }, {});
    commitImport(guest, previewImport(guest, nativeBackupPlan(backup), 'merge', true), true);
    guest.remove('custom_exercises', ids.custom);
    guest.save('pauses', { ...guest.get('pauses', ids.pause)!.data, end_day: '2026-01-12' }, ids.pause);
    expect(commitPendingAccountImport(guest, account)).toBe(2);
    expect(account.get('custom_exercises', ids.custom)).toBeUndefined();
    expect(account.get('pauses', ids.pause)?.data.end_day).toBe('2026-01-12');
    expect(account.get('plans', ids.plan)?.data.days_per_week).toBe(4);
  } finally { sqlite.close(); }
});

test('a merge after a Replace cleared a history brings the file\'s history in whole', async () => {
  const { sqlite, repo } = await setup();
  try {
    const drink = { id: 'w1', c: 'glass', name: 'Glass', oz: 8, icon: 'glass', at: 1 };
    repo.localSave('foodWater', { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-08': [drink] } });
    repo.localSave('progressNeck', [{ day: '2026-01-08', cm: 39 }]);
    restoreNativeLocal(repo, { format: 'insight-phone-only', version: 1, rows: {}, local: {} }, new Set(), 'replace', noPhotos);
    const water = { v: 1, unit: 'oz', goal: 2, containers: [], log: { '2026-01-10': [{ ...drink, id: 'w2' }] } };
    restoreNativeLocal(repo, { format: 'insight-phone-only', version: 1, rows: {}, local: { foodWater: water, progressNeck: [{ day: '2026-01-10', cm: 38 }] } },
      new Set(), 'merge', noPhotos);
    expect(repo.localGet('foodWater')).toEqual(water);
    expect(repo.localGet('progressNeck')).toEqual([{ day: '2026-01-10', cm: 38 }]);
  } finally { sqlite.close(); }
});

test('the unsaved sets of a workout the guest no longer has stay behind when the first account takes the restore', async () => {
  const { sqlite, repo: guest } = await setup();
  try {
    const db = drizzle(sqliteClient(sqlite));
    const account = new Repository(db, '20000000-0000-4000-8000-000000000007', DEVICE_A, () => '30000000-0000-4000-8000-000000000892');
    const gone = 'draft:30000000-0000-4000-8000-000000000556';
    const backup = await backupOf((r) => r.save('custom_exercises', { name: 'Fixture press' }, ids.custom),
      { [gone]: [{ weight: '50', reps: '5' }], progressNeck: [{ day: '2026-01-09', cm: 38 }] });
    commitImport(guest, previewImport(guest, nativeBackupPlan(backup), 'merge', true), true);
    restoreNativeLocal(guest, backup, new Set(), 'merge', noPhotos);
    commitPendingAccountImport(guest, account);
    expect(account.localGet(gone)).toBeUndefined();
    expect(account.localGet('progressNeck')).toEqual([{ day: '2026-01-09', cm: 38 }]);
  } finally { sqlite.close(); }
});
