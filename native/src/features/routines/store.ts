import { useCallback, useSyncExternalStore } from 'react';
import { useAwayStore } from '@/features/shell/scene-away';
import type { Repository } from '@/data/repository';
import {
  ALL_DAYS, MAX_ON_HAND, clock, cleanTypeName, demoState, emptyState, itemById, normalize, nowOf, pretty, rById, typeByName,
  type HiddenRoutine, type Item, type ItemKind, type ItemType, type Mark, type Now, type Routine, type RoutineColor, type RoutinesState,
} from './model';
import { dropWhenOwnerChanges } from '@/core/session-memory';
import { customTypeId, routineUuid } from './model/ids';
import { guardRoutinesStore, peekRoutinesState, routineTablesIo } from './data/sqlite-store';

/*
 * The Routines data adapter. The screens and tiles talk only to `RoutinesStore`. `createLocalRoutinesStore` keeps each
 * account's routines on the phone, in that account's daily_* tables (data/sqlite-store.ts): a routine, an item, its place
 * in a routine, a pause and a check-off are each a row of their own. ROUTINES_KEY is only where an earlier build kept the
 * whole state as one JSON document; one found there is moved into the tables and the key is cleared.
 * The store the tab and the Home tiles share is dropped when the account changes or signs out (core/session-memory.ts).
 */

export const ROUTINES_KEY = 'routines';

export interface NewItem {
  name: string; type: ItemType | ''; kind: ItemKind; amt: number | null; unit: string;
  routines: string[]; time: number | null; hand: string; mixed: string; note: string | null;
  /** A type the person just named; it wins over `type`. A name that is already a type picks that one. */
  newType?: string;
}
/** A name picked from the library (library.ts): a check-off with no amount. */
export interface LibraryPick { name: string; type: ItemType }
export interface NewRoutine { name: string; from: number; to: number; days: number[]; color: RoutineColor; items: string[];
  /** Names picked from the library, each made into an item of this routine. */
  picks?: LibraryPick[] }
/** What undoes a change. */
export type Undo = () => void;

export interface RoutinesStore {
  /** The whole state as it is now. The same object until something changes. */
  read(): RoutinesState;
  subscribe(listener: () => void): () => void;
  /** Ticks an item off for a day (today by default), or takes the tick away. Keeps the on-hand count in step. */
  toggleDone(itemId: string, day?: string): void;
  /** Skips an item for today, or takes the skip back. */
  toggleSkip(itemId: string, day?: string): void;
  addItem(draft: NewItem): { item: Item; undo: Undo };
  /** Changes an item to what the sheet holds. What was logged for it stays as it was. */
  updateItem(itemId: string, draft: NewItem): void;
  /** Takes an item out of every routine and tab. What was logged for it stays in History. */
  removeItem(itemId: string): Undo;
  /** Gives one of the person's own types another name. False when another type already has it. */
  renameType(typeId: ItemType, name: string): boolean;
  addRoutine(draft: NewRoutine): Routine;
  /** Puts the routines in this order (ids not listed keep their place at the end). */
  reorder(ids: string[]): void;
  /** Brings a hidden routine back onto the tab. */
  restore(id: string): Undo;
  pause(routineId: string, until: string, why: string | null): Undo;
  resume(routineId: string): void;
  setRemind(routineId: string, on: boolean): void;
}

function onHandStep(i: Item) { return i.vial ? 1 : i.perDay ? (i.unit === 'g' ? (i.amt ?? 1) : 1) : 0; }
/** What a check-off's row says. */
const TICK = 'Tick when done';
/** The typed count, inside the most it can be. */
const handOf = (d: Pick<NewItem, 'hand'>) => Math.min(MAX_ON_HAND, Number(d.hand) || 0);
/** What a day uses of a new supply, the same as a tick takes off: the dose for a powder kept in grams, otherwise one. */
const dailyUse = (i: Pick<Item, 'unit' | 'amt'>) => i.unit === 'g' && i.amt != null && i.amt > 0 ? i.amt : 1;

/** The first routine's start, or the time picked, or what the item had. */
const timeOf = (s: RoutinesState, d: Pick<NewItem, 'time' | 'routines'>, was = 9) => d.time ?? rById(s, d.routines[0])?.from ?? was;
/** Finds or makes the type a draft asks for, in `s`. */
function typeFor(s: RoutinesState, d: Pick<NewItem, 'type' | 'newType'>, id: () => string): ItemType {
  const name = cleanTypeName(d.newType ?? '');
  if (!name) return d.type || 'Other';
  const same = typeByName(s, name);
  if (same) return same;
  const type = customTypeId(routineUuid('type', id())) as ItemType & `type_${string}`;
  s.types = [...(s.types ?? []), { id: type, name }];
  return type;
}
/** Drops the types no item has any more, removed items included. */
function dropEmptyTypes(s: RoutinesState) {
  const left = (s.types ?? []).filter(ty => s.items.some(i => i.type === ty.id) || !!s.past?.some(i => i.type === ty.id));
  if (left.length) s.types = left; else delete s.types;
}
/** The last id handed out, so two made in the same millisecond still differ. */
let lastId = { base: '', k: 0 };
/**
 * A new id: the prefix and the time in base 36, as ids have always been, with a base-36 count after it when another id
 * was made in the same millisecond or the plain one is taken.
 */
