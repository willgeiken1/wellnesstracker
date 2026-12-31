/* Routines kept in the phone's daily_* tables, behind the store the screens use.

   The screens and tiles read one RoutinesState (model.ts) and change it only through RoutinesStore (store.ts). This
   file is the storage under that store: it reads the rows into a state, and saves a changed state back as the rows
   that differ, in one transaction. Nothing here leaves the phone: the tables are not in the sync list while routine
   sync is off, no daily_* row is queued for upload, and this file imports no network, analytics or crash-report code.

   How the state maps to rows:
   - a routine, shown or hidden, is a daily_blocks row; its pauses are daily_pauses rows;
   - an item is a daily_items row; what the person typed as its amount and unit is a daily_compounds row;
   - an item in a routine is a daily_placements row, item_rank keeping which routine leads;
   - a check-off is a daily_logs row, one per item and day. Taking a check-off away keeps the row, marked undone,
     so it can be put back. A check-off is never removed for its age: old history stays. A done
     check-off also keeps in on_hand_used what it took off the item's on-hand count (the state's `used`), so taking
     the tick back puts back exactly that.
   The screens' own ids (like "morning" or "n1abc") are kept in app_id; row ids are UUIDs made from them.

   The app never works out an amount: an item's amount is only what the person typed, stored as typed. */

import type { Repository } from '@/data/repository';
import type { Row, Scalar, Table } from '@/data/rows';
import {
  ALL_DAYS, dayKey, normalize, nowOf, pretty, ROUTINE_COLORS,
  type BuiltInType, type HiddenRoutine, type Item, type ItemKind, type ItemType, type Mark, type OwnType, type Pause, type Routine, type RoutineColor, type RoutinesState,
} from '../model';
import { customTypeId, customTypeRowId, isRoutineRowId, routineLogId, routinePlacementId, routineUuid } from '../model/ids';
import type { NewItem, NewRoutine, RoutinesStore } from '../store';

type Data = Row['data'];

/* ---------- ids ---------- */

/** The row id for a screen id. A screen id that is already a row id (a routine made before app_id) is kept. */
export const blockRowId = (id: string) => (isRoutineRowId(id) ? id : routineUuid('block', id));
export const itemRowId = (id: string) => (isRoutineRowId(id) ? id : routineUuid('item', id));
const compoundRowId = (itemRow: string) => routineUuid('compound', itemRow);
const pauseRowId = (blockRow: string, k: number) => routineUuid('pause', blockRow, String(k));

/* ---------- values ---------- */

