import { MAX_LOSING_VERSIONS, LOSING_VERSION_TTL_MS, losingVersionKey, type LosingVersion } from './losing-version';
import { matchesPurge, purgeTombstone } from './purges';
import { sql, type SQL } from 'drizzle-orm';
import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { columns, localTables, routineTables, syncedRoutineTables, canonicalRow, canonicalPulledRow, compareRows, revision, timedId, validateRow, validatePulledRow, type Row, type Table, type Scalar, type ServerRow } from './rows';

import { isHealthSource } from './health-store';
import { DEFAULT_SYNC_FLAGS, gatedColumns, hasGatedColumns, hydrateSyncRow, mergeSyncRow, projectSyncRow, syncTables, unsentFields, type SyncFlags } from './sync/flags';

type Physical = Record<string, Scalar>;
// Repositories sharing a database handle must share transaction guards.
const batches = new WeakMap<ExpoSQLiteDatabase, { depth: number; rollbackOnly: boolean }>();
/** What repositories on one database have read since its last change. Screens ask for the same lists and
 * values many times per draw (a few dozen hooks each read the settings; every exercise reads the custom
 * list), and each ask was a fresh synchronous query on the JS thread. Every write made through a repository,
 * including one that rolls back, forgets all of it; so does {@link forgetReads}. */
interface ReadCache {
  seen: Map<string, unknown>;
  /** Purge markers by owner. Only a pulled page writes them, so they outlive ordinary saves. */
  purges: Map<string, Row[]>;
  /** Moves with every Routines row written, so a copy of them held in memory never misses one. */
  routineWrites: number;
}
const remembered = new WeakMap<ExpoSQLiteDatabase, ReadCache>();
const MAX_REMEMBERED = 4000;
function readCache(db: ExpoSQLiteDatabase) {
  let cache = remembered.get(db);
  if (!cache) { cache = { seen: new Map(), purges: new Map(), routineWrites: 0 }; remembered.set(db, cache); }
  return cache;
}
/** For a change made to the database other than through a {@link Repository}. */
export function forgetReads(db: ExpoSQLiteDatabase) {
  const cache = remembered.get(db);
  cache?.seen.clear(); cache?.purges.clear();
}
const READ_CALLS = new Set<PropertyKey>(['get', 'all']);
/** The same handle, except that any call other than a plain read forgets what was remembered, before it runs
 * and after it ends (so a transaction that rolls back is forgotten too). */
function forgetOnWrite(db: ExpoSQLiteDatabase, cache: ReadCache): ExpoSQLiteDatabase {
  return new Proxy(db, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value !== 'function') return value;
      const call = value as (...args: unknown[]) => unknown;
      if (READ_CALLS.has(prop)) return call.bind(target);
      return (...args: unknown[]) => {
        cache.seen.clear();
        try { return call.apply(target, args); } finally { cache.seen.clear(); }
      };
    },
  });
}
/** Rows are shared by everyone who reads them; in development, a caller that changes one fails at once. */
/** The same row in every field: writing one over the other would change nothing a screen or a sync reads. */
function sameRow(a: Row, b: Row): boolean {
  if (a.table !== b.table || a.id !== b.id || a.owner_id !== b.owner_id || a.updated_at !== b.updated_at
    || a.deleted_at !== b.deleted_at || a.device_id !== b.device_id) return false;
  const keys = new Set([...Object.keys(a.data), ...Object.keys(b.data)]);
  for (const key of keys) if ((a.data[key] ?? null) !== (b.data[key] ?? null)) return false;
  return true;
}
function shared(row: Row): Row {
  if (typeof __DEV__ === 'undefined' || __DEV__) { Object.freeze(row.data); Object.freeze(row); }
  return row;
}
export interface SyncConflict { table: Table; id: string; reason: 'provenance' }
export interface Pending { row: Row; revision: string }
/** What the account answered about keeping Routines, as the server holds it. `epoch` counts how often it was turned on. */
export interface RoutineChoice { on: boolean; epoch: number }
/**
 * Where routine sync stands on this phone. `hidden`: not built in, no account, or the server hasn't said yet. `ask`: the
 * person has to answer before anything uploads (`existing`: the account already keeps routines from another phone).
 * `phone`: only on this phone. `joining`: said yes, and the first exchange isn't finished. `on`: kept with the account.
 */