function freshId(prefix: string, at: Date, taken: (id: string) => boolean) {
  const base = `${prefix}${at.getTime().toString(36)}`;
  let k = lastId.base === base ? lastId.k + 1 : 0;
  while (taken(k ? `${base}${k.toString(36)}` : base)) k++;
  lastId = { base, k };
  return k ? `${base}${k.toString(36)}` : base;
}

/** A store over any get and save pair. Pure enough to test without a database. */
export function createRoutinesStore(io: { get(): unknown; save(s: RoutinesState): void; subscribe?(l: () => void): () => void; seed?(): RoutinesState }): RoutinesStore {
  let cache: RoutinesState | null = null;
  const listeners = new Set<() => void>();
  const read = () => {
    if (!cache) {
      const stored = normalize(io.get());
      cache = stored ?? (io.seed ? io.seed() : emptyState());
      if (!stored && io.seed) io.save(cache);
    }
    return cache;
  };
  /** True while this store saves, so the change it reports back is not read as another writer's. */
  let saving = false;
  const write = (next: RoutinesState) => {
    // Every day's history is kept, however old: nothing is removed unless the person removes it. Only empty days go.
    const keep = <T,>(byDay: Record<string, Record<string, T>>) => Object.fromEntries(Object.entries(byDay).filter(([, m]) => Object.keys(m).length));
    next.log = keep(next.log);
    if (next.used) next.used = keep(next.used);
    // Only a state that saved is shown: if the save throws, the last saved state stays in place.
    saving = true;
    try { io.save(next); } finally { saving = false; }
    cache = next; listeners.forEach(l => l());
  };
  const edit = (fn: (s: RoutinesState) => void) => { const s = structuredCloneState(read()); fn(s); write(s); };
  io.subscribe?.(() => {
    // Nothing read yet: the first read takes what is stored then, the demo's seed included.
    if (saving || cache === null) return;
    // Another writer changed the stored copy: show what it holds now. Nothing stored (a restore that emptied it) reads
    // as an empty state, so an open screen never keeps routines that are gone and writes them back on the next tap.
    const stored = normalize(io.get()) ?? emptyState();
    if (JSON.stringify(stored) !== JSON.stringify(cache)) { cache = stored; listeners.forEach(l => l()); }
  });
  const setMark = (s: RoutinesState, day: string, id: string, m: Mark | null) => {
    const prev = s.log[day]?.[id] ?? null, i = itemById(s, id);
    const used = s.used?.[day]?.[id];
    if (i && day === nowOf().day && i.left != null) {
      const step = onHandStep(i);
      // A tick takes off what is there, never below zero, and notes how much; taking it back puts back just that.
      if (prev === 'd' && m !== 'd') i.left += used ?? step;
      if (prev !== 'd' && m === 'd') {
        const took = Math.max(0, Math.min(step, i.left));
        i.left -= took;
        s.used = { ...(s.used ?? {}), [day]: { ...(s.used?.[day] ?? {}), [id]: took } };
      }
    }
    if (m !== 'd' && used != null && s.used?.[day]) { const dayUsed = { ...s.used[day] }; delete dayUsed[id]; s.used = { ...s.used, [day]: dayUsed }; }
    const dayLog = { ...(s.log[day] ?? {}) };
    if (m) dayLog[id] = m; else delete dayLog[id];
    s.log[day] = dayLog;
  };
  const api: RoutinesStore = {
    read,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    toggleDone(id, day = nowOf().day) { edit(s => setMark(s, day, id, s.log[day]?.[id] === 'd' ? null : 'd')); },
    toggleSkip(id, day = nowOf().day) { edit(s => setMark(s, day, id, s.log[day]?.[id] === 's' ? null : 's')); },
    addItem(d) {
      const now = clock.now(), cur = read();
      const dose = d.kind === 'dose';
      const id = freshId('n', now, x => !!itemById(cur, x) || !!cur.past?.some(i => i.id === x));
      const item: Item = {
        id, name: d.name.trim(), amt: dose ? d.amt : null, unit: dose ? d.unit : '',
        dose: dose ? `${pretty(d.amt)} ${d.unit}` : TICK, type: d.type || 'Other', kind: d.kind,
        routines: [...d.routines], h: timeOf(cur, d), days: null, created: nowOf(now).day, note: d.note,
        ...(d.mixed.trim() && dose ? { mixed: d.mixed.trim() } : {}),
      };
      edit(s => {
        item.type = typeFor(s, d, () => id);
        if (d.hand) { item.left = handOf(d); if (item.type === 'Peptide') item.vial = Math.max(item.left, 1); else item.perDay = dailyUse(item); }
        s.items.push(item);
      });
      return { item, undo: () => edit(s => { s.items = s.items.filter(i => i.id !== item.id); dropEmptyTypes(s); }) };
    },
    updateItem(id, d) {
      edit(s => {
        const i = itemById(s, id);
        if (!i) return;
        const dose = d.kind === 'dose', was = { amt: i.amt, unit: i.unit, type: i.type, kind: i.kind };
        i.h = timeOf(s, d, i.h);
        i.name = d.name.trim() || i.name;
        i.type = typeFor(s, d, () => `${id}:${clock.now().getTime()}`);
        i.kind = d.kind; i.routines = [...d.routines]; i.note = d.note;
        i.amt = dose ? d.amt : null; i.unit = dose ? d.unit : '';
        // A row's own words ("10 min", "1,000 mg") stay unless the amount they stand for changed.
        if (i.kind !== was.kind || i.amt !== was.amt || i.unit !== was.unit) i.dose = dose ? `${pretty(d.amt)} ${d.unit}` : TICK;
        if (d.mixed.trim() && dose) i.mixed = d.mixed.trim(); else delete i.mixed;
        if (!d.hand) { delete i.left; delete i.perDay; delete i.vial; }
        else {
          // The sheet shows a whole number: a count it did not change keeps its fraction.
          if (i.left == null || handOf(d) !== Math.floor(i.left)) i.left = handOf(d);
          if (i.type === 'Peptide') { i.vial = Math.max(i.vial ?? 1, i.left, 1); delete i.perDay; }
          else { delete i.vial; if (i.perDay == null || i.unit !== was.unit || (i.unit === 'g' && i.amt !== was.amt)) i.perDay = dailyUse(i); }
        }
        dropEmptyTypes(s);
      });
    },
    removeItem(id) {
      const cur = read(), at = cur.items.findIndex(i => i.id === id), was = cur.items[at], type = cur.types?.find(ty => ty.id === was?.type);
      if (!was) return () => {};
      edit(s => {
        const [gone] = s.items.splice(at, 1);
        // With nothing logged there is nothing to keep it for.
        if (Object.values(s.log).some(marks => marks[id])) s.past = [...(s.past ?? []), { ...gone, ended: nowOf().day }];
        dropEmptyTypes(s);
      });
      return () => edit(s => {
        if (itemById(s, id)) return;
        s.past = s.past?.filter(i => i.id !== id);
        if (!s.past?.length) delete s.past;
        s.items.splice(Math.min(at, s.items.length), 0, was);
        if (type && !s.types?.some(ty => ty.id === type.id)) s.types = [...(s.types ?? []), type];
      });
    },
    renameType(id, name) {
      const next = cleanTypeName(name), cur = read(), same = typeByName(cur, next);
      if (!next || !cur.types?.some(ty => ty.id === id) || (same && same !== id)) return false;
      edit(s => { s.types = s.types?.map(ty => (ty.id === id ? { ...ty, name: next } : ty)); });
      return true;
    },
    addRoutine(d) {
      const cur = read(), taken = (id: string) => cur.routines.some(x => x.id === id) || cur.hidden.some(x => x.id === id);
      const r: Routine = { id: freshId('r', clock.now(), taken), name: d.name.trim(), from: d.from, to: d.to, color: d.color,
        days: d.days.length ? [...d.days].sort() : [...ALL_DAYS], remind: false, pauses: [] };
      edit(s => {
        s.routines.push(r);
        s.items.forEach(i => {
          if (!d.items.includes(i.id) || i.routines.includes(r.id)) return;
          // An item that was in no routine takes this one's start as its time.
          if (!i.routines.length) i.h = r.from;
          i.routines.push(r.id);
        });
        for (const p of d.picks ?? []) {
          const now = clock.now();
          s.items.push({ id: freshId('n', now, x => !!itemById(s, x) || !!s.past?.some(i => i.id === x)), name: p.name, amt: null, unit: '', dose: TICK, type: p.type, kind: 'check',
            routines: [r.id], h: r.from, days: null, created: nowOf(now).day, note: null });
        }
      });
      return r;
    },
    reorder(ids) {
      edit(s => { const at = (r: Routine) => { const k = ids.indexOf(r.id); return k < 0 ? ids.length : k; }; s.routines.sort((a, b) => at(a) - at(b)); });
    },
    restore(id) {
      let back: HiddenRoutine | null = null;
      edit(s => { const k = s.hidden.findIndex(r => r.id === id); if (k < 0) return; back = s.hidden[k]; s.hidden.splice(k, 1); const { sub: _sub, ...r } = back; void _sub; s.routines.push(r); });
      return () => edit(s => { const r = s.routines.find(x => x.id === id); if (!r || !back) return; s.routines = s.routines.filter(x => x.id !== id); s.hidden.push({ ...r, sub: back.sub }); });
    },
    pause(rid, until, why) {
      const today = nowOf().day;
      edit(s => { const r = rById(s, rid); if (!r) return; r.pauses = r.pauses.filter(p => p.until <= today); r.pauses.push({ from: today, until, why }); });
      return () => api.resume(rid);
    },
    resume(rid) {
      const today = nowOf().day;
      // A pause that has not started counts for nothing; one that ran ends today, so its past days stay paused.
      edit(s => { const r = rById(s, rid); if (!r) return; r.pauses = r.pauses.filter(p => p.from < today || p.until <= today).map(p => (p.until > today ? { ...p, until: today } : p)); });
    },
    setRemind(rid, on) { edit(s => { const r = rById(s, rid); if (r) r.remind = on; }); },
  };
  return api;
}
function structuredCloneState(s: RoutinesState): RoutinesState { return JSON.parse(JSON.stringify(s)) as RoutinesState; }