const text = (v: Scalar | undefined): string | undefined => (typeof v === 'string' && v ? v : undefined);
const num = (v: Scalar | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const orNull = <T>(v: T | undefined | null): T | null => (v === undefined || v === null ? null : v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* What a row is given. The phone's row check (src/data/rows.ts validateRow) refuses a whole save over one value out
   of range, and the store keeps the state it tried to save, so every later save would be refused too. So each value
   is made to fit its column here, on the way in: a number is kept inside the range its column takes, a number that is
   not finite is no number, a text column gets text or nothing, and a day column gets a day or nothing. The same goes
   for a document an earlier build left, which may hold anything. */
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** The most an on-hand count may be (the row check's range for on_hand); per day and vial keep to it too. */
/** The largest count the on_hand column takes (the screens cap entry lower, at the model's MAX_ON_HAND). */
const COLUMN_MAX = 999999;
const countOf = (v: unknown) => (finite(v) ? clamp(v, 0, COLUMN_MAX) : null);
const realOf = (v: unknown) => (finite(v) ? v : null);
const minutesOf = (h: unknown, lo: number, hi: number) => (finite(h) ? clamp(Math.round(h * 60), lo, hi) : null);
const wordsOf = (v: unknown) => (typeof v === 'string' ? v : null);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v);
const dayOf = (v: unknown) => (isDay(v) ? v : null);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idOf = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
/** A check-off as the store keeps it: done or skipped. */
const markOf = (v: unknown): Mark | null => (v === 'd' || v === 's' ? v : null);
/** When a check-off counts as made: now for today, and noon of the day for any other day, so the moment falls on the
 *  day it is for (deleting a day's history goes by both). */
function markedAt(day: string, now: number): number {
  if (day === nowOf().day) return now;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

/* Weekdays as a mask, Monday bit 0 to Sunday bit 6, the order the web app's rows use. The screens count 0 as Sunday. */
const bit = (wd: number) => 1 << ((wd + 6) % 7);
function maskOf(days: readonly unknown[]): number {
  return [...new Set(days)].filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6).reduce((m, d) => m | bit(d), 0);
}
function daysOf(mask: number): number[] { return ALL_DAYS.filter(d => (mask & bit(d)) !== 0); }
/** A routine's days: every day is stored as no mask. */
const blockMask = (days: unknown) => { const m = maskOf(listOf(days)); return m === 0 || m === 127 ? null : m; };
/** An item's days: null is every day; a list keeps its exact days, all seven (127) and none (0) included. */
const itemMask = (days: unknown) => (Array.isArray(days) ? maskOf(days) : null);

const TYPE_ROW: Record<BuiltInType, string> = { Supplement: 'supplement', Peptide: 'peptide', Medication: 'medication', Enhancer: 'enhancer', Other: 'other' };
const TYPE_OF: Record<string, BuiltInType> = Object.fromEntries(Object.entries(TYPE_ROW).map(([k, v]) => [v, k as BuiltInType]));
/** An item's type as its row keeps it: a word for the app's own types, or the id of the person's type (ids.ts). */
const typeRow = (type: ItemType) => (Object.hasOwn(TYPE_ROW, type) ? TYPE_ROW[type as BuiltInType] : customTypeRowId(type) ? type : 'other');
const isColor = (v: unknown): v is RoutineColor => typeof v === 'string' && (ROUTINE_COLORS as readonly string[]).includes(v);

/* ---------- reading ---------- */

const byPosition = (a: Row, b: Row) => (num(a.data.position) ?? 0) - (num(b.data.position) ?? 0) || (a.id < b.id ? -1 : 1);
const dayOfStamp = (ms: number) => dayKey(new Date(ms));

/** The state the rows hold, or null when this account has no routine rows yet. */
export function readRoutinesState(repo: Repository): RoutinesState | null {
  const blocks = repo.list('daily_blocks'), items = repo.list('daily_items');
  if (!blocks.length && !items.length) return null;
  const types = repo.list('daily_types').sort(byPosition).flatMap((r): OwnType[] => { const name = text(r.data.name); return name ? [{ id: customTypeId(r.id) as OwnType['id'], name }] : []; });
  const pauses = repo.list('daily_pauses'), placements = repo.list('daily_placements'), compounds = repo.list('daily_compounds'), logs = repo.list('daily_logs');

  const appId = new Map<string, string>();
  for (const row of blocks) appId.set(row.id, text(row.data.app_id) ?? row.id);
  const pausesOf = new Map<string, Row[]>();
  for (const row of pauses) { const b = text(row.data.block_id); if (b) pausesOf.set(b, [...(pausesOf.get(b) ?? []), row]); }
  const toRoutine = (row: Row): Routine => {
    const from = num(row.data.start_min) !== undefined ? num(row.data.start_min)! / 60 : 8;
    const to = num(row.data.end_min) !== undefined ? num(row.data.end_min)! / 60 : Math.min(24, from + 1);
    const mask = num(row.data.days_mask);
    return {
      id: appId.get(row.id)!, name: text(row.data.name) ?? '', from, to, color: isColor(row.data.color) ? row.data.color : 'sleep',
      days: mask === undefined ? [...ALL_DAYS] : daysOf(mask), remind: row.data.remind !== 0,
      pauses: (pausesOf.get(row.id) ?? []).sort(byPosition).flatMap((p): Pause[] => {
        const from = text(p.data.from_day), until = text(p.data.until_day);
        return from && until ? [{ from, until, why: text(p.data.why) ?? null }] : [];
      }),
    };
  };
  const shown = blocks.filter(r => r.data.hidden !== 1).sort(byPosition), hiddenRows = blocks.filter(r => r.data.hidden === 1).sort(byPosition);
  const routines = shown.map(toRoutine);
  const hidden: HiddenRoutine[] = hiddenRows.map(r => ({ ...toRoutine(r), sub: text(r.data.hidden_sub) ?? '' }));

  const compoundById = new Map(compounds.map(r => [r.id, r]));
  const placed = new Map<string, Row[]>();
  for (const row of placements) { const i = text(row.data.item_id); if (i && text(row.data.block_id)) placed.set(i, [...(placed.get(i) ?? []), row]); }
  const rank = (r: Row) => num(r.data.item_rank) ?? num(r.data.position) ?? 0;
  const firstFrom = (rids: string[]) => routines.find(r => r.id === rids[0])?.from ?? hidden.find(r => r.id === rids[0])?.from;
  const itemId = new Map<string, string>();
  const outItems: Item[] = items.sort(byPosition).map(row => {
    const id = text(row.data.app_id) ?? row.id;
    itemId.set(row.id, id);
    const c = compoundById.get(text(row.data.compound_id) ?? '');
    const amt = c ? orNull(num(c.data.amount)) : null, unit = c ? text(c.data.unit) ?? '' : '';
    const kind: ItemKind = row.data.kind === 'dose' ? 'dose' : 'check';
    const rids = (placed.get(row.id) ?? []).sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1)).map(p => appId.get(String(p.data.block_id)) ?? String(p.data.block_id));
    const mask = num(row.data.days_mask);
    const time = num(row.data.time_min);
    const item: Item = {
      id, name: text(row.data.name) ?? '', amt, unit,
      dose: text(row.data.dose) ?? (kind === 'dose' && amt !== null ? `${pretty(amt)} ${unit}`.trim() : 'Tick when done'),
      // A type whose row is gone reads as Other.
      type: TYPE_OF[String(row.data.type)] ?? types.find(ty => ty.id === row.data.type)?.id ?? 'Other', kind, routines: rids,
      h: time !== undefined ? time / 60 : firstFrom(rids) ?? 9,
      days: mask === undefined ? null : daysOf(mask),
      created: text(row.data.start_day) ?? dayOfStamp(row.updated_at),
    };
    const left = num(row.data.on_hand), perDay = num(row.data.per_day), vial = num(row.data.vial);
    if (left !== undefined) item.left = left;
    if (perDay !== undefined) item.perDay = perDay;
    if (vial !== undefined) item.vial = vial;
    const sup = text(row.data.supply_word), site = text(row.data.site), note = text(row.data.note), mixed = text(row.data.mixed);
    if (sup) item.sup = sup;
    if (site) item.site = site;
    if (note) item.note = note;
    if (mixed) item.mixed = mixed;
    const ended = text(row.data.end_day);
    if (ended) item.ended = ended;
    return item;
  });

  const log: RoutinesState['log'] = {}, used: NonNullable<RoutinesState['used']> = {};
  for (const row of logs) {
    const mark = markOfRow(row), day = text(row.data.day), item = text(row.data.item_id);
    if (!mark || !day || !item) continue;
    const id = itemId.get(item) ?? item;
    (log[day] ??= {})[id] = mark;
    const took = mark === 'd' ? countOf(row.data.on_hand_used) : null;
    if (took !== null) (used[day] ??= {})[id] = took;
  }
  const past = outItems.filter(i => i.ended);
  return normalize({ v: 1, routines, hidden, items: outItems.filter(i => !i.ended), log, ...(past.length ? { past } : {}), ...(types.length ? { types } : {}), ...(Object.keys(used).length ? { used } : {}) });
}
/** A live check-off: done or skipped, not undone, on an item (a rest day is not a check-off). */
function markOfRow(row: Row): Mark | null {
  if (row.deleted_at !== null || row.data.undone === 1 || !text(row.data.item_id)) return null;
  return row.data.status === 'done' ? 'd' : row.data.status === 'skipped' ? 's' : null;
}