export interface RoutineSync { state: 'hidden' | 'ask' | 'phone' | 'joining' | 'on'; existing: boolean }
/** The account and time this phone joined: rows older than `at` were made before the account's copy was seen. */
interface RoutineJoin { epoch: number; at: number; done: boolean }
/** Where a removal stays although another phone, not knowing, changed the row later (routineWinner). */
const REMOVAL_WINS: readonly Table[] = ['daily_items', 'daily_compounds', 'daily_placements'];
const isRemoved = (row: Row) => row.deleted_at !== null;
const ROUTINE_SERVER = 'routines:server', ROUTINE_ANSWER = 'routines:answer', ROUTINE_JOIN = 'routines:join';
/** Corrupt-marker escape only: erase every namespace in one atomic transaction, and the Health store. */
export function wipeAllOwners(db: ExpoSQLiteDatabase, health?: ExpoSQLiteDatabase) {
  forgetReads(db);
  try {
    db.transaction(() => {
      for(const table of [...localTables,'sync_outbox','sync_state','sync_conflicts','oura_days','workout_local','workout_milestones','workout_weekly']) {
        db.run(sql`DELETE FROM ${sql.identifier(table)}`);
      }
    });
    health?.run(sql`DELETE FROM weigh_ins`);
  } catch {throw new Error('Local data is unavailable.');}
  finally { forgetReads(db); }
}
export class Repository {
  readonly syncFlags: Readonly<SyncFlags>;
  syncTables() { return syncTables(this.syncFlags); }
  private viewRevision = 0;
  /** Monotonic UI snapshot; no persisted or synced state. */
  getRevision = () => this.viewRevision;
  private listeners = new Set<() => void>();
  /** What only the sync line shows (changes waiting, conflicts) moves without the data changing: a sent save, or a row
   * coming back down as it already was. Those tell only {@link subscribeSync}, so the screens stay as they are. */
  private syncListeners = new Set<() => void>();
  private syncRevision = 0;
  /** Moves with every change the sync line could show, data included. */
  getSyncRevision = () => this.syncRevision;
  /** Rows actually written: what a sync compares to tell a real change from a row that came back unchanged. */
  private writes = 0;
  /** Owner-scoped logger state. This table is deliberately absent from the wire catalog. */
  private localTable(key:string) {return sql.identifier(key==='milestones'?'workout_milestones':key==='weekly'?'workout_weekly':'workout_local');}
  localGet<T>(key: string): T | undefined {
    // The text is remembered, not the value: callers change what they are given before saving it back.
    // Outside a batch of writes, the logger's own values are read together: a draw asks for a draft, a unit
    // and a skip mark per exercise, which was one query each.
    const local = key !== 'milestones' && key !== 'weekly' && !this.batch.depth ? this.remember('local\u0000*', () => this.safe(() =>
      new Map(this.db.all<{key:string;value:string}>(sql`SELECT key,value FROM workout_local WHERE owner_id=${this.owner}`).map(row => [row.key, row.value])))) : undefined;
    const value = local ? local.get(key) : this.remember(`local\u0000${key}`, () => this.safe(() => this.db.get<{value:string}>(sql`SELECT value FROM ${this.localTable(key)} WHERE owner_id=${this.owner} AND key=${key}`)?.value));
    return value === undefined ? undefined : JSON.parse(value) as T;
  }
  private index = new WeakMap<Row[], Map<string, Row>>();
  private indexed(rows: Row[]) {
    let byId = this.index.get(rows);
    if (!byId) { byId = new Map(rows.map(row => [row.id, row])); this.index.set(rows, byId); }
    return byId;
  }
  private remember<T>(key: string, read: () => T): T {
    const seen = this.reads.seen, at = `${this.owner}\u0000${key}`;
    if (seen.has(at)) return seen.get(at) as T;
    const value = read();
    if (seen.size >= MAX_REMEMBERED) seen.clear();
    seen.set(at, value);
    return value;
  }
  /** Owner-scoped local logger state for the phone-only JSON backup. */
  localSnapshot(): Record<string, unknown> {
    return this.safe(() => Object.fromEntries(
      ['workout_local', 'workout_milestones', 'workout_weekly'].flatMap(table =>
        this.db.all<{key:string;value:string}>(sql`SELECT key,value FROM ${sql.identifier(table)} WHERE owner_id=${this.owner}`)
          .map(row => [row.key, JSON.parse(row.value)])),
    ));
  }
  localSave(key:string,value:unknown) {
    this.safe(()=>this.db.run(sql`INSERT INTO ${this.localTable(key)}(owner_id,key,value) VALUES(${this.owner},${key},${JSON.stringify(value)}) ON CONFLICT(owner_id,key) DO UPDATE SET value=excluded.value`));
    this.notify();
  }
  /** Multi-row logger operations are synchronous. No sync work (including
   * flagConflict), ack, applyPage or wipe is allowed inside atomic().
   * Promise/thenable returns are rejected; callbacks must never schedule async writes.
   * A failed nested atomic marks the entire outer transaction rollback-only. */
  private batch: { depth: number; rollbackOnly: boolean };
  private reads: ReadCache;
  private db: ExpoSQLiteDatabase;
  private health?: ExpoSQLiteDatabase;
  private notify() { if (!this.batch.depth) { this.viewRevision++; this.listeners.forEach(listener => listener()); this.notifySync(); } }
  private notifySync() { if (!this.batch.depth) { this.syncRevision++; this.syncListeners.forEach(listener => listener()); } }
  private outsideAtomic() {
    if (this.batch.depth) {
      this.batch.rollbackOnly = true;
      throw new Error('Operation is forbidden inside atomic().');
    }
  }
  atomic<T>(operation:()=>T):T {
    const run = () => {
      const value = operation();
      if (value !== null && (typeof value === 'object' || typeof value === 'function') &&
          typeof (value as { then?: unknown }).then === 'function') {
        throw new Error('atomic() callbacks must be synchronous.');
      }
      return value;
    };
    if (this.batch.depth) {
      try { return run(); }
      catch (error) { this.batch.rollbackOnly = true; throw error; }
    }
    this.batch.rollbackOnly = false;
    const result = this.safe(() => this.db.transaction(() => {
      this.batch.depth++;
      try {
        const value = run();
        if (this.batch.rollbackOnly) throw new Error('Transaction requires rollback.');
        return value;
      } finally { this.batch.depth--; this.batch.rollbackOnly = false; }
    }));
    this.notify();return result;
  }

