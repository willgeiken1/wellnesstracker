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
type MapChoices = Record<(typeof MAP_KEYS)[number], unknown>;

/** What these choices need from the phone's store: whose it is, the settings rows, a way to save one, and the phone's own
 * small store for the note of choices still waiting to go to the account. */
interface RowStore {
  list(table: 'settings'): Row[];
  save(table: 'settings', data: Row['data'], id?: string): unknown;
  owner?: string;
  localGet?<T>(key: string): T | undefined;
  localSave?(key: string, value: unknown): void;
}
/** Choices made on this phone before the account's settings came down, kept as just what changed (`{ ridge: 2 }`,
 * `{ week: false }`) so that sending them later changes only those and keeps the account's other choices. */
export const PICKS_WAITING_KEY = 'syncedPicksWaiting';
type Patch = Record<string, unknown>;
type Waiting = { la?: Patch; map?: Patch };
/* The accounts whose settings have come down since the app opened (the sync engine's first pull, passed in by
 * SyncedPicksSeed). Kept for the app's life only: each launch waits for its own first pull again, because a settings
 * row on the phone before then may be stale or one this phone made, and must not take a choice in the account's place. */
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
/* Only a signed-in account's choices go to it: a guest's and example data's stay on the phone, and example data must
 * never carry a settings row into the account it moves to. */
const isAccount = (store: unknown): store is RowStore =>
  isRowStore(store) && !!store.owner && store.owner !== 'guest' && store.owner !== 'demo';
/** Whether a choice made now may go to the account: a signed-in account whose first pull since launch has finished. */
export function mayGoToAccount(store: unknown): store is RowStore {
  return isAccount(store) && pulled.has(store.owner!);
}
function waiting(store: RowStore): Waiting {
  try {
    const w = store.localGet?.<Waiting>(PICKS_WAITING_KEY);
    if (!w || typeof w !== 'object') return {};
    const part = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v as Patch : undefined;
    return { la: part(w.la), map: part(w.map) };
  } catch { return {}; }
}
function setWaiting(store: RowStore, key: 'la' | 'map', patch: Patch | undefined) {
  const w = waiting(store);
  if (!patch && !w[key]) return;
  try { store.localSave?.(PICKS_WAITING_KEY, { ...w, [key]: patch }); } catch { /* the choice is still on the phone */ }
}
/** What changed on this phone while waiting for the account, or undefined when nothing waits. */
export const waitingPatch = (store: unknown, key: 'la' | 'map'): Patch | undefined => isRowStore(store) ? waiting(store)[key] : undefined;
/** Saves one pair (the whole line, made from the choices on screen) to the account's settings row, keeping every other
 * setting and pair as it is. Before the account's first pull only `patch`, what this change touched, is kept on the
 * phone as waiting, and the seed lays it over the account's line after the pull. */
export function saveSyncedPair(store: unknown, key: 'la' | 'map', value: string, patch: object) {
  if (!isAccount(store)) return;
  if (!mayGoToAccount(store)) { setWaiting(store, key, { ...waiting(store)[key], ...patch }); return; }
  setWaiting(store, key, undefined);
  const row = latest(store);
  if (accentPair(row?.data.accent, key) === value) return;
  store.save('settings', { ...row?.data, accent: withAccentPair(row?.data.accent, key, value) }, row?.id);
}

export const formatLa = (la: LaPicks) => LA_KEYS.map(k => la[k]).join(',');
/** The picks on screen: this phone's, then the account's, then any pick made here that is waiting to go to the account. */
export function shownLa(store: unknown, phone: LaPicks): LaPicks {
  const out = readLa(syncedPair(store, 'la'), phone), w = waitingPatch(store, 'la') ?? {};
  LA_KEYS.forEach(k => { const n = w[k]; if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 4) out[k] = n; });
  return out;
}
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
export function formatMap(m: MapChoices, kept?: string): string {
  const later = kept?.split(',').slice(MAP_KEYS.length) ?? [];
  return [...MAP_KEYS.map(k => cell(m[k])), ...later].join(',');
}
const cell = (v: unknown) => typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
/** The account's Home map choices with any waiting change of this phone's over them, each read the way a saved line is
 * read, to lay over the phone's own. */
export function shownMapOver(store: unknown): Record<string, unknown> {
  const w = waitingPatch(store, 'map');
  const waitingRead = w ? readMap(MAP_KEYS.map(k => k in w ? cell(w[k]) : '').join(',')) : undefined;
  return { ...readMap(syncedPair(store, 'map')), ...waitingRead };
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

/** After the first pull, this phone's choices go to the account: a change made while waiting for that pull is laid over
 * the account's line (only what it touched), and choices made before these synced go only to an account that has none
 * yet; otherwise this phone takes the account's. `phone` holds this phone's own copy and whether someone chose it
 * (a copy that equals the defaults was never chosen), so a phone that never chose cannot stand in for one that did.
 * Nothing is cleared. */
export function seedSyncedPicks(store: unknown, phone: { la: LaPicks; laChosen: boolean; map: MapChoices; mapChosen: boolean }) {
  if (!mayGoToAccount(store)) return;
  const la = waitingPatch(store, 'la'), map = waitingPatch(store, 'map');
  if (la) saveSyncedPair(store, 'la', formatLa(shownLa(store, phone.la)), la);
  else if (phone.laChosen && syncedPair(store, 'la') === undefined) saveSyncedPair(store, 'la', formatLa(phone.la), phone.la);
  if (map) saveSyncedPair(store, 'map', formatMap({ ...phone.map, ...shownMapOver(store) } as MapChoices, syncedPair(store, 'map')), map);
  else if (phone.mapChosen && syncedPair(store, 'map') === undefined) saveSyncedPair(store, 'map', formatMap(phone.map), phone.map);
}
