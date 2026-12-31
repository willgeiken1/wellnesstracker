import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { Repository } from '../data/repository';
import type { SyncEngine, SyncStatus } from '../data/sync/engine';

/* The sync line's live numbers, kept out of the account (auth/provider.tsx) so that a save redraws only what shows them. Its own
   file outside auth/, which the phone-only build never loads: there, and wherever a test stands in for the account, the
   account's own fields stand in for sync. Nothing here talks to a server. */

/** The account's repository and sync engine, which change only with the account, for the few screens that show live sync. */
export const SyncSource = createContext<{ repo: Repository | null; engine: SyncEngine | null } | null>(null);
/** The account (provider.tsx's AuthContext). Kept here so this file needs nothing from provider.tsx: only the fields the
 * phone-only build fills in instead of sync are read. */
export const AccountContext = createContext<Partial<LiveSync> | null>(null);
const still = () => () => {};
/** Changes waiting to sync and conflicts, worked out once per change to the data however many screens show them. */
const counted = new WeakMap<Repository, { revision: number; pending: number; conflicts: number }>();
function countsOf(repo: Repository) {
  const revision = repo.getSyncRevision?.() ?? repo.getRevision?.();
  const known = revision === undefined ? undefined : counted.get(repo);
  if (known && known.revision === revision) return known;
  const next = { revision: revision ?? -1, pending: repo.pendingCount(), conflicts: repo.conflicts().length };
  if (revision !== undefined) counted.set(repo, next);
  return next;
}
export interface LiveSync { pending: number; conflicts: number; syncStatus: SyncStatus }
/**
 * The sync line's live numbers: changes waiting, conflicts and the engine's status. Read here rather than from the account so
 * that only what shows them redraws when they move (they change on every save), not every screen and tile that reads the account.
 * Without the account's sync (the phone-only build), the account's own fields stand in.
 */
export function useSyncState(): LiveSync {
  const source = useContext(SyncSource), auth = useContext(AccountContext);
  const repo = source?.repo ?? null, engine = source?.engine ?? null;
  // A sent save moves only what is waiting, not the data: the repository says so apart from its data changes.
  const onRepo = useCallback((l: () => void) => (repo?.subscribeSync ? repo.subscribeSync(l) : repo?.subscribe(l)) ?? (() => {}), [repo]);
  const onEngine = useCallback((l: () => void) => engine?.subscribe(l) ?? (() => {}), [engine]);
  const pending = useSyncExternalStore(source ? onRepo : still, () => source ? (repo ? countsOf(repo).pending : 0) : auth?.pending ?? 0);
  const conflicts = useSyncExternalStore(source ? onRepo : still, () => source ? (repo ? countsOf(repo).conflicts : 0) : auth?.conflicts ?? 0);
  const syncStatus = useSyncExternalStore(source ? onEngine : still, () => source ? engine?.status ?? 'idle' : auth?.syncStatus ?? 'idle');
  return { pending, conflicts, syncStatus };
}
export interface SaveChoice {
  /** hidden: nothing to ask or show. ask: the question is open (`existing`: another phone already saved some). phone: kept on
   * this phone. joining, on: saved to the account. */
  state: 'hidden' | 'ask' | 'phone' | 'joining' | 'on'; existing: boolean;
  /** Saves to the account (or stops, which erases the account's copy). Rejects, with nothing changed, without a connection. */
  choose(on: boolean): Promise<void>;
  /** Keeps it on this phone, without asking the server anything. */
  keep(): void;
}
/** Where the person stands on saving what this phone keeps to itself (Routines) to their account. */
export function useSaveChoice(): SaveChoice {
  const source = useContext(SyncSource), repo = source?.repo ?? null, engine = source?.engine ?? null;
  const onRepo = useCallback((l: () => void) => {
    if (!repo) return () => {};
    const off = [repo.subscribe(l), repo.subscribeSync?.(l)];
    return () => off.forEach(f => f?.());
  }, [repo]);
  // One string, so the same answer is the same snapshot.
  const now = useSyncExternalStore(onRepo, () => { const s = repo?.routineSync?.(); return s ? `${s.state} ${s.existing}` : 'hidden false'; });
  const [state, existing] = now.split(' ') as [SaveChoice['state'], string];
  return {
    state, existing: existing === 'true',
    async choose(on) {
      if (!engine) throw new Error('Sync unavailable.');
      await engine.chooseRoutines(on);
      if (on) void engine.sync();
    },
    keep() { repo?.answerRoutines(false); },
  };
}
/** Counts each finished pull from the server, for what has to look again once new rows have come down. */
export function useSyncPullRevision(): number {
  const engine = useContext(SyncSource)?.engine ?? null;
  const onEngine = useCallback((l: () => void) => engine?.subscribe(l) ?? (() => {}), [engine]);
  return useSyncExternalStore(onEngine, () => engine?.pullRevision ?? 0);
}