/** The store for one account, kept in the phone's daily_* tables (data/sqlite-store.ts). A document an earlier build
 * left under ROUTINES_KEY is taken into the tables once. The demo account starts with the sample routines. */
export function createLocalRoutinesStore(repo: Repository): RoutinesStore {
  // The shared store below follows one account: it is dropped on sign-out and whenever the account changes.
  dropWhenOwnerChanges(ROUTINES_KEY, () => setActiveRoutinesStore(null));
  return guardRoutinesStore(createRoutinesStore(routineTablesIo(repo, {
    legacyKey: ROUTINES_KEY,
    seed: repo.owner === 'demo' ? () => demoState() : undefined,
  })));
}

/** This account's routines as they are now, read without opening a store and without writing anything. */
export const readStoredRoutines = (repo: Repository): RoutinesState | null => peekRoutinesState(repo, ROUTINES_KEY);

/* ---------- the store the tab, tiles and screens share ---------- */

let current: { repo: Repository; store: RoutinesStore } | null = null;
const shareListeners = new Set<() => void>();
/** The store for this repository, made once per account. */
export function routinesStoreFor(repo: Repository): RoutinesStore {
  if (current?.repo !== repo) { current = { repo, store: createLocalRoutinesStore(repo) }; shareListeners.forEach(l => l()); }
  return current.store;
}
/** The store last opened, for code outside React (tile header text, quick actions). */
export const activeRoutinesStore = () => current?.store ?? null;
/** Replace the shared store (tests, or the real data layer). */
export function setActiveRoutinesStore(store: RoutinesStore | null, repo: Repository | null = null) {
  current = store ? { repo: repo ?? ({} as Repository), store } : null; shareListeners.forEach(l => l());
}

