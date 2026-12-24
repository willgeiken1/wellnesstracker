import type { SQLiteBindParams, SQLiteDatabase } from 'expo-sqlite';

/** The client Drizzle gets: every statement is read to the end and closed as soon as it has run.
 *
 * On the phone, expo-sqlite runs a statement one step at a time and leaves it open while it still has a row to
 * give, and Drizzle never closes the statements it prepares. One open write is enough to stop every save: on a
 * new install `PRAGMA wal_checkpoint` answered with a row and stayed open, SQLite refused each later COMMIT ("SQL
 * statements in progress") and kept single writes off the disk. tests/server/first-launch-saves.test.ts holds this. */
export function wholeStatements(sqlite: SQLiteDatabase): SQLiteDatabase {
  const runWhole = (query: string, params: SQLiteBindParams, raw: boolean) => {
    const statement = sqlite.prepareSync(query);
    let result;
    try {
      const run = raw ? statement.executeForRawResultSync(params) : statement.executeSync(params);
      const rows = run.getAllSync();
      result = { changes: run.changes, lastInsertRowId: run.lastInsertRowId, getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
    } catch (error) {
      // Closing a statement that failed reports the same failure again; the first report is the one to keep.
      try { statement.finalizeSync(); } catch { /* Already reported. */ }
      throw error;
    }
    statement.finalizeSync();
    return result;
  };
  return {
    prepareSync: (query: string) => ({
      executeSync: (params: SQLiteBindParams) => runWhole(query, params, false),
      executeForRawResultSync: (params: SQLiteBindParams) => runWhole(query, params, true),
    }),
  } as unknown as SQLiteDatabase;
}
