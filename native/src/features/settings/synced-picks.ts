/* The Live Activity look picks and the Home map choices follow the account, like the theme and palette: they ride in the
 * settings row's `accent` line as `;la=` and `;map=` pairs (see design/looks), so they sync with no new column. This phone
 * keeps its own copy too, which is what a guest, example data, a phone that has not synced yet and an older save read.
 * Known limits, as for the theme: the settings row is one row, so two devices changing different choices before either
 * syncs keep the later device's whole line; and an app from before these synced drops the pairs when it changes the
 * theme, after which each phone shows its own copy again until the next pick or map change. */
import { accentPair, withAccentPair } from '@/design/looks';
import { compareRows, type Row } from '@/data/rows';

type LaPicks = { ridge: number; aurora: number; basic: number };
const LA_KEYS = ['ridge', 'aurora', 'basic'] as const;
// The order the Home map choices are written in. A choice added later goes at the end, so older lines still read.
const MAP_KEYS = ['hero', 'map', 'style', 'detail', 'labels', 'glow', 'motion', 'lines', 'week'] as const;

/** What these choices need from the phone's store: whose it is, the settings rows, a way to save one, and the phone's own
 * small store for the note of choices still waiting to go to the account. */
interface RowStore {
  list(table: 'settings'): Row[];
  save(table: 'settings', data: Row['data'], id?: string): unknown;
  owner?: string;
  localGet?<T>(key: string): T | undefined;
  localSave?(key: string, value: unknown): void;
}
/** Choices made on this phone that could not go to the account yet (made before its settings came down). */
export const PICKS_WAITING_KEY = 'syncedPicksWaiting';
type Waiting = { la?: boolean; map?: boolean };
/* The accounts whose settings have come down since the app opened (the sync engine's first pull, passed in by
 * SyncedPicksSeed). Kept for the app's life only: each launch waits for its own first pull again. */
const pulled = new Set<string>();
/** Notes that this account's first pull since launch has finished, so its settings row on the phone is the account's. */
export function noteSettingsPulled(owner: string | undefined) { if (owner) pulled.add(owner); }
/** Test hook: forget which accounts have pulled. */
export function resetSettingsPulled() { pulled.clear(); }
export const isRowStore = (store: unknown): store is RowStore =>
  !!store && typeof (store as RowStore).list === 'function' && typeof (store as RowStore).save === 'function';

function latest(store: RowStore): Row | undefined {
  try { return store.list('settings').sort(compareRows).at(-1); } catch { return undefined; }
}
/** One pair of the account's accent line, or undefined when the account has none yet (or the store is not a repository). */
export function syncedPair(store: unknown, key: 'la' | 'map'): string | undefined {
  return isRowStore(store) ? accentPair(latest(store)?.data.accent, key) : undefined;
}
/** Whether a choice made now may go to the account: only a signed-in account (a guest's and example data's choices stay
 * on the phone, and example data's rows must never carry a settings row into the account it moves to), and only once a
 * pull has brought the account's settings down, so a new row never stands in for the account's real one. */
const isAccount = (store: unknown): store is RowStore =>
  isRowStore(store) && !!store.owner && store.owner !== 'guest' && store.owner !== 'demo';
export function mayGoToAccount(store: unknown): store is RowStore {
  // A settings row already on the phone came from a pull or was saved here, so changing it never makes a new row.
  return isAccount(store) && (pulled.has(store.owner!) || latest(store) !== undefined);
}
function waiting(store: RowStore): Waiting {
  try { const w = store.localGet?.<Waiting>(PICKS_WAITING_KEY); return w && typeof w === 'object' ? w : {}; } catch { return {}; }
}
function setWaiting(store: RowStore, key: 'la' | 'map', on: boolean) {
  const w = waiting(store);
  if (!!w[key] === on) return;
  try { store.localSave?.(PICKS_WAITING_KEY, { ...w, [key]: on }); } catch { /* the choice is still on the phone */ }
}
/** Whether a choice made on this phone is still waiting to go to the account. */
export const isWaiting = (store: unknown, key: 'la' | 'map') => isRowStore(store) && waiting(store)[key] === true;
/** Saves one pair to the account's settings row, keeping every other setting and pair as it is. Before the account may
 * take it (see mayGoToAccount) it stays on the phone, marked as waiting, and the seed sends it after the first pull. */
export function saveSyncedPair(store: unknown, key: 'la' | 'map', value: string) {
  if (!isAccount(store)) return;
  if (!mayGoToAccount(store)) { setWaiting(store, key, true); return; }
  setWaiting(store, key, false);
  const row = latest(store);
  if (accentPair(row?.data.accent, key) === value) return;
  store.save('settings', { ...row?.data, accent: withAccentPair(row?.data.accent, key, value) }, row?.id);
}

export const formatLa = (la: LaPicks) => LA_KEYS.map(k => la[k]).join(',');
/** The account's look picks over this phone's: each pick that reads as one of five wins, anything else keeps the phone's. */
export function readLa(saved: string | undefined, phone: LaPicks): LaPicks {
  const parts = saved?.split(',') ?? [];
  const out = { ...phone };
  LA_KEYS.forEach((k, i) => {
    const n = Number(parts[i]);
    if (parts[i] !== undefined && parts[i] !== '' && Number.isInteger(n) && n >= 0 && n <= 4) out[k] = n;
  });
  return out;
}

/** The Home map line. `kept` is the account's line now: any field after the ones this app knows (written by a newer
 * app) is carried over, so this app never drops a choice it cannot show. */
export function formatMap(m: Record<(typeof MAP_KEYS)[number], unknown>, kept?: string): string {
  const later = kept?.split(',').slice(MAP_KEYS.length) ?? [];
  return [...MAP_KEYS.map(k => typeof m[k] === 'boolean' ? (m[k] ? '1' : '0') : String(m[k])), ...later].join(',');
}
/** The account's Home map line as a plain object for readMapPrefs, which keeps the phone's value for anything unreadable. */
export function readMap(saved: string | undefined): Record<string, unknown> | undefined {
  if (!saved) return undefined;
  const parts = saved.split(','), out: Record<string, unknown> = {};
  MAP_KEYS.forEach((k, i) => {
    const v = parts[i];
    if (v === undefined || v === '') return;
    if (k === 'style' || k === 'motion') out[k] = v;
    else if (k === 'detail' || k === 'glow') { const n = Number(v); if (Number.isFinite(n)) out[k] = n; }
    else if (v === '1' || v === '0') out[k] = v === '1';
  });
  return out;
}

/** After the first pull, this phone's choices go to the account: one made while waiting for that pull always (it is the
 * newest choice), and one made before these synced only if the account has none yet; otherwise this phone takes the
 * account's. The caller passes real choices only, never values that merely equal the defaults, except a waiting one,
 * so a phone that never chose cannot stand in for one that did. Nothing is cleared. */
export function seedSyncedPicks(store: unknown, phone: { la?: LaPicks; map?: Record<(typeof MAP_KEYS)[number], unknown> }) {
  if (!mayGoToAccount(store)) return;
  if (phone.la && (isWaiting(store, 'la') || syncedPair(store, 'la') === undefined)) saveSyncedPair(store, 'la', formatLa(phone.la));
  if (phone.map && (isWaiting(store, 'map') || syncedPair(store, 'map') === undefined)) saveSyncedPair(store, 'map', formatMap(phone.map, syncedPair(store, 'map')));
}
