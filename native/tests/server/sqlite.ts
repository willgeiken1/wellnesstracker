import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import type { SQLiteDatabase } from 'expo-sqlite';
import migrations from '../../src/data/migrations';
import { DEFAULT_SYNC_FLAGS, type SyncFlags } from '../../src/data/sync/flags';
import { Repository } from '../../src/data/repository';
import { DEVICE_A, OWNER_A } from '../../fixtures/sync';

/** Exercise the production Drizzle driver/repository/migrator on actual SQLite. */
export async function localDatabase(path = ':memory:', flags: SyncFlags = DEFAULT_SYNC_FLAGS) {
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA journal_mode = WAL');
  const client = sqliteClient(sqlite);
  const db = drizzle(client);
  await migrate(db, migrations);
  return { sqlite, db, repo: new Repository(db, OWNER_A, DEVICE_A, () => '40000000-0000-4000-8000-000000000001', flags) };
}

export function sqliteClient(sqlite: DatabaseSync) {
  return { prepareSync(query: string) {
    const statement = sqlite.prepare(query);
    return { executeForRawResultSync(params: (string | number | null)[]) { return {getAllSync: () => statement.all(...params).map(r => Object.values(r))}; }, finalizeSync() {}, executeSync(params: (string | number | null)[]) {
      const rows = statement.columns().length ? statement.all(...params) : [];
      const result = statement.columns().length ? { changes: 0, lastInsertRowid: 0 } : statement.run(...params);
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid), getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
    }};
  }} as unknown as SQLiteDatabase;
}

/** Like the phone, and unlike `sqliteClient`: running a statement takes one step, and a statement that has
 * returned a row stays open until it is read to the end or finalized. Nothing else ever closes it. */
export function steppingClient(sqlite: DatabaseSync) {
  const open = new Set<Iterator<unknown>>();
  const client = { prepareSync(query: string) {
    const statement = sqlite.prepare(query), returnsRows = statement.columns().length > 0;
    let cursor: Iterator<unknown> | undefined;
    const close = () => { if (cursor) { cursor.return?.(); open.delete(cursor); cursor = undefined; } };
    const run = (params: (string | number | null)[], shape: (row: Record<string, unknown>) => unknown) => {
      close();
      if (!returnsRows) {
        const done = statement.run(...params);
        return { changes: Number(done.changes), lastInsertRowId: Number(done.lastInsertRowid), getAllSync: () => [], getFirstSync: () => null };
      }
      const rows = cursor = statement.iterate(...params) as Iterator<Record<string, unknown>>;
      open.add(rows);
      const first = rows.next();
      if (first.done) close();
      return { changes: 0, lastInsertRowId: 0,
        getFirstSync: () => first.done ? null : shape(first.value),
        getAllSync: () => {
          const all: unknown[] = [];
          for (let next = first; !next.done; next = rows.next()) all.push(shape(next.value));
          close();
          return all;
        } };
    };
    return {
      executeSync: (params: (string | number | null)[]) => run(params, row => row),
      executeForRawResultSync: (params: (string | number | null)[]) => run(params, row => Object.values(row)),
      finalizeSync: close,
    };
  }, execSync: (query: string) => sqlite.exec(query), closeSync: () => sqlite.close() } as unknown as SQLiteDatabase;
  return { client, open };
}

/** Reconstruct the pre-v1 schema for upgrade fixtures; never used in production. */
export function downgradeV1Fixture(sqlite: DatabaseSync) {
 const additions: Record<string,string[]> = {
  sets:['tag'],routine_exercises:['rep_min','rep_max','superset_group'],entries:['superset_group'],
  machine_notes:['step','bar_weight','unit_override'],settings:['plate_set','rest_per_exercise','rest_style'],
  food_entries:['fiber_g','sugar_g','sodium_mg'],saved_foods:['fiber_g','sugar_g','sodium_mg'],
 };
 for(const [table,fields] of Object.entries(additions))for(const field of fields)sqlite.exec(`ALTER TABLE ${table} DROP COLUMN ${field}`);
 for(const table of ['custom_exercises','plans','pauses','purges'])sqlite.exec(`DROP TABLE ${table}`);
 sqlite.exec('DELETE FROM __drizzle_migrations WHERE created_at>=1792238400004');
}
