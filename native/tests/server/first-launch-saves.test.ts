import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { steppingClient } from './sqlite';
import { OWNER_A } from '../../fixtures/sync';

jest.mock('expo-sqlite', () => ({ openDatabaseSync: jest.fn(), addDatabaseChangeListener: jest.fn() }));
jest.mock('expo-file-system', () => ({ Paths: { cache: { uri: 'file:///fixture/Library/Caches/' } } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '20000000-0000-4000-8000-000000000001' }));

/* The phone's SQLite runs a statement one step at a time and keeps it open while it still has a row to give.
   On the first launch after an install, the Health clean-up's checkpoint gave one and stayed open as a write, so
   until the app was closed every batch of saves was refused and single saves never reached the disk. Later
   launches saved, but only because the device id read was left open too and blocked the checkpoint, so the
   clean-up never finished. The other data tests use a client that always reads to the end. */
const dir = mkdtempSync(join(tmpdir(), 'insight-first-launch-'));
const path = join(dir, 'insight.db');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Opens the app's data the way a launch does, and hands back what is still open afterwards. */
async function launch() {
  const main = new DatabaseSync(path), health = new DatabaseSync(':memory:');
  const phone = steppingClient(main), healthPhone = steppingClient(health);
  let database!: Awaited<ReturnType<typeof import('../../src/data/database').openLocalDatabase>>;
  await jest.isolateModulesAsync(async () => {
    const expo = require('expo-sqlite');
    expo.openDatabaseSync.mockImplementation((name: string) => name === 'insight.db' ? phone.client : healthPhone.client);
    database = await require('../../src/data/database').openLocalDatabase();
  });
  return { repo: database.forOwner(OWNER_A), open: phone.open, close: () => { main.close(); health.close(); } };
}
/** What another reader of the file sees: only what was really written. */
const onDisk = (query: string) => {
  const reader = new DatabaseSync(path, { readOnly: true });
  try { return reader.prepare(query).get() as { n: number }; } finally { reader.close(); }
};

test.each(['first', 'second'])('on the %s launch, single saves and batches are written to the disk', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const app = await launch();
  try {
    expect(warn).not.toHaveBeenCalled();
    expect(app.open.size).toBe(0);
    const before = onDisk('SELECT count(*) AS n FROM workout_local').n;
    app.repo.localSave(`single-${before}`, 1);
    expect(onDisk('SELECT count(*) AS n FROM workout_local').n).toBe(before + 1);
    app.repo.atomic(() => { app.repo.localSave(`batch-a-${before}`, 1); app.repo.localSave(`batch-b-${before}`, 1); });
    expect(onDisk('SELECT count(*) AS n FROM workout_local').n).toBe(before + 3);
    expect(onDisk("SELECT count(*) AS n FROM sync_state WHERE key = 'health_moved'").n).toBe(1);
    // Reading leaves nothing open either, so the log can always be folded back into the file.
    app.repo.localGet(`single-${before}`); app.repo.list('settings'); app.repo.get('settings', 'missing');
    expect(app.open.size).toBe(0);
  } finally { app.close(); warn.mockRestore(); }
});