/* ---------- writing ---------- */

function encodeBlock(r: Routine, id: string, position: number, hiddenSub: string | null): Data {
  // No start reads back as the default window, so an end without its start is not kept either.
  const start = minutesOf(r.from, 0, 1439), end = minutesOf(r.to, 1, 2879);
  return {
    app_id: id, name: wordsOf(r.name) ?? '', color: isColor(r.color) ? r.color : 'sleep', position,
    start_min: start, end_min: start === null ? null : Math.max(start + 1, end ?? start + 60),
    days_mask: blockMask(r.days), hidden: hiddenSub === null ? 0 : 1, hidden_sub: hiddenSub, remind: r.remind ? 1 : 0,
  };
}
function encodeItem(i: Item, id: string, position: number, compoundId: string | null): Data {
  return {
    app_id: id, name: wordsOf(i.name) ?? '', kind: i.kind === 'dose' ? 'dose' : 'check', type: typeRow(i.type),
    compound_id: compoundId, note: wordsOf(i.note), dose: wordsOf(i.dose),
    time_min: minutesOf(i.h, 0, 1439), start_day: dayOf(i.created), end_day: dayOf(i.ended), days_mask: itemMask(i.days), position,
    on_hand: countOf(i.left), per_day: countOf(i.perDay), vial: countOf(i.vial), supply_word: wordsOf(i.sup), site: wordsOf(i.site), mixed: wordsOf(i.mixed),
  };
}
const hasAmount = (i: Item) => realOf(i.amt) !== null || !!wordsOf(i.unit);

