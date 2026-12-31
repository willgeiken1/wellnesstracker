import { columns, localTables, type Table } from './catalog';
export { columns, localTables, routineTables, syncedRoutineTables, syncedTables, type Table } from './catalog';
export type Scalar = string | number | null;
export interface Row {
  table: Table; owner_id: string; id: string; updated_at: number; deleted_at: number | null; device_id: string;
  data: Record<string, Scalar>;
}
export interface ServerRow { row: Row; server_seq: string }
/** PostgreSQL-only timezone files are not portable to device ICU. */
export function supportsPurgeTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || /^(?:posix\/|right\/|posixrules$|Factory$)/i.test(tz)) return false;
  try { new Intl.DateTimeFormat('en-US', {timeZone:tz}).format(0); return true; }
  catch { return false; }
}
/** The mark of an id that holds a time, version 1. It fixes 28 bits that are random in any other id, so none reads as one by
 * chance (1 in 268 million), and leaves it a valid version 4 UUID for the server and for older versions of the app. */
const TIMED = '-10f0-4001-';
/** An id made from `random` that starts with a time, to the second. Unlike `updated_at` it never changes, on any phone. */
export const timedId = (at: number, random: string) => Math.floor(at / 1000).toString(16).padStart(8, '0') + TIMED + random.slice(19);
/** The time an id holds; undefined for every id without the mark. */
export const timeInId = (id: string) => id.slice(8, 19) === TIMED ? parseInt(id.slice(0, 8), 16) * 1000 : undefined;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function compareRows(a: Row, b: Row): number {
  return a.updated_at === b.updated_at ? (a.device_id < b.device_id ? -1 : a.device_id > b.device_id ? 1 : 0) : a.updated_at < b.updated_at ? -1 : 1;
}
export function validateRow(input: unknown): asserts input is Row {
  const r = input as Row;
  const bad = () => { throw new Error('Invalid sync row.'); };
  if (!r || !localTables.includes(r.table) || !uuid.test(r.id) || !uuid.test(r.device_id) || typeof r.owner_id !== 'string' || !r.owner_id || !Number.isSafeInteger(r.updated_at) || r.updated_at < 0 || (r.deleted_at !== null && (!Number.isSafeInteger(r.deleted_at) || r.deleted_at < 0)) || !r.data || typeof r.data !== 'object' || Array.isArray(r.data)) return bad();
  if (Object.keys(r).some(key => !['table','owner_id','id','updated_at','deleted_at','device_id','data'].includes(key))) return bad();
  const fields = columns[r.table] as Record<string,string>;
  for (const [key, value] of Object.entries(r.data)) {
    if (!Object.hasOwn(fields, key)) return bad();
    if (value === null) continue;
    if (['day','target_day','start_day','end_day','from_day','to_day','on_hand_day','mixed_day','until_day'].includes(key) &&
        (typeof value !== 'string' || value.length !== 10 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value))) return bad();
    if (fields[key] === 'text' ? typeof value !== 'string' : typeof value !== 'number' || !Number.isFinite(value) || (fields[key] === 'integer' && !Number.isSafeInteger(value))) return bad();
  }
  if (r.table === 'photos' && r.data.captured_at != null && (Number(r.data.captured_at)<-62135596800000 || Number(r.data.captured_at)>253402300799999)) return bad();
  if (r.table === 'purges' && r.data.tz != null && !supportsPurgeTimezone(r.data.tz)) return bad();
  if (r.table === 'plans') {
    if (r.data.mode != null && !['rotation','fixed'].includes(String(r.data.mode))) return bad();
    if (r.data.days_per_week != null && (Number(r.data.days_per_week)<1 || Number(r.data.days_per_week)>7)) return bad();
  }
  if (r.table === 'machine_notes' && r.data.unit_override != null && !['kg','lb'].includes(String(r.data.unit_override))) return bad();
  if (r.table === 'pauses' && r.data.start_day != null && r.data.end_day != null && r.data.start_day > r.data.end_day) return bad();
  if (r.table === 'purges' && ((r.data.from_day != null && r.data.to_day != null && r.data.from_day > r.data.to_day) || (r.data.cutoff_ms != null && Number(r.data.cutoff_ms)<0))) return bad();
  if (r.table === 'weigh_ins' && r.data.source !== 'app') return bad();
  const within = (key: string, min: number, max: number) => r.data[key] == null || (Number(r.data[key]) >= min && Number(r.data[key]) <= max);
  if (r.table === 'daily_blocks' && !(within('start_min',0,1439) && within('end_min',1,2879) && within('days_mask',1,126) && within('hidden',0,1) && within('remind',0,1))) return bad();
  // An item's days keep every day (127) and no day (0) apart from no mask, which is every day.
  if (r.table === 'daily_items' && !(within('time_min',0,1439) && within('on_hand',0,999999) && within('on_hand_total',0,999999999) && within('days_mask',0,127))) return bad();
  if (r.table === 'daily_logs' && !(within('rest',0,1) && within('undone',0,1) && within('on_hand_used',0,999999))) return bad();
  if (r.table === 'daily_compounds' && !within('chart_line',0,1)) return bad();
  if (r.table === 'daily_prefs' && !(within('day_rollover_hour',0,6) && within('focus_mode',0,1) && within('tips_hidden',0,1) && within('home_next_hidden',0,1))) return bad();
}
/** Pulled markers retain device-incompatible zones for non-photo purges.
 * All other validation remains fail-closed. */