  /** `health` is the separate store, kept out of backups, that holds weigh-ins copied from a health service. */
  constructor(db: ExpoSQLiteDatabase, readonly owner: string, readonly device: string, private uuid: () => string, flags: SyncFlags = DEFAULT_SYNC_FLAGS, health?: ExpoSQLiteDatabase) {
    this.syncFlags = Object.freeze({...flags});
    this.reads = readCache(db);
    this.db = forgetOnWrite(db, this.reads);
    this.health = health && forgetOnWrite(health, this.reads);
    let batch = batches.get(db);
    if (!batch) { batch = { depth: 0, rollbackOnly: false }; batches.set(db, batch); }
    this.batch = batch;
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  /** For what shows sync: every data change, and also a change to what is waiting to send or in conflict. */
  subscribeSync(listener: () => void) { this.syncListeners.add(listener); return () => { this.syncListeners.delete(listener); }; }
  private safe<T>(operation: () => T): T { try { return operation(); } catch { throw new Error('Local data is unavailable.'); } }
  private table(table: Table) { if (!localTables.includes(table)) throw new Error('Unsupported local table.'); return sql.identifier(table); }
  private state(key: string) { return this.db.get<{value:string}>(sql`SELECT value FROM sync_state WHERE owner_id=${this.owner} AND key=${key}`)?.value; }
  private setState(key: string, value: string) { this.db.run(sql`INSERT INTO sync_state(owner_id,key,value) VALUES(${this.owner},${key},${value}) ON CONFLICT(owner_id,key) DO UPDATE SET value=excluded.value`); }
  private decode(table: Table, physical: Physical): Row {
    const { owner_id, id, updated_at, deleted_at, device_id, ...stored } = physical;
    // Only the columns this build knows: one a newer build added (before a rollback) stays in the database untouched,
    // and never reaches a row this build saves or sends, which the row check would refuse.
    const known = columns[table] as Record<string, string>;
    const data = Object.fromEntries(Object.entries(stored).filter(([key]) => Object.hasOwn(known, key)));
    return shared({ table, owner_id: String(owner_id), id: String(id), updated_at: Number(updated_at), deleted_at: deleted_at === null ? null : Number(deleted_at), device_id: String(device_id), data });
  }
  /** Newest first. */
  private purgeMarkers(): Row[] {
    let markers = this.reads.purges.get(this.owner);
    if (!markers) { markers = this.list('purges').sort((a,b)=>compareRows(b,a)); this.reads.purges.set(this.owner, markers); }
    return markers;
  }
  private write(input: Row) {
    this.writes++;
    if (routineTables.includes(input.table)) this.reads.routineWrites++;
    let row = input;
    if (row.table === 'purges') this.reads.purges.clear();
    for (const marker of this.purgeMarkers()) {
      if (matchesPurge(row,marker,(table,id)=>this.get(table,id))) { row=purgeTombstone(row,marker); break; }
    }
    const data = {owner_id: row.owner_id, id: row.id, updated_at: row.updated_at, deleted_at: row.deleted_at, device_id: row.device_id, ...row.data};
    const keys = Object.keys(data);
    const fields = sql.join(keys.map(k => sql.identifier(k)), sql`, `);
    const values = sql.join(Object.values(data).map(v => sql`${v}`), sql`, `);
    const updates = sql.join(keys.filter(k => !['owner_id','id'].includes(k)).map(k => sql`${sql.identifier(k)}=excluded.${sql.identifier(k)}`), sql`, `);
    this.store(row).run(sql`INSERT INTO ${this.table(row.table)} (${fields}) VALUES (${values}) ON CONFLICT(owner_id,id) DO UPDATE SET ${updates}`);
    if (row.table === 'purges') this.reads.purges.clear();
    return row;
  }
  /** Health weigh-ins go to the Health store when there is one; everything else to the main database. */
  private store(row: Row) { return this.health && row.table === 'weigh_ins' && isHealthSource(row.data.source) ? this.health : this.db; }
  /** With a Health store, a Health weigh-in still in the main database is a copy waiting to move and is not read. */
  private shadowed(table: Table, value: Physical) { return !!this.health && table === 'weigh_ins' && isHealthSource(value.source); }
  get(table: Table, id: string): Row | undefined {
    // A list read since the last change already holds the row: every entry of a history asks for itself.
    const all = this.reads.seen.get(`${this.owner}\u0000list\u0000${table}\u0000true`) as Row[] | undefined;
    if (all) return this.indexed(all).get(id);
    const live = this.reads.seen.get(`${this.owner}\u0000list\u0000${table}\u0000false`) as Row[] | undefined;
    const found = live && this.indexed(live).get(id);
    if (found) return found;
    return this.remember(`get\u0000${table}\u0000${id}`, () => this.safe(() => {
      const value = this.db.get<Physical>(sql`SELECT * FROM ${this.table(table)} WHERE owner_id=${this.owner} AND id=${id}`);
      if (value && !this.shadowed(table, value)) return this.decode(table, value);
      const kept = this.health && table === 'weigh_ins' ? this.health.get<Physical>(sql`SELECT * FROM weigh_ins WHERE owner_id=${this.owner} AND id=${id}`) : undefined;
      return kept ? this.decode(table, kept) : undefined;
    }));
  }
  list(table: Table, includeDeleted = false): Row[] {
    // Callers sort and filter what they are given, so each gets its own copy of the list.
    return [...this.remember(`list\u0000${table}\u0000${includeDeleted}`, () => this.safe(() => {
      const live = includeDeleted ? sql`` : sql`AND deleted_at IS NULL`;
      const rows = this.db.all<Physical>(sql`SELECT * FROM ${this.table(table)} WHERE owner_id=${this.owner} ${live} ORDER BY id`);
      if (!this.health || table !== 'weigh_ins') return rows.map(r => this.decode(table, r));
      const kept = this.health.all<Physical>(sql`SELECT * FROM weigh_ins WHERE owner_id=${this.owner} ${live}`);
      return [...rows.filter(r => !this.shadowed(table, r)), ...kept].sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0).map(r => this.decode(table, r));
    }))];
  }
  /** One synchronous transaction commits both row and outbox before notifying subscribers. */
  putLocal(input: Row): void {
    this.safe(() => {
      if (input.table === 'purges') throw new Error('purges is pull-only.');
      if (input.owner_id !== this.owner || input.device_id !== this.device) throw new Error('Owner/device mismatch.');
      const healthLocal = input.table === 'weigh_ins' && input.data.source !== 'app';
      if (healthLocal && !['healthkit','health_connect'].includes(String(input.data.source))) throw new Error('Invalid provenance.');
      validateRow(healthLocal ? {...input, data: {...input.data, source:'app'}} : input);
      const previous = this.get(input.table, input.id);
      if (previous && previous.table === 'weigh_ins' && previous.data.source !== input.data.source) throw new Error('Provenance is immutable.');
      let row = healthLocal ? { ...input, data: Object.fromEntries(Object.keys(columns[input.table]).map(k => [k,input.deleted_at !== null && k !== 'source' ? null : input.data[k] ?? null])) } : canonicalRow(input);
      // OFF keeps gated values in the phone's own database: the flag only keeps
      // them out of sync (pending() and the transport project them away). An OFF
      // edit still cannot author them on the server: the dormant marker below has
      // an ON replay refill them from the server before any ON push.
      if (previous && compareRows(row, previous) <= 0) return;
      this.atomic(() => {
        row = this.write(row);
        if (REMOVAL_WINS.includes(row.table) && previous && previous.device_id !== this.device && isRemoved(previous) && !isRemoved(row)) this.setState(this.broughtBackKey(row.table,row.id),revision(previous));
        if (hasGatedColumns(row.table)) {
          const now = (key: string) => row.data[key] ?? null, before = (key: string) => previous?.data[key] ?? null;
          const changed = gatedColumns(row.table).filter(key => now(key) !== before(key));
          this.noteUnsent(row.table,row.id,changed.filter(key => now(key) !== null),changed.filter(key => now(key) === null));
          if (!this.syncFlags.syncedV1Columns) {
            // An OFF edit authors no gated column for sync, so replacing a JSON marker with '1' is correct.
            this.setState(this.dormantKey(row.table,row.id),'1');
            this.setState(this.replayKey(row.table),'needed');
            // Even a previously enabled cursor must replay this server row.
            this.setState(`cursor:v1:${row.table}`,'0');
          }
          else {
            // Preserve unauthored columns through edits before the replay. A pending
            // ON edit already owns its changed fields, including explicit nulls.
            const dormant = this.dormantFields(row.table,row.id);
            const pending = this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${row.table} AND row_id=${row.id}`);
            // Field-level merge: re-saving an unchanged gated value does not author it;
            // during an ON replay after upgrade or any later OFF period it still takes the server value.
            const refill = previous && row.deleted_at === null
              ? (dormant ?? (!pending && this.needsV1Replay(row.table) ? gatedColumns(row.table) : []))
                .filter(key => !Object.hasOwn(input.data,key) || row.data[key] === previous.data[key])
              : [];
            if (refill.length) {
              this.setState(this.dormantKey(row.table,row.id),JSON.stringify(refill));
              // Existing markers are already covered by the in-progress replay.
              // A newly marked row may be behind its cursor and must restart it.
              if (!dormant || !this.needsV1Replay(row.table)) {
                this.setState(`cursor:v1:${row.table}`,'0');
                this.setState(this.replayKey(row.table),'needed');
              }
            } else this.clearDormant(row.table,row.id);
          }
        }
        this.applyPurges();
        const clock = Math.max(Number(this.state('clock') ?? 0), row.updated_at);
        this.setState('clock', String(clock));
        // Routines stay on this phone until the person says yes, so they are not queued: anything else could
        // upload everything ever written here without asking. Saying yes queues what is here (beginRoutineJoin).
        if (this.owner !== 'demo' && this.owner !== 'guest' && !healthLocal && !this.phoneOnlyRoutines(row.table)) {
          this.db.run(sql`INSERT INTO sync_outbox(owner_id,table_name,row_id,revision) VALUES(${this.owner},${row.table},${row.id},${revision(row)}) ON CONFLICT(owner_id,table_name,row_id) DO UPDATE SET revision=excluded.revision`);
        }
      });
    });
  }
  /** Demo carry-over only; caller owns the shared database transaction. */
  clearDemoForTransfer() {
    if (this.owner !== 'demo' || !this.batch.depth) throw new Error('Demo transfer transaction required.');
    this.reads.purges.clear();
    for (const table of [...localTables, 'sync_outbox', 'sync_state', 'sync_conflicts', 'oura_days', 'workout_local', 'workout_milestones', 'workout_weekly']) {
      this.db.run(sql`DELETE FROM ${sql.identifier(table)} WHERE owner_id=${this.owner}`);
    }
    this.health?.run(sql`DELETE FROM weigh_ins WHERE owner_id=${this.owner}`);
  }
  /** Atomic account departure, including local-only caches and flagged outbox rows. */
  wipe() {
    this.outsideAtomic();
    this.reads.purges.clear();
    this.safe(() => this.db.transaction(() => {
      for (const table of [...localTables, 'sync_outbox', 'sync_state', 'sync_conflicts', 'oura_days', 'workout_local', 'workout_milestones', 'workout_weekly']) {
        this.db.run(sql`DELETE FROM ${sql.identifier(table)} WHERE owner_id=${this.owner}`);
      }
      this.health?.run(sql`DELETE FROM weigh_ins WHERE owner_id=${this.owner}`);
    }));
    this.notify();
  }
  /** The earliest day Apple Health weigh-ins have been read back to for this account: a date only, never a
   * reading. It is kept in the main database so that if iOS clears the Health store, the next refresh reads that
   * far back again instead of only the usual window. */
  healthWeightsFrom(): string | undefined { return this.safe(() => this.state('health_weights_from')); }
  noteHealthWeightsFrom(day: string) {
    this.safe(() => { const kept = this.state('health_weights_from'); if (!kept || day < kept) this.setState('health_weights_from', day); });
  }
  /** Includes conflict-flagged rows, which pending() intentionally excludes from upload. */
  unsyncedCount() {
    return this.safe(() => this.db.get<{count:number}>(sql`SELECT count(*) AS count FROM sync_outbox WHERE owner_id=${this.owner} AND table_name <> 'purges'`)?.count ?? 0);
  }
  /** A Routines table whose rows are only on this phone: routine sync isn't built in, or this phone hasn't joined. */
  private phoneOnlyRoutines(table: Table) {
    return routineTables.includes(table) && !(this.syncTables().includes(table) && this.routineJoin());
  }
  /** How many live Routines rows an account keeps on this phone alone. With their sync off they are never
   * uploaded or queued, so they are counted where they are stored. Signing out keeps them on this phone for this
   * account (auth/provider.tsx). A demo or phone-only owner has no account, and synced Routines are not phone-only. */
  phoneOnlyRoutineCount() {
    if (this.owner === 'demo' || this.owner === 'guest') return 0;
    return this.safe(() => routineTables.filter(table => this.phoneOnlyRoutines(table)).reduce((count, table) =>
      count + (this.db.get<{count:number}>(sql`SELECT count(*) AS count FROM ${sql.identifier(table)} WHERE owner_id=${this.owner} AND deleted_at IS NULL`)?.count ?? 0), 0));
  }
  /** Changes whenever a Routines row is written or erased: each daily_* table's row count and newest stamp. The
   * Routines store keeps a copy in memory and reads this to learn that another writer changed its rows. */
  routineTablesStamp(): string {
    return this.safe(() => routineTables.map(table => {
      const row = this.db.get<{n:number;m:number|null}>(sql`SELECT count(*) AS n, max(updated_at) AS m FROM ${this.table(table)} WHERE owner_id=${this.owner}`);
      return `${row?.n ?? 0}:${row?.m ?? 0}`;
    // A row from another phone can be older than the newest one here, which neither number shows.
    }).join('|')) + `#${this.reads.routineWrites}`;
  }
  private readState<T>(key: string): T | undefined {
    const value = this.state(key);
    return value === undefined ? undefined : JSON.parse(value) as T;
  }
  private dropState(key: string) { this.db.run(sql`DELETE FROM sync_state WHERE owner_id=${this.owner} AND key=${key}`); }
  private routineJoin() { return this.readState<RoutineJoin>(ROUTINE_JOIN); }
  private hasRoutineRows() {
    return syncedRoutineTables.some(table => !!this.db.get(sql`SELECT 1 FROM ${sql.identifier(table)} WHERE owner_id=${this.owner} AND deleted_at IS NULL LIMIT 1`));
  }
  /** Whether routine sync is built in and this owner has an account it could go to. */
  routineSyncBuiltIn() { return this.syncFlags.dailyRoutines === true && !['demo', 'guest', 'device'].includes(this.owner); }
  routineSync(): RoutineSync {
    const at = (state: RoutineSync['state'], existing = false): RoutineSync => ({ state, existing });
    if (!this.routineSyncBuiltIn()) return at('hidden');
    return this.safe(() => {
      const server = this.readState<RoutineChoice | null>(ROUTINE_SERVER), join = this.routineJoin();
      if (server === undefined) return at('hidden');
      if (join) return at(join.done ? 'on' : 'joining');
      if (this.state(ROUTINE_ANSWER) === 'no') return at('phone');
      // Turned off for the account: that was an answer too, so no phone asks again.
      if (server && !server.on) return at('phone');
      if (server) return this.mayJoinRoutines() ? at('joining') : at('ask', true);
      return at(this.hasRoutineRows() ? 'ask' : 'phone');
    });
  }
  /** What is on this phone alone goes up only after a yes on this phone. A phone with none only receives the account's. */
  private mayJoinRoutines() {
    const answer = this.state(ROUTINE_ANSWER);
    return answer === 'yes' || (answer === undefined && !this.hasRoutineRows());
  }
  /** Stops exchanging routines with the account. Every routine on this phone stays. */
  private leaveRoutines() {
    this.dropState(ROUTINE_JOIN);
    for (const table of syncedRoutineTables) {
      this.dropState(this.cursorKey(table));
      this.db.run(sql`DELETE FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${table}`);
    }
  }
  /** Takes in what the server says the account chose (null: never asked). Another phone may have changed it. */
  noteRoutineChoice(choice: RoutineChoice | null) {
    this.outsideAtomic();
    const before = this.state(ROUTINE_SERVER), next = JSON.stringify(choice);
    const join = this.routineJoin();
    const left = !!join && (!choice?.on || choice.epoch !== join.epoch);
    if (before === next && !left) return;
    this.safe(() => this.db.transaction(() => {
      this.setState(ROUTINE_SERVER, next);
      if (left) this.leaveRoutines();
      // A yes was for the time it was on. Turned off and on again elsewhere, this phone asks before sending its own again.
      if ((left || !choice?.on) && this.state(ROUTINE_ANSWER) === 'yes') this.dropState(ROUTINE_ANSWER);
    }));
    this.notifySync();
  }
  /** The person's answer on this phone. `choice` is the account's answer once the server has taken it. */
  answerRoutines(yes: boolean, choice?: RoutineChoice) {
    this.outsideAtomic();
    if (choice) this.noteRoutineChoice(choice);
    this.safe(() => this.db.transaction(() => {
      this.setState(ROUTINE_ANSWER, yes ? 'yes' : 'no');
      if (!yes) this.leaveRoutines();
    }));
    this.notifySync();
  }
  /**
   * The first exchange with the account, or going on with one that was cut off. Everything live here is queued, however
   * old, and the account's copy is fetched from the start before any of it is sent (sync/engine.ts). Removals made before
   * joining are forgotten: the account never had those rows, and another phone may still be using them.
   * False when this phone may not join.
   */
  beginRoutineJoin(now = Date.now()): boolean {
    this.outsideAtomic();
    const server = this.safe(() => this.readState<RoutineChoice | null>(ROUTINE_SERVER));
    if (!this.routineSyncBuiltIn() || !server?.on) return false;
    if (this.routineJoin()) return true;
    if (!this.safe(() => this.mayJoinRoutines())) return false;
    this.reads.routineWrites++;
    this.safe(() => this.db.transaction(() => {
      this.leaveRoutines();
      // Every row here is at or before this moment, and every later save is after it.
      const at = Math.max(now, Number(this.state('clock') ?? 0), ...syncedRoutineTables.map(table =>
        Number(this.db.get<{stamp:number|null}>(sql`SELECT max(updated_at) AS stamp FROM ${sql.identifier(table)} WHERE owner_id=${this.owner}`)?.stamp ?? 0)));
      this.setState('clock', String(at));
      this.setState(ROUTINE_JOIN, JSON.stringify({ epoch: server.epoch, at, done: false } satisfies RoutineJoin));
      for (const table of syncedRoutineTables) {
        this.db.run(sql`DELETE FROM ${sql.identifier(table)} WHERE owner_id=${this.owner} AND deleted_at IS NOT NULL`);
        this.db.run(sql`INSERT INTO sync_outbox(owner_id,table_name,row_id,revision) SELECT owner_id,${table},id,updated_at || ':' || device_id FROM ${sql.identifier(table)} WHERE owner_id=${this.owner}`);
      }
    }));
    this.notify();
    return true;
  }
  /** The account's whole copy has been fetched: what is queued may go up now. */
  finishRoutineJoin() {
    this.outsideAtomic();
    const join = this.routineJoin();
    if (!join || join.done) return;
    this.safe(() => this.setState(ROUTINE_JOIN, JSON.stringify({ ...join, done: true } satisfies RoutineJoin)));
    this.notifySync();
  }
  /** Whether routine rows may be exchanged at all right now: this phone has joined (or is joining). */
  routinesExchanged() { return !!this.safe(() => this.routineJoin()); }
  /** The yes this phone joined under; the server takes nothing sent under an earlier one. */
  routineEpoch() { return this.safe(() => this.routineJoin())?.epoch; }
  hasUnsynced() {
    return this.safe(() => !!this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name <> 'purges' LIMIT 1`));
  }
  /** A new row's id that holds its time ({@link timedId}). None in Look around first: its samples are known by the ids its own save gives them. */
  idAt(at: number) { return this.owner === 'demo' ? undefined : timedId(at, this.uuid()); }
  save(table: Table, data: Row['data'], id = this.uuid(), now = Date.now()): Row {
    const stamp = this.safe(() => Math.max(now, Number(this.state('clock') ?? 0) + 1));
    const row: Row = {table, owner_id:this.owner, device_id:this.device, id, updated_at:stamp, deleted_at:null, data};
    this.putLocal(row); return row;
  }
  remove(table: Table, id: string, now = Date.now()) {
    const row = this.get(table,id); if (!row) return;
    const stamp = this.safe(() => Math.max(now, Number(this.state('clock') ?? 0) + 1));
    this.putLocal({...row,device_id:this.device,updated_at:stamp,deleted_at:stamp});
  }
  /** How many rows pending() would upload, counted without reading them. */
  pendingCount(): number {
    const tables = this.syncTables().filter(table => table !== 'purges');
    if (!tables.length) return 0;
    return this.safe(() => this.db.get<{count:number}>(sql`SELECT count(*) AS count FROM sync_outbox WHERE owner_id=${this.owner} AND table_name IN (${sql.join(tables.map(table => sql`${table}`), sql`, `)}) AND NOT EXISTS (SELECT 1 FROM sync_conflicts c WHERE c.owner_id=sync_outbox.owner_id AND c.table_name=sync_outbox.table_name AND c.row_id=sync_outbox.row_id)`)?.count ?? 0);
  }
  /** Rows waiting to go up. Routines have their own list, since they go up on their own and only once joined. */
  pending(routines = false): Pending[] {
    if (routines && !this.safe(() => this.routineJoin())?.done) return [];
    return this.safe(() => this.db.all<{table_name:Table;row_id:string;revision:string}>(sql`SELECT table_name,row_id,revision FROM sync_outbox WHERE owner_id=${this.owner} AND table_name <> 'purges' AND NOT EXISTS (SELECT 1 FROM sync_conflicts c WHERE c.owner_id=sync_outbox.owner_id AND c.table_name=sync_outbox.table_name AND c.row_id=sync_outbox.row_id) ORDER BY table_name,row_id`).filter(item => this.syncTables().includes(item.table_name) && routineTables.includes(item.table_name) === routines).map(item => {
      const row = this.get(item.table_name,item.row_id); if (!row) throw new Error('Invalid outbox.'); validateRow(row); return {row:projectSyncRow(row,this.syncFlags),revision:item.revision};
    }));
  }
  conflicts(): SyncConflict[] {
    return this.safe(() => this.db.all<SyncConflict>(sql`SELECT table_name AS "table",row_id AS id,reason FROM sync_conflicts WHERE owner_id=${this.owner} ORDER BY table_name,row_id`));
  }
  private recordConflict(table: Table, id: string) {
    this.table(table);
    this.db.run(sql`INSERT INTO sync_conflicts(owner_id,table_name,row_id,reason) VALUES(${this.owner},${table},${id},'provenance') ON CONFLICT(owner_id,table_name,row_id) DO NOTHING`);
  }
  flagConflict(item: Pending) {
    this.outsideAtomic();
    this.safe(() => {
      if (item.row.owner_id !== this.owner) throw new Error('Owner mismatch.');
      this.recordConflict(item.row.table,item.row.id);
    });
    this.notify();
  }
  ack(items: Pending[], accepted?: Row[]) {
    this.outsideAtomic();
    const writes = this.writes;
    this.safe(() => this.db.transaction(() => {
      if (accepted && accepted.length !== items.length) throw new Error('Invalid acknowledgment.');
      let correctedClock = false;
      for (const [index,item] of items.entries()) {
        if (item.row.owner_id !== this.owner) throw new Error('Owner mismatch.');
        const remote = accepted && canonicalRow(projectSyncRow(accepted[index],this.syncFlags));
        if (remote && (remote.owner_id !== this.owner || remote.table !== item.row.table || remote.id !== item.row.id
          || (remote.table === 'weigh_ins' && remote.data.source !== item.row.data.source))) throw new Error('Invalid acknowledgment.');
        const local = this.get(item.row.table,item.row.id);
        // Only replace the exact sent revision. Edits committed during upload survive.
        if (remote && local && revision(local) === item.revision) {
          this.retainLosingVersion(local,remote);
          // The server nearly always hands back the row as it was sent: writing it again would change nothing.
          const merged = canonicalRow(mergeSyncRow(remote,local,this.syncFlags));
          if (!sameRow(merged,local)) this.write(merged);
          correctedClock ||= remote.updated_at < local.updated_at;
          this.setState('clock',String(Math.max(Number(this.state('clock') ?? 0),remote.updated_at)));
        }
        this.db.run(sql`DELETE FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${item.row.table} AND row_id=${item.row.id} AND revision=${item.revision}`);
        if (REMOVAL_WINS.includes(item.row.table) && !this.waiting(item.row.table,item.row.id)) this.dropState(this.broughtBackKey(item.row.table,item.row.id));
        // It went up with its held-back values, and nothing newer waits: the account has been told.
        if (this.syncFlags.syncedV1Columns && hasGatedColumns(item.row.table) && !this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${item.row.table} AND row_id=${item.row.id}`)) {
          this.dropState(this.unsentKey(item.row.table,item.row.id));
        }
      }
      this.applyPurges();
      if (correctedClock) {
        // Every other local revision (including unsent edits) still contributes.
        const clock = Math.max(0, ...localTables.map(name => Number(this.db.get<{stamp:number}>(sql`SELECT max(updated_at) AS stamp FROM ${this.table(name)} WHERE owner_id=${this.owner}`)?.stamp ?? 0)));
        this.setState('clock',String(clock));
      }
    }));
    // Only a row the server changed redraws the screens; the outbox emptying moves the sync line alone.
    if (this.writes !== writes) this.notify(); else if (items.length) this.notifySync();
  }
  /** Lazy expiry also physically removes stale payloads whenever sync/recovery is used. */
  losingVersions(now = Date.now()): LosingVersion[] {
    return this.safe(() => {
      const versions = this.db.all<{key:string;value:string}>(sql`SELECT key,value FROM sync_state WHERE owner_id=${this.owner} AND key LIKE 'losing:%' ORDER BY key`);
      const retained: LosingVersion[] = [];
      for (const item of versions) {
        try {
          const value = JSON.parse(item.value) as LosingVersion;
          validateRow(value?.row);
          if (value.row.owner_id !== this.owner || value.row.device_id !== this.device ||
              value.row.deleted_at !== null || value.row.table === 'purges' ||
              item.key !== losingVersionKey(value.row) ||
              !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= now ||
              typeof value.winningRevision !== 'string') throw new Error('Invalid recovery copy.');
          const [stamp, device, extra] = value.winningRevision.split(':');
          if (extra !== undefined || String(Number(stamp)) !== stamp) throw new Error('Invalid winning revision.');
          validateRow({...value.row,updated_at:Number(stamp),device_id:device});
          retained.push({...value,key:item.key});
        } catch {
          // Isolate corrupt/legacy entries so sync and deletion can still commit.
          this.dropLosingVersion(item.key);
        }
      }
      return this.trimLosingVersions(retained);
    });
  }
  private trimLosingVersions(retained: LosingVersion[]): LosingVersion[] {
    // Expiry records capture time, unlike the losing edit's author timestamp.
    retained.sort((a,b) => b.expiresAt-a.expiresAt || b.row.updated_at-a.row.updated_at || a.key.localeCompare(b.key));
    for (const value of retained.splice(MAX_LOSING_VERSIONS)) this.dropLosingVersion(value.key);
    return retained;
  }
  private dropLosingVersion(key: string) {
    this.db.run(sql`DELETE FROM sync_state WHERE owner_id=${this.owner} AND key=${key}`);
  }
  private retainLosingVersion(local: Row, remote: Row) {
    const retained = this.losingVersions();
    // A synced local row is ordinary history, even if another phone replaces it.
    const pending = this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${local.table} AND row_id=${local.id} AND revision=${revision(local)}`);
    // Deletions/purges must never leave a restorable copy behind.
    if (!pending || local.deleted_at !== null || remote.deleted_at !== null || local.table === 'purges' ||
        local.device_id !== this.device || remote.device_id === this.device ||
        Object.entries(projectSyncRow(local,this.syncFlags).data).every(([key,value]) => value === (remote.data[key] ?? null))) return;
    const key = losingVersionKey(local);
    // A replay cannot extend the seven-day deadline.
    if (!this.state(key)) {
      const saved = {key,row:local,winningRevision:revision(remote),expiresAt:Date.now()+LOSING_VERSION_TTL_MS};
      this.setState(key,JSON.stringify(saved));
      this.trimLosingVersions([...retained,saved]);
    }
  }
  /** Restore is an explicit new local edit, so normal LWW and outbox rules still apply. */
  restoreLosingVersion(key: string, now = Date.now()): boolean {
    const saved = this.losingVersions(now).find(version => version.key === key);
    if (!saved || saved.row.owner_id !== this.owner || !this.syncTables().includes(saved.row.table)) return false;
    const current = this.get(saved.row.table,saved.row.id);
    if (!current || current.deleted_at !== null || revision(current) !== saved.winningRevision) {
      this.dropLosingVersion(key);
      this.notify();
      return false;
    }
    this.atomic(() => {
      this.save(saved.row.table,saved.row.data,saved.row.id,now);
      this.dropLosingVersion(key);
    });
    return true;
  }
  private waiting(table: Table, id: string) {
    return !!this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${table} AND row_id=${id}`);
  }
  /** Another phone's removal that this one took back (a restored backup), until the account has that. Its own it always knows. */
  private broughtBackKey(table: Table, id: string) { return `brought-back:${table}:${id}`; }
  /**
   * Routines only: which side stays when one phone removed something and the other, not knowing, changed it. The later save
   * would bring a removed item back, so there the removal stays, whichever came last. A person's own type is the other way
   * round: it goes with its last item, so one that an item here still has stays. Undefined: the later save stays, as everywhere.
   */
  private routineWinner(local: Row, remote: Row): 'local' | 'remote' | undefined {
    if (local.table === 'daily_types' && (local.deleted_at === null) !== (remote.deleted_at === null)) {
      const used = this.db.get(sql`SELECT 1 FROM daily_items WHERE owner_id=${this.owner} AND deleted_at IS NULL AND type=${`type_${local.id}`} LIMIT 1`);
      return !used ? undefined : local.deleted_at === null ? 'local' : 'remote';
    }
    if (!REMOVAL_WINS.includes(local.table) || isRemoved(local) === isRemoved(remote) || !this.waiting(local.table,local.id)) return undefined;
    if (isRemoved(local)) return 'local';
    const known = remote.device_id === this.device || this.state(this.broughtBackKey(local.table,local.id)) === revision(remote);
    return known ? undefined : 'remote';
  }
  private dormantKey(table: Table, id: string) { return `dormant-v1:${table}:${id}`; }
  private dormantFields(table: Table, id: string): readonly string[] | undefined {
    const value = this.state(this.dormantKey(table,id));
    // Existing OFF markers mean every gated column needs reconciliation.
    if (value === undefined) return undefined;
    const gated = gatedColumns(table);
    if (value === '1') return gated;
    try {
      const fields: unknown = JSON.parse(value);
      const valid = Array.isArray(fields) ? fields.filter((key): key is string => typeof key === 'string' && gated.includes(key)) : [];
      return valid.length ? valid : gated;
    } catch { return gated; }
  }
  private clearDormant(table: Table, id: string) {
    this.db.run(sql`DELETE FROM sync_state WHERE owner_id=${this.owner} AND key=${this.dormantKey(table,id)}`);
  }
  private toldKey(table: Table) { return `told-v1:${table}`; }
  private unsentKey(table: Table, id: string) { return `unsent-v1:${table}:${id}`; }
  /** Held-back values written here that the account hasn't been told, once it has been told the rest. Before that none were. */
  private noteUnsent(table: Table, id: string, added: readonly string[], cleared: readonly string[]) {
    if (this.state(this.toldKey(table)) === undefined || (!added.length && !cleared.length)) return;
    const next = [...new Set([...this.readState<string[]>(this.unsentKey(table,id)) ?? [],...added])].filter(key => !cleared.includes(key));
    if (next.length) this.setState(this.unsentKey(table,id),JSON.stringify(next)); else this.dropState(this.unsentKey(table,id));
  }
  /** Which of a row's held-back columns the account was never told, so that nothing there doesn't mean cleared. */
  private neverSent(table: Table, id: string, fields: readonly string[]): readonly string[] {
    if (this.state(this.toldKey(table)) === undefined) return fields;
    const unsent = this.readState<string[]>(this.unsentKey(table,id)) ?? [];
    return fields.filter(key => unsent.includes(key));
  }
  private replayKey(table: Table) { return `replay:v1:${table}`; }
  private needsV1Replay(table: Table) {
    // Missing records conservatively require one full replay after upgrade, even
    // for existing ON users: absence cannot distinguish legacy OFF history.
    return this.state(this.replayKey(table)) !== 'complete';
  }
  /** OFF local values must see a complete ON pull before promotion.
   * Local-only owners never pull and never enqueue uploads. */
  canPromotePreferences(table: 'machine_notes' | 'settings' | 'custom_exercises' | 'routine_exercises' | 'entries') {
    return this.syncFlags.syncedV1Columns && (this.owner === 'guest' || this.owner === 'demo' ||
      this.safe(() => this.state(this.replayKey(table)) === 'complete'));
  }
  private cursorKey(table: Table) { return `cursor:${this.syncFlags.syncedV1Columns && hasGatedColumns(table) ? 'v1:' : ''}${table}`; }
  cursor(table: Table) { return this.safe(() => this.state(this.cursorKey(table)) ?? '0'); }
  /** complete is supplied by the engine only after exhausting the table replay. */
  applyPage(table: Table, page: ServerRow[], cursor: string, complete = false, after = this.cursor(table)) {
    this.outsideAtomic();
    this.reads.purges.clear();
    const replay = () => this.safe(() => this.state(this.replayKey(table)));
    const before = replay(), writes = this.writes;
    try { this.applyPageRows(table, page, cursor, complete, after); } finally { this.reads.purges.clear(); }
    // A foreground sync pulls every table, nearly always empty, and a save comes back down as it was sent: only a page
    // that wrote a row or finished a replay redraws the app. Anything else on a page (a conflict set aside) moves the sync line.
    if (this.writes !== writes || replay() !== before) this.notify(); else if (page.length) this.notifySync();
  }
  private applyPageRows(table: Table, page: ServerRow[], cursor: string, complete: boolean, after: string) {
    this.safe(() => this.db.transaction(() => {
      this.table(table);
      if (!this.syncTables().includes(table)) throw new Error('Sync feature disabled.');
      if (!/^\d+$/.test(after) || !/^\d+$/.test(cursor) || BigInt(cursor) < BigInt(after)) throw new Error('Invalid cursor.');
      let clock = Number(this.state('clock') ?? 0);
      const join = routineTables.includes(table) ? this.routineJoin() : undefined;
      // Left while this page was on its way (turned off, or a different account answer): nothing of it is taken in.
      if (routineTables.includes(table) && !join) return;
      for (const remote of page) {
        const row = projectSyncRow(remote.row,this.syncFlags);
        validatePulledRow(row);
        if (row.owner_id !== this.owner || row.table !== table || !/^\d+$/.test(remote.server_seq) || BigInt(remote.server_seq) > BigInt(cursor)) throw new Error('Invalid page.');
        const local = this.get(table,row.id);
        clock = Math.max(clock, row.updated_at);
        if (local?.table === 'weigh_ins' && local.data.source !== row.data.source) {
          this.recordConflict(table,row.id); continue;
        }
        if (this.db.get(sql`SELECT 1 FROM sync_conflicts WHERE owner_id=${this.owner} AND table_name=${table} AND row_id=${row.id}`)) continue;
        // Joining: where the account and this phone both have an entry from before, the account's copy stays. Which was
        // saved last says nothing then: a restored backup carries the time it was restored, not when it was made.
        const accountWins = !!join && !join.done && !!local && local.updated_at <= join.at && revision(local) !== revision(row);
        const winner = join && local && !accountWins ? this.routineWinner(local,row) : undefined;
        if (winner === 'local' && compareRows(row,local!) > 0) {
          // It goes up again, just newer than the server's.
          const sent = this.write({...local!,updated_at:row.updated_at+1,device_id:this.device,deleted_at:local!.deleted_at === null ? null : row.updated_at+1});
          clock = Math.max(clock,sent.updated_at);
          this.db.run(sql`INSERT INTO sync_outbox(owner_id,table_name,row_id,revision) VALUES(${this.owner},${table},${row.id},${revision(sent)}) ON CONFLICT(owner_id,table_name,row_id) DO UPDATE SET revision=excluded.revision`);
          continue;
        }
        const theirs = accountWins || winner === 'remote';
        const order = theirs ? 1 : local ? compareRows(row,local) : 1;
        // Refill only unauthored gated fields, even for a newer pending base edit.
        const dormant = this.syncFlags.syncedV1Columns ? this.dormantFields(table,row.id) : undefined;
        const hydrate = local && this.syncFlags.syncedV1Columns && (dormant ||
          (order === 0 && !this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${table} AND row_id=${row.id}`)));
        // Values from while the switch was off that the account never got. They stay, and go up below.
        const unsent = local && (hydrate || (order > 0 && dormant)) ? unsentFields(row,local,this.neverSent(table,row.id,dormant ?? gatedColumns(table))) : [];
        if (order > 0) {
          // retainLosingVersion requires this exact local revision in the outbox.
          if (local) this.retainLosingVersion(local,row);
          const merged = mergeSyncRow(row,local,this.syncFlags);
          this.write(canonicalPulledRow({...merged,data:{...merged.data,...Object.fromEntries(unsent.map(key=>[key,local!.data[key]]))}}));
          if (theirs) this.db.run(sql`DELETE FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${table} AND row_id=${row.id}`);
          // An OFF merge retains local gated values even when the server base
          // wins. Mark them regardless of an older ON revision in the outbox.
          if (!this.syncFlags.syncedV1Columns && hasGatedColumns(table) && row.deleted_at === null) {
            this.setState(this.dormantKey(table,row.id),'1');
          }
        }
        else if (hydrate) {
          const hydrated = hydrateSyncRow(row,local!,dormant,unsent);
          if (hydrated) this.write(canonicalPulledRow(hydrated));
        }
        if (dormant) this.clearDormant(table,row.id);
        // A newer edit still waiting here takes them along. Otherwise the row goes up again, just newer than the server's.
        if (unsent.length && !(order < 0 && this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${table} AND row_id=${row.id}`))) {
          const kept = this.get(table,row.id)!;
          // Inside a deleted date range: it went, and it stays gone.
          if (kept.deleted_at !== null) continue;
          const sent = this.write({...kept,updated_at:Math.max(kept.updated_at,row.updated_at)+1,device_id:this.device});
          clock = Math.max(clock,sent.updated_at);
          this.noteUnsent(table,row.id,unsent,[]);
          this.db.run(sql`INSERT INTO sync_outbox(owner_id,table_name,row_id,revision) VALUES(${this.owner},${table},${row.id},${revision(sent)}) ON CONFLICT(owner_id,table_name,row_id) DO UPDATE SET revision=excluded.revision`);
        }
      }
      this.applyPurges();
      this.setState('clock', String(clock));
      // An edit/OFF pull may have reset progress while this page was in flight.
      // Its rows remain useful, but it cannot advance or complete that replay.
      if (this.cursor(table) !== after) return;
      this.setState(this.cursorKey(table),cursor);
      // custom_exercises is ON-only in syncTables: its OFF arm is unreachable;
      // the shared completion path still marks its ON replay for preference promotion.
      if (hasGatedColumns(table) || table === 'custom_exercises') {
        if (!this.syncFlags.syncedV1Columns) {
          this.setState(this.replayKey(table),'needed');
          this.setState(`cursor:v1:${table}`,'0');
        } else if (complete) {
          this.setState(this.replayKey(table),'complete');
          // From here on the account knows every held-back value here but the ones noted since (noteUnsent).
          if (this.state(this.toldKey(table)) === undefined) {
            this.setState(this.toldKey(table),'1');
            for (const { row_id } of this.db.all<{row_id:string}>(sql`SELECT row_id FROM sync_outbox WHERE owner_id=${this.owner} AND table_name=${table}`)) {
              const waiting = this.get(table,row_id);
              if (waiting?.deleted_at === null) this.noteUnsent(table,row_id,gatedColumns(table).filter(key => waiting.data[key] != null),[]);
            }
          }
        }
      }
    }));
  }
  /** What a check-off took off the on-hand count stays taken when a deleted date range takes the check-off. The account sees to
   * that for the ones it holds; one still waiting to go up goes up first, so it can. False: leave that one for now. */
  private releaseUsed(log: Row): boolean {
    if (!this.syncTables().includes('daily_logs')) return true;
    if (this.routineJoin()) return !this.db.get(sql`SELECT 1 FROM sync_outbox WHERE owner_id=${this.owner} AND table_name='daily_logs' AND row_id=${log.id}`);
    const used = Number(log.data.on_hand_used ?? 0), item = this.get('daily_items',String(log.data.item_id));
    if (log.data.status !== 'done' || log.data.undone === 1 || !(used > 0) || item?.deleted_at !== null || item.data.on_hand_total == null) return true;
    this.write({...item,updated_at:item.updated_at+1,device_id:this.device,data:{...item.data,on_hand_total:Math.max(0,Math.round((Number(item.data.on_hand_total)-used)*1e6)/1e6)}});
    return true;
  }
  /** Within the caller's transaction. Children must be wiped before references. */
  private applyPurges() {
    const markers=this.purgeMarkers();
    // Recovery copies come only from sync, which the sample and guest data never do: no need to look for them on each save.
    for (const saved of this.owner === 'demo' || this.owner === 'guest' ? [] : this.losingVersions()) {
      const current = this.get(saved.row.table,saved.row.id);
      if (current?.deleted_at !== null || markers.some(marker => matchesPurge(saved.row,marker,(table,id)=>this.get(table,id)))) {
        this.dropLosingVersion(saved.key);
      }
    }
    for (const marker of markers) {
      for (const table of ['sets','entries','sessions','weigh_ins','measurements','cardio_sessions','food_entries','plan_days','photos','daily_logs'] as const) {
        for (const row of this.list(table)) {
          // Health-origin rows remain local and never enter a sync outbox.
          if (!matchesPurge(row,marker,(parent,id)=>this.get(parent,id))) continue;
          if (table === 'daily_logs' && !this.releaseUsed(row)) continue;
          const dead=this.write(purgeTombstone(row,marker));
          this.db.run(sql`UPDATE sync_outbox SET revision=${revision(dead)} WHERE owner_id=${this.owner} AND table_name=${table} AND row_id=${row.id}`);
        }
      }
    }
  }
}
/** Device metadata is local-only and has no account data. */
export function deviceId(db: ExpoSQLiteDatabase, uuid: () => string) {
  const current = db.get<{value:string}>(sql`SELECT value FROM sync_state WHERE owner_id='device' AND key='id'`);
  if (current) return current.value;
  const id = uuid(); db.run(sql`INSERT INTO sync_state(owner_id,key,value) VALUES('device','id',${id})`); return id;
}
export type LocalQuery = SQL;
