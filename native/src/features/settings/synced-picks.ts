/* The Live Activity look picks and the Home map choices follow the account, like the theme and palette: they ride in the
 * settings row's `accent` line as `;la=` and `;map=` pairs (see design/looks), so they sync with no new column. This phone
 * keeps its own copy too, which is what a guest, a phone that has not synced yet and an older save read. */
import { accentPair, withAccentPair } from '@/design/looks';
import { compareRows, type Row } from '@/data/rows';

type LaPicks = { ridge: number; aurora: number; basic: number };
const LA_KEYS = ['ridge', 'aurora', 'basic'] as const;
// The order the Home map choices are written in. A choice added later goes at the end, so older lines still read.
const MAP_KEYS = ['hero', 'map', 'style', 'detail', 'labels', 'glow', 'motion', 'lines', 'week'] as const;

/** What these choices need from the phone's store: the settings rows, a way to save one, and whether a pull has come
 * down far enough that a choice saved on this phone may go to the account (the repository's own gate). */
interface RowStore {
  list(table: 'settings'): Row[];
  save(table: 'settings', data: Row['data'], id?: string): unknown;
  canPromotePreferences?(table: 'settings'): boolean;
}
export const isRowStore = (store: unknown): store is RowStore =>
  !!store && typeof (store as RowStore).list === 'function' && typeof (store as RowStore).save === 'function';

function latest(store: RowStore): Row | undefined {
  try { return store.list('settings').sort(compareRows).at(-1); } catch { return undefined; }
}
/** One pair of the account's accent line, or undefined when the account has none yet (or the store is not a repository). */
export function syncedPair(store: unknown, key: 'la' | 'map'): string | undefined {
  return isRowStore(store) ? accentPair(latest(store)?.data.accent, key) : undefined;
}
/** Saves one pair to the account's settings row, keeping every other setting and pair as it is. */
export function saveSyncedPair(store: unknown, key: 'la' | 'map', value: string) {
  if (!isRowStore(store)) return;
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

export function formatMap(m: Record<(typeof MAP_KEYS)[number], unknown>): string {
  return MAP_KEYS.map(k => typeof m[k] === 'boolean' ? (m[k] ? '1' : '0') : String(m[k])).join(',');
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

/** Once a pull allows it, a choice made on this phone before these synced goes to the account, if the account has none
 * yet; otherwise this phone takes the account's. Nothing is ever cleared. */
export function seedSyncedPicks(store: unknown, phone: { la?: LaPicks; map?: Record<(typeof MAP_KEYS)[number], unknown> }) {
  if (!isRowStore(store)) return;
  try { if (store.canPromotePreferences && !store.canPromotePreferences('settings')) return; } catch { return; }
  if (phone.la && syncedPair(store, 'la') === undefined) saveSyncedPair(store, 'la', formatLa(phone.la));
  if (phone.map && syncedPair(store, 'map') === undefined) saveSyncedPair(store, 'map', formatMap(phone.map));
}