export function validatePulledRow(input: unknown): asserts input is Row {
  const row = input as Row;
  validateRow(row?.table === 'purges' && typeof row.data?.tz === 'string'
    ? {...row,data:{...row.data,tz:null}} : row);
}
export function revision(row: Row) { return `${row.updated_at}:${row.device_id}`; }
export function canonicalRow(row: Row): Row {
  validateRow(row);
  return canonicalFields(row);
}
/** Preserve pulled marker zones even when this device cannot format photos. */
export function canonicalPulledRow(row: Row): Row {
  validatePulledRow(row);
  return canonicalFields(row);
}
function canonicalFields(row: Row): Row {
  return { ...row, data: Object.fromEntries(Object.keys(columns[row.table]).map(k => [k, row.deleted_at !== null && !(row.table === 'weigh_ins' && k === 'source') ? null : row.data[k] ?? null])) };
}
/** Only allowlisted physical columns cross the transport boundary. */
export function fromWire(table: Table, wire: Record<string, unknown>, fields: Record<string,string> = columns[table]): ServerRow {
  const row = { table, owner_id: wire.owner_id, id: wire.id, updated_at: Number(wire.updated_at), deleted_at: wire.deleted_at === null ? null : Number(wire.deleted_at), device_id: wire.device_id,
    data: Object.fromEntries(Object.keys(fields).map(k => [k, wire[k] ?? null])) };
  validatePulledRow(row);
  if (typeof wire.server_seq !== 'string' || !/^\d+$/.test(wire.server_seq)) throw new Error('Invalid sync cursor.');
  return { row, server_seq: wire.server_seq };
}

/** Tombstones carry identity plus immutable provenance only. Validate before stripping. */
export function pushRow(row: Row): Row {
  if (row.table === 'purges') throw new Error('purges is pull-only.');
  validateRow(row);
  return row.deleted_at === null ? row : {...row, data: row.table === 'weigh_ins' ? {source: row.data.source} : {}};
}

/** A newer server may acknowledge columns this client does not yet know. */
export function fromAcknowledgment(input: unknown): Row {
  const row=input as Row;
  if (!row || !Object.hasOwn(columns,row.table) || !row.data || typeof row.data!=='object' || Array.isArray(row.data)) throw new Error('Invalid sync acknowledgment.');
  return canonicalRow({...row,data:Object.fromEntries(Object.keys(columns[row.table]).map(key=>[key,row.data[key]??null]))});
}