/** Rows by table and id, as the state wants them. Logs are handled on their own. */
function desiredRows(s: RoutinesState, itemRows: Map<string, Row>): Map<Table, Map<string, Data>> {
  const out = new Map<Table, Map<string, Data>>((['daily_blocks', 'daily_pauses', 'daily_items', 'daily_compounds', 'daily_placements', 'daily_types'] as Table[]).map(t => [t, new Map()]));
  const put = (t: Table, id: string, d: Data) => out.get(t)!.set(id, d);
  const block = (r: Routine, k: number, sub: string | null) => {
    const appId = idOf(r.id), id = blockRowId(appId);
    put('daily_blocks', id, encodeBlock(r, appId, k, sub));
    const pauses = listOf(r.pauses).filter((p): p is Pause => !!p && isDay((p as Pause).from) && isDay((p as Pause).until));
    pauses.forEach((p, n) => put('daily_pauses', pauseRowId(id, n), { block_id: id, from_day: p.from, until_day: p.until, why: wordsOf(p.why), position: n }));
  };
  s.routines.forEach((r, k) => block(r, k, null));
  s.hidden.forEach((r, k) => block(r, k, wordsOf(r.sub) ?? ''));
  const inBlock = new Map<string, number>();
  // A place in a routine the state does not have would read back as a routine named by its row id: it is not kept.
  const known = new Set([...s.routines, ...s.hidden].map(r => idOf(r.id)));
  (s.types ?? []).forEach((ty, k) => { const id = customTypeRowId(ty.id); if (id) put('daily_types', id, { name: wordsOf(ty.name) ?? '', position: k }); });
  // Removed items keep their row, marked with the day they were removed, so what was logged for them keeps its name.
  [...s.items, ...(s.past ?? [])].forEach((i, k) => {
    const appId = idOf(i.id), id = itemRowId(appId), current = itemRows.get(id);
    const compound = hasAmount(i) ? text(current?.data.compound_id) ?? compoundRowId(id) : null;
    put('daily_items', id, encodeItem(i, appId, k, compound));
    if (compound) put('daily_compounds', compound, { name: wordsOf(i.name) ?? '', amount: realOf(i.amt), unit: wordsOf(i.unit) || null, start_day: dayOf(i.created) });
    [...new Set(listOf(i.routines).map(idOf).filter(rid => known.has(rid)))].forEach((rid, rankAt) => {
      const b = blockRowId(rid), at = inBlock.get(b) ?? 0;
      inBlock.set(b, at + 1);
      put('daily_placements', routinePlacementId(b, id), { block_id: b, item_id: id, position: at, item_rank: rankAt });
    });
  });
  return out;
}

/* An on/off column reads the same empty as off; any other empty is null. */
const FLAGS = new Set(['hidden', 'chart_line', 'rest', 'undone']);
function sameValues(want: Data, have: Data): boolean {
  return Object.keys(want).every(k => (want[k] ?? (FLAGS.has(k) ? 0 : null)) === (have[k] ?? (FLAGS.has(k) ? 0 : null)));
}


/** Makes the rows match the state, writing only what differs, in one transaction. `prev` is the state the rows held
 *  before, when known: then only the check-offs that changed are looked at. Returns how many rows were written. */
