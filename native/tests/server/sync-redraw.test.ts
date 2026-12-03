import type { PGlite } from '@electric-sql/pglite';
import { serverDatabase, testTransport } from './pglite';
import { localDatabase } from './sqlite';
import { SyncEngine } from '../../src/data/sync/engine';
import { Repository } from '../../src/data/repository';
import { OWNER_A } from '../../fixtures/sync';

let db: PGlite;
beforeAll(async () => { db = await serverDatabase(); });
afterAll(async () => { await db?.close(); });

// What a save costs the screens. Every screen that shows data follows the repository; the sync line alone follows what is
// waiting to send. A save that goes up and comes back unchanged used to redraw every screen twice more after the save itself,
// once when the server said it had the row and once when the row came back down.
test('a save that syncs redraws the screens once, for the save itself; sending it only moves the sync line', async () => {
  const local = await localDatabase(), repo = local.repo, engine = new SyncEngine(repo, testTransport(db, OWNER_A));
  try {
    await engine.sync();
    let screens = 0, line = 0;
    const counts: number[] = [];
    repo.subscribe(() => { screens++; });
    const stop = repo.subscribeSync(() => { line++; counts.push(repo.pendingCount()); });
    repo.save('sessions', { day: '2026-12-02', name: 'Fixture push day', origin: 'manual' });
    expect(screens).toBe(1);
    await engine.sync();
    expect(screens).toBe(1);
    expect(repo.pending()).toEqual([]);
    // The sync line saw one change waiting, then none.
    expect(counts[0]).toBe(1);
    expect(counts[counts.length - 1]).toBe(0);
    expect(line).toBeGreaterThanOrEqual(2);
    stop();
  } finally { engine.close(); local.sqlite.close(); }
});

test('a row another phone changed still redraws the screens when it comes down', async () => {
  const one = await localDatabase(), two = await localDatabase();
  const other = new Repository(two.db, OWNER_A, '20000000-0000-4000-8000-0000000000b2', () => '40000000-0000-4000-8000-0000000000b2');
  const transport = testTransport(db, OWNER_A), first = new SyncEngine(one.repo, transport), second = new SyncEngine(other, transport);
  try {
    await first.sync(); await second.sync();
    let screens = 0;
    other.subscribe(() => { screens++; });
    const row = one.repo.save('sessions', { day: '2026-12-01', name: 'Fixture leg day', origin: 'manual' }, '40000000-0000-4000-8000-0000000000c3');
    await first.sync();
    await second.sync();
    expect(screens).toBeGreaterThan(0);
    expect(other.get('sessions', row.id)?.data.name).toBe('Fixture leg day');
  } finally { first.close(); second.close(); one.sqlite.close(); two.sqlite.close(); }
});
