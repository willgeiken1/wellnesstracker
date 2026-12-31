import { ProvenanceConflict, RoutinesOff, SyncAttention } from './conflict';
import type { Pending, Repository, RoutineChoice } from '../repository';
import { syncedRoutineTables, type Row, type ServerRow, type Table } from '../rows';
import { DEFAULT_SYNC_FLAGS, hasGatedColumns, type SyncFlags } from './flags';
export interface Transport {
  readonly syncFlags?: Readonly<SyncFlags>;
  readonly owner: string;
  /** `epoch`: for routines, the yes this phone joined under. */
  push(rows: Row[], epoch?: number): Promise<Row[] | void>;
  pull(table: Table, after: string, limit: number): Promise<ServerRow[]>;
  /** Routine sync only: the account's answer, and changing it. */
  routineChoice?(): Promise<RoutineChoice | null | 'unavailable'>;
  chooseRoutines?(on: boolean): Promise<RoutineChoice>;
}
/** `offline`: a later try may well work. `attention`: the last try failed in a way a connection won't fix. */
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'attention';
export class SyncEngine {
  status: SyncStatus = 'idle';
  initialPullComplete = false;
  pullRevision = 0;
  private active = true;
  private flight?: Promise<void>;
  private requested = false;
  private listeners = new Set<() => void>();
  /** `readyRoutines` puts this phone's routines in the shape that syncs (sqlite-store.ts readyRoutinesForSync). It runs right
   * before anything of them is queued or taken in. */
  constructor(readonly repository: Repository, private transport: Transport, private pageSize = 100, private readyRoutines: () => void = () => {}) {
    if (repository.syncFlags.syncedV1Columns !== (transport.syncFlags ?? DEFAULT_SYNC_FLAGS).syncedV1Columns) throw new Error('Sync feature flags must match.');
    if ((repository.syncFlags.dailyRoutines === true) !== ((transport.syncFlags ?? DEFAULT_SYNC_FLAGS).dailyRoutines === true)) throw new Error('Sync feature flags must match.');
    if (repository.owner !== transport.owner || ['guest','demo'].includes(repository.owner)) throw new Error('Sync requires the matching signed-in account.');
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => {this.listeners.delete(listener);}; }
  private setStatus(status: SyncStatus) { this.status=status; this.listeners.forEach(l=>l()); }
  sync(): Promise<void> {
    if (!this.active) return Promise.resolve();
    if (this.flight) { this.requested = true; return this.flight; }
    this.flight = (async () => {
      do {
        this.requested = false;
        await this.run();
      } while (this.active && this.requested);
    })().finally(() => { this.flight = undefined; });
    return this.flight;
  }
  private async pushBatch(batch: Pending[], epoch?: number): Promise<void> {
    if (!this.active) return;
    try {
      const rows = batch.map(p=>p.row), accepted = await (epoch === undefined ? this.transport.push(rows) : this.transport.push(rows,epoch));
      if (this.active) {
        try { this.repository.ack(batch,Array.isArray(accepted)?accepted:undefined); } catch { throw new SyncAttention(); }
      }
    } catch (error) {
      if (!this.active) return;
      if (!(error instanceof ProvenanceConflict)) throw error;
      // The RPC batch is atomic. Isolate only a dedicated provenance failure;
      // ordinary outages leave the entire batch pending for a later sync.
      if (batch.length === 1) this.repository.flagConflict(batch[0]);
      else for (const item of batch) await this.pushBatch([item],epoch);
    }
  }
  private async pullTable(table: Table) {
    let more=true;
    const routines=syncedRoutineTables.includes(table);
    while (more && this.active) {
      if (routines) {
        if (!this.repository.routinesExchanged()) throw new RoutinesOff();
      }
      const after=this.repository.cursor(table);
      const page=await this.transport.pull(table,after,this.pageSize);
      if (!this.active) return;
      let cursor=after;
      for (const item of page) {
        if (!/^\d+$/.test(item.server_seq) || BigInt(item.server_seq)<=BigInt(cursor)) throw new SyncAttention();
        cursor=item.server_seq;
      }
      more=page.length===this.pageSize;
      if (routines) this.ready();
      // Completion is known only after the final (possibly empty) page.
      try { this.repository.applyPage(table,page,cursor,!more,after); } catch { throw new SyncAttention(); }
      // A reset during the final page still requires another pull before push.
      more ||= this.repository.cursor(table) !== cursor;
    }
  }
  /** A local write that fails is not a lost connection: waiting for one won't fix it. */
  private ready() { try { this.readyRoutines(); } catch { throw new SyncAttention(); } }
  /**
   * Routines, after everything else and on their own, so a problem here never holds up the rest. Nothing goes up or comes
   * down unless the account said yes and this phone joined. A first join fetches the account's whole copy before it sends
   * anything; cut off part way, the next run goes on from the last page.
   */
  private async runRoutines() {
    const { repository, transport } = this;
    if (!transport.routineChoice || !repository.routineSyncBuiltIn()) return;
    const choice = await transport.routineChoice();
    if (!this.active || choice === 'unavailable') return;
    repository.noteRoutineChoice(choice);
    if (!choice?.on) return;
    this.ready();
    if (!repository.beginRoutineJoin()) return;
    try {
      if (repository.routineSync().state === 'joining') {
        for (const table of syncedRoutineTables) await this.pullTable(table);
        if (!this.active) return;
        repository.finishRoutineJoin();
      }
      // What this phone changed may have been removed elsewhere meanwhile, so that is fetched before it goes up (routineWinner).
      const changed=new Set(repository.pending(true).map(p=>p.row.table));
      for (const table of syncedRoutineTables) if (changed.has(table) && table!=='daily_logs') await this.pullTable(table);
      const pending=repository.pending(true);
      for (let i=0;i<pending.length;i+=100) {
        if (!this.active) return;
        await this.pushBatch(pending.slice(i,i+100),repository.routineEpoch());
      }
      for (const table of syncedRoutineTables) await this.pullTable(table);
    } catch (error) {
      // Turned off between the question and the answer: the next run reads the new choice. What is queued stays queued.
      if (!(error instanceof RoutinesOff)) throw error;
    }
  }
  /** The person's answer, once the server has it. After a yes the next sync sends what is on this phone and fetches what the
   * account has; a no erases the account's copy. Throws, with nothing changed, when the server can't be reached. */
  async chooseRoutines(on: boolean): Promise<void> {
    if (!this.active || !this.transport.chooseRoutines) throw new Error('Sync unavailable.');
    // Nothing of a run already under way may land after a no.
    await this.flight;
    const choice = await this.transport.chooseRoutines(on);
    if (!this.active) return;
    this.repository.answerRoutines(on, choice);
  }
  private async run() {
    this.setStatus('syncing');
    try {
      await this.pullTable('purges');
      // Replay v1 columns before an enabled upload can publish dormant values.
      if (this.repository.syncFlags.syncedV1Columns) {
        for (const table of this.repository.syncTables().filter(hasGatedColumns)) await this.pullTable(table);
      }
      // Snapshot revisions prevent a successful old push from acknowledging a newer edit.
      const pending=this.repository.pending();
      for (let i=0;i<pending.length;i+=100) {
        if (!this.active) return;
        const batch=pending.slice(i,i+100);
        await this.pushBatch(batch);
      }
      for (const table of this.repository.syncTables().filter(t=>t!=='purges'&&!syncedRoutineTables.includes(t))) await this.pullTable(table);
      try { await this.runRoutines(); } catch (error) {
        // A refusal won't mend by waiting, so it must not keep a first sync, and what waits for one, unfinished for ever.
        if (this.active && error instanceof SyncAttention) { this.initialPullComplete=true; this.pullRevision++; }
        throw error;
      }
      if (this.active) { this.initialPullComplete=true; this.pullRevision++; this.setStatus('idle'); }
    } catch (error) { if (this.active) this.setStatus(error instanceof SyncAttention ? 'attention' : 'offline'); }
  }
  close() { this.active=false; this.listeners.clear(); }
}
/** Network/AppState are injected at the application boundary. No timer survives sign-out. */
export function syncTriggers(engine: SyncEngine, schedule = setTimeout, cancel = clearTimeout) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed=()=>{
    if (!engine.repository.pendingCount()) return;
    if (timer) cancel(timer);
    timer=schedule(()=>{timer=undefined; void engine.sync();},2000);
  };
  const unsubscribe=engine.repository.subscribe(changed);
  return {
    foreground:()=>engine.sync(), reconnect:()=>engine.sync(), now:()=>engine.sync(),
    stop:()=>{unsubscribe();if(timer)cancel(timer);engine.close();},
  };
}
