import type { SupabaseClient } from '@supabase/supabase-js';
import { columns, fromAcknowledgment, fromWire, pushRow, routineTables, validateRow, type Row, type Table } from '../rows';
import type { RoutineChoice } from '../repository';
import { DEFAULT_SYNC_FLAGS, projectSyncRow, syncFields, type SyncFlags } from './flags';
import { ProvenanceConflict, RoutinesOff, SyncAttention } from './conflict';
import type { Transport } from './engine';

/** The version of the question people answer (features/save-choice/sheet.tsx), kept with their yes. Raise it when
 * what they are told changes. */
export const ROUTINE_NOTICE = 1;

export class SupabaseTransport implements Transport {
  readonly syncFlags: Readonly<SyncFlags>;
  constructor(private client: SupabaseClient, readonly owner: string, flags: SyncFlags = DEFAULT_SYNC_FLAGS) { this.syncFlags = Object.freeze({...flags}); }

  private async request<T>(operation: () => PromiseLike<T>): Promise<T> {
    try { return await operation(); }
    catch { throw new Error('Sync unavailable.'); }
  }

  /** Only a refusal that the database itself gave (a 4xx with a PostgREST or Postgres error code: a missing
   * table or function, a permission or a rejected row) needs attention. Anything else is treated as offline,
   * because a retry can fix it: no connection, server trouble, an expired sign-in, rate limits, or a reply from
   * something in the way, like a Wi-Fi sign-in page or a proxy. */
  private refused(status: number | undefined, code: string | undefined): Error {
    const fromDatabase = !!status && status >= 400 && status < 500 && ![401, 407, 408, 429].includes(status)
      && !!code && /^(PGRST\d{3}|[0-9A-Z]{5})$/.test(code) && code !== 'PGRST301';
    return fromDatabase ? new SyncAttention() : new Error('Sync unavailable.');
  }
  /** A row this phone holds, or a reply that parsed but fails its checks, fails the same way on every retry. */
  private checked<T>(read: () => T): T {
    try { return read(); } catch { throw new SyncAttention(); }
  }

  private async checkOwner() {
    const { data, error } = await this.request(() => this.client.auth.getSession());
    if (error || data.session?.user.id !== this.owner) throw new Error('Sync account changed.');
  }

  async push(rows: Row[], epoch?: number) {
    await this.checkOwner();
    for (const row of rows) {
      this.checked(() => validateRow(row));
      if (row.owner_id !== this.owner) throw new Error('Sync account changed.');
    }
    const payload = rows.map(row=>pushRow(projectSyncRow(row,this.syncFlags)));
    // Routines go up through their own function, never mixed with anything else.
    const routines = rows.filter(row => routineTables.includes(row.table)).length;
    if (routines && routines !== rows.length) throw new SyncAttention();
    const { data, error, status } = await this.request(() => routines ? this.client.rpc('sync_push_routines', { rows: payload, p_epoch: epoch ?? 0 }) : this.client.rpc('sync_push', { rows: payload }));
    if (error?.code === 'P2001') throw new ProvenanceConflict();
    if (error?.code === 'P2002') throw new RoutinesOff();
    if (error) throw this.refused(status, error.code);
    // No list at all is what a sign-in page or an empty reply looks like; a list of the wrong length is the server's.
    if (!Array.isArray(data)) throw new Error('Sync unavailable.');
    if (data.length !== rows.length) throw new SyncAttention();
    return data.map((value,index) => {
      const accepted = this.checked(() => projectSyncRow(fromAcknowledgment(projectSyncRow(value as Row,this.syncFlags)),this.syncFlags));
      if (accepted.owner_id !== this.owner || accepted.table !== rows[index].table || accepted.id !== rows[index].id) throw new SyncAttention();
      return accepted;
    });
  }

  /** What the account answered about routines; null when it was never asked, `unavailable` while the server has no
   * place for them yet (an app update can arrive before the server's). */
  async routineChoice(): Promise<RoutineChoice | null | 'unavailable'> {
    await this.checkOwner();
    const { data, error, status } = await this.request(() => this.client.from('save_choice').select('is_on,epoch').eq('owner_id', this.owner).limit(1));
    if (error && ['42P01', 'PGRST205'].includes(error.code)) return 'unavailable';
    if (error) throw this.refused(status, error.code);
    if (!Array.isArray(data)) throw new Error('Sync unavailable.');
    return data.length ? this.choice(data[0]) : null;
  }
  /** Tells the server the person's answer. No erases the account's copy; every phone keeps its own. */
  async chooseRoutines(on: boolean): Promise<RoutineChoice> {
    await this.checkOwner();
    const { data, error, status } = await this.request(() => this.client.rpc('save_choose', { p_on: on, p_notice: ROUTINE_NOTICE }));
    if (error) throw this.refused(status, error.code);
    return this.choice(data);
  }
  private choice(input: unknown): RoutineChoice {
    const value = input as { is_on?: unknown; epoch?: unknown } | null;
    if (typeof value?.is_on !== 'boolean' || !Number.isSafeInteger(value.epoch)) throw new Error('Sync unavailable.');
    return { on: value.is_on, epoch: value.epoch as number };
  }

  async pull(table: Table, after: string, limit: number) {
    await this.checkOwner();
    if (!Object.hasOwn(columns, table) || !/^\d+$/.test(after) || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new SyncAttention();
    }
    // Cast bigint before JSON serialization, but filter/order the physical bigint column.
    const fields = ['owner_id', 'id', 'updated_at', 'deleted_at', 'device_id', ...Object.keys(syncFields(table,this.syncFlags)), 'server_seq::text'].join(',');
    const { data, error, status } = await this.request(() => this.client.from(table).select(fields)
      .eq('owner_id', this.owner).gt('server_seq', after).order('server_seq', { ascending: true }).limit(limit));
    if (error) throw this.refused(status, error.code);
    if (!Array.isArray(data)) throw new Error('Sync unavailable.');
    return this.checked(() => (data as unknown as Record<string, unknown>[]).map(row => fromWire(table, row, syncFields(table,this.syncFlags))));
  }
}