export function commitRoutinesState(repo: Repository, next: RoutinesState, prev: RoutinesState | null, now = Date.now()): number {
  return repo.atomic(() => {
    let written = 0;
    const save = (t: Table, id: string, want: Data, have: Row | undefined) => {
      if (have && have.deleted_at === null && sameValues(want, have.data)) return;
      // Columns this state does not speak for (from rows made before this store) are kept as they are.
      repo.save(t, { ...(have && have.deleted_at === null ? have.data : {}), ...want }, id, now); written++;
    };
    const itemRows = new Map(repo.list('daily_items').map(r => [r.id, r]));
    const want = desiredRows(next, itemRows);
    // A compound this store made, or one an item pointed at, goes when no item points at it any more.
    const ownCompounds = new Set<string>([...itemRows.values()].flatMap(r => [compoundRowId(r.id), text(r.data.compound_id) ?? '']).filter(Boolean));
    for (const [table, rows] of want) {
      const have = new Map(repo.list(table).map(r => [r.id, r]));
      for (const [id, data] of rows) save(table, id, data, have.get(id) ?? repo.get(table, id));
      for (const row of have.values()) {
        if (rows.has(row.id) || (table === 'daily_compounds' && !ownCompounds.has(row.id))) continue;
        repo.remove(table, row.id, now); written++;
      }
    }

    // Check-offs: one row per item and day.
    const touch = new Map<string, [string, string]>();
    const add = (day: string, id: string) => touch.set(`${day}\u0000${id}`, [day, id]);
    // A day's marks are read with care: a document an earlier build left may hold anything there.
    const daysOf = (log: unknown) => Object.entries(log && typeof log === 'object' ? log : {}).filter(([, m]) => !!m && typeof m === 'object') as [string, Record<string, unknown>][];
    const markIn = (log: RoutinesState['log'], day: string, id: string) => markOf((log as Record<string, Record<string, unknown> | undefined>)[day]?.[id]);
    // What a done check-off took off on hand. Kept only with a done mark, and made to fit its column like the rest.
    const usedIn = (s: RoutinesState, day: string, id: string) => {
      const byDay = s.used && typeof s.used === 'object' ? (s.used as Record<string, unknown>)[day] : undefined;
      return markIn(s.log, day, id) === 'd' && byDay && typeof byDay === 'object' ? countOf((byDay as Record<string, unknown>)[id]) : null;
    };
    if (prev) {
      // Only what changed since the state the rows held.
      for (const log of [prev.log, next.log, prev.used, next.used]) for (const [day, marks] of daysOf(log)) for (const id of Object.keys(marks)) {
        if (markIn(prev.log, day, id) !== markIn(next.log, day, id) || usedIn(prev, day, id) !== usedIn(next, day, id)) add(day, id);
      }
    } else {
      // Nothing known about the rows: every check-off in the state, and every live check-off row.
      for (const [day, marks] of daysOf(next.log)) for (const id of Object.keys(marks)) add(day, id);
      const appOf = new Map([...itemRows.values()].map(r => [r.id, text(r.data.app_id) ?? r.id]));
      for (const row of repo.list('daily_logs')) {
        const item = text(row.data.item_id), day = text(row.data.day);
        if (markOfRow(row) && item && day) add(day, appOf.get(item) ?? item);
      }
    }
    for (const [day, id] of touch.values()) {
      if (!isDay(day)) continue;
      const item = itemRowId(id), rowId = routineLogId(item, day);
      const mark = markIn(next.log, day, id), used = usedIn(next, day, id), have = repo.get('daily_logs', rowId);
      if (mark) {
        const status = mark === 'd' ? 'done' : 'skipped';
        const same = !!have && have.deleted_at === null && have.data.status === status && have.data.undone !== 1;
        if (same && (have.data.on_hand_used ?? null) === used) continue;
        // A check-off that only gains or loses what it took off keeps the moment it was made.
        const at = same && typeof have.data.at === 'number' ? have.data.at : markedAt(day, now);
        repo.save('daily_logs', { item_id: item, compound_id: null, day, status, amount: null, unit: null, note: null, at, site: null, rest: 0, undone: 0, on_hand_used: used }, rowId, now); written++;
      } else if (have && have.deleted_at === null) {
        if (have.data.undone !== 1 || have.data.on_hand_used != null) { repo.save('daily_logs', { ...have.data, undone: 1, on_hand_used: null }, rowId, now); written++; }
      }
    }
    return written;
  });
}

/** The routines this account holds now, for code that only reads them (reminders, the export, the demo hand-over).
 *  A document still under the old key counts first, as the store takes it into the tables on its next read. Writes nothing. */
export function peekRoutinesState(repo: Repository, legacyKey: string): RoutinesState | null {
  const raw = repo.localGet<unknown>(legacyKey);
  return (raw === undefined || raw === null ? null : normalize(raw)) ?? readRoutinesState(repo);
}

/* ---------- Delete a date range ---------- */

/** A document an earlier build left under the old key, taken into the tables first (as the store's next read would),
 *  so a range delete reaches its check-offs too and they never come back from it. */
function takeLegacyDoc(repo: Repository, legacyKey: string) {
  const raw = repo.localGet<unknown>(legacyKey);
  if (raw === undefined || raw === null) return;
  const doc = normalize(raw);
  if (doc) commitRoutinesState(repo, doc, null);
  repo.localSave(legacyKey, null);
}
/** Deletes the routine check-ins (done or skipped) on the days from `from` to `to` (YYYY-MM-DD, both included), for
 *  Settings › Delete a date range. Routines, items and on-hand counts stay. Returns how many check-ins went. */
