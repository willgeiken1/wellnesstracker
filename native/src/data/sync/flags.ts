import { columns, syncedRoutineTables, syncedTables, type Table } from '../catalog';
import { routineWireColumns } from '../routine-catalog';
import type { Row } from '../rows';

/** Immutable per repository/transport lifetime; no remote config or app-config changes. */
/** dailyRoutines gates the daily_* tables. With it off they are never pushed, pulled or accepted from the wire, and
 * nobody is asked. With it on they still wait for the person's yes (Repository.routineSync). It stays off until the
 * server has 0003_daily_routines.sql, the privacy page says so, and Will has said yes to turning it on. */
export interface SyncFlags { readonly syncedV1Columns: boolean; readonly dailyRoutines?: boolean }
export const DEFAULT_SYNC_FLAGS: Readonly<SyncFlags> = Object.freeze({ syncedV1Columns: false, dailyRoutines: false });
// Names only: types and constraints remain in the M1-03 catalog/rows validator.
const additions: Partial<Record<Table, readonly string[]>> = {
 sets:['tag'], routine_exercises:['rep_min','rep_max','superset_group'], entries:['superset_group'],
 machine_notes:['step','bar_weight','unit_override'], settings:['plate_set','rest_per_exercise','rest_style'],
 food_entries:['fiber_g','sugar_g','sodium_mg'], saved_foods:['fiber_g','sugar_g','sodium_mg'],
};
const addedTables: readonly Table[] = ['custom_exercises','plans','pauses'];
export function gatedColumns(table: Table): readonly string[] { return additions[table] ?? []; }
export function hasGatedColumns(table: Table) { return Object.hasOwn(additions,table); }
export function syncTables(flags: SyncFlags = DEFAULT_SYNC_FLAGS): Table[] {
 return [...syncedTables.filter(table=>flags.syncedV1Columns || !addedTables.includes(table)),...(flags.dailyRoutines === true ? syncedRoutineTables : [])];
}
export function syncFields(table: Table, flags: SyncFlags = DEFAULT_SYNC_FLAGS): Record<string,string> {
 if (!syncTables(flags).includes(table)) throw new Error('Sync feature disabled.');
 const sent = (routineWireColumns as Partial<Record<Table,readonly string[]>>)[table];
 return Object.fromEntries(Object.entries(columns[table]).filter(([key])=>sent ? sent.includes(key) : flags.syncedV1Columns || !additions[table]?.includes(key)));
}
/** Project before inbound validation so disabled/unknown columns cannot be accepted. */
export function projectSyncRow(row: Row, flags: SyncFlags = DEFAULT_SYNC_FLAGS): Row {
 if (!row?.data || typeof row.data !== 'object' || Array.isArray(row.data)) throw new Error('Invalid sync row.');
 return {...row,data:Object.fromEntries(Object.keys(syncFields(row.table,flags)).map(key=>[key,row.data[key]??null]))};
}
/** Disabled values already stored locally survive ordinary sync; tombstones wipe them. */
export function mergeSyncRow(row: Row, local: Row | undefined, flags: SyncFlags): Row {
 const projected=projectSyncRow(row,flags);
 return {...projected,data:{...Object.fromEntries(Object.keys(columns[row.table]).map(key=>[key,
  row.deleted_at !== null ? null : local?.data[key]??null])),...projected.data}};
}

/** Gated values only this phone has: the account's copy of the row has nothing there. `fields` are the ones the account was
 * never told (Repository.neverSent): for any other, nothing there means somebody cleared it. */
export function unsentFields(row: Row, local: Row, fields: readonly string[]): string[] {
 if (row.deleted_at !== null || local.deleted_at !== null) return [];
 return fields.filter(key=>(row.data[key]??null)===null && (local.data[key]??null)!==null);
}
/** Replay fills unauthored gated columns without changing the local row revision. What is in `unsent` stays as it is here. */
export function hydrateSyncRow(row: Row, local: Row, fields = additions[row.table], unsent: readonly string[] = []): Row | undefined {
 if (!fields || row.deleted_at !== null || local.deleted_at !== null) return;
 return {...local,data:{...local.data,...Object.fromEntries(fields.map(key=>[key,(unsent.includes(key) ? local.data[key] : row.data[key])??null]))}};
}