const noop = () => () => {};
/* One clock for every reader: it moves once a minute (checked every 20 seconds). */
let nowSnap = nowOf();
const nowListeners = new Set<() => void>();
let ticker: ReturnType<typeof setInterval> | null = null;
function subscribeNow(l: () => void) {
  nowListeners.add(l);
  if (!ticker) ticker = setInterval(() => {
    const next = nowOf();
    if (next.day !== nowSnap.day || Math.floor(next.h * 60) !== Math.floor(nowSnap.h * 60)) { nowSnap = next; nowListeners.forEach(x => x()); }
  }, 20000);
  return () => { nowListeners.delete(l); if (!nowListeners.size && ticker) { clearInterval(ticker); ticker = null; } };
}
/** Reads the clock again now (tests, or after the app comes back). */
export function refreshNow() { nowSnap = nowOf(); nowListeners.forEach(x => x()); }
export const useNow = () => useAwayStore(subscribeNow, () => nowSnap, () => nowSnap);

/** The state, redrawn on every change and once a minute so "now" moves. */
export function useRoutines(store: RoutinesStore | null): { s: RoutinesState; n: Now } {
  const sub = useCallback((l: () => void) => (store ? store.subscribe(l) : noop()), [store]);
  const s = useAwayStore(sub, () => store?.read() ?? EMPTY, () => store?.read() ?? EMPTY);
  return { s, n: useNow() };
}
const EMPTY = emptyState();
/** The shared store, following whichever account the tab last opened. */
export function useActiveRoutinesStore() {
  return useSyncExternalStore(l => { shareListeners.add(l); return () => { shareListeners.delete(l); }; }, activeRoutinesStore, activeRoutinesStore);
}