export function deleteRoutineCheckIns(repo: Repository, legacyKey: string, from: string, to: string): number {
  return repo.atomic(() => {
    takeLegacyDoc(repo, legacyKey);
    let n = 0;
    for (const row of repo.list('daily_logs')) {
      const day = text(row.data.day);
      if (row.deleted_at !== null || !isDay(day) || day < from || day > to) continue;
      if (markOfRow(row)) n++;
      repo.remove('daily_logs', row.id);
    }
    return n;
  });
}
/** The first day with a routine check-in, so Since you joined starts early enough to cover it. Writes nothing. */
export function firstRoutineCheckIn(repo: Repository, legacyKey: string): string | null {
  const days = Object.entries(peekRoutinesState(repo, legacyKey)?.log ?? {}).filter(([day, marks]) => isDay(day) && Object.keys(marks).length).map(([day]) => day);
  return days.length ? days.sort()[0] : null;
}

/* ---------- the store over the tables ---------- */

export interface TablesIoOptions {
  /** Where an earlier build kept the whole state as one JSON document. A document found there is taken into the
   *  tables once and the key is cleared, so it is never read again. */
  legacyKey: string;
  /** The demo's sample state, written the first time the demo opens. */
  seed?: () => RoutinesState;
}

/** The get, save and subscribe that createRoutinesStore runs on, kept in the daily_* tables. */
export function routineTablesIo(repo: Repository, options: TablesIoOptions) {
  let prev: RoutinesState | null = null;
  let writing = false;
  const stampOf = () => (typeof repo.routineTablesStamp === 'function' ? repo.routineTablesStamp() : null);
  let seen: string | null = null;
  const write = (fn: () => void) => {
    writing = true;
    try { fn(); } finally { writing = false; seen = stampOf(); }
  };
  const takeLegacy = () => {
    const raw = repo.localGet<unknown>(options.legacyKey);
    if (raw === undefined || raw === null) return;
    const doc = normalize(raw);
    write(() => repo.atomic(() => {
      if (doc) commitRoutinesState(repo, doc, null);
      repo.localSave(options.legacyKey, null);
    }));
    prev = null;
  };
  return {
    get(): RoutinesState | null {
      takeLegacy();
      prev = readRoutinesState(repo);
      return prev;
    },
    save(s: RoutinesState) {
      const before = prev;
      write(() => { commitRoutinesState(repo, s, before); });
      prev = s;
    },
    subscribe(listener: () => void) {
      seen = stampOf();
      return repo.subscribe(() => {
        if (writing) return;
        const legacy = repo.localGet<unknown>(options.legacyKey);
        const stamp = stampOf();
        // Another writer: a new document under the old key (setup writes one), or rows changed outside this store.
        if ((legacy !== undefined && legacy !== null) || stamp === null || stamp !== seen) { seen = stamp; listener(); }
      });
    },
    seed: options.seed,
  };
}

/* ---------- guards the screens lean on ---------- */

/** How long a second identical Save counts as the same press. */
const DOUBLE_TAP_MS = 1500;

/** Wraps a store so that Save pressed twice adds one item or routine, not two. An add that was undone can be made again. */
export function guardRoutinesStore(store: RoutinesStore, now: () => number = () => Date.now()): RoutinesStore {
  let item: { key: string; at: number; result: ReturnType<RoutinesStore['addItem']> } | null = null;
  let routine: { key: string; at: number; result: Routine } | null = null;
  const fresh = (last: { key: string; at: number } | null, key: string) => !!last && last.key === key && now() - last.at < DOUBLE_TAP_MS;
  return {
    ...store,
    addItem(draft: NewItem) {
      const key = JSON.stringify(draft);
      if (item && fresh(item, key) && store.read().items.some(i => i.id === item!.result.item.id)) return item.result;
      const result = store.addItem(draft);
      item = { key, at: now(), result };
      return result;
    },
    addRoutine(draft: NewRoutine) {
      const key = JSON.stringify(draft);
      if (routine && fresh(routine, key) && store.read().routines.some(r => r.id === routine!.result.id)) return routine.result;
      const result = store.addRoutine(draft);
      routine = { key, at: now(), result };
      return result;
    },
  };
}
