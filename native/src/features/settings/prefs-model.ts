import { WK_DEFAULTS, WK_OPTIONS, type WorkoutLook } from '@/features/workout/logger/look';
import { shownLa, shownWk } from './synced-picks';

/* The settings choices without React or the account: plain reads and writes, so data code and server tests can use them
 * without loading the app. The hook that redraws screens is in ./prefs. */

/**
 * Settings choices that have no column of their own yet: units, targets, reminders, privacy, workout and look
 * (density, app icon, the Live Activity looks and the workout screen's choices). Saved on this phone with the owner's other local settings under `settings-prefs`.
 * The Live Activity look picks and the workout screen's choices also follow the account (./synced-picks), and the
 * account's win when it has them.
 * Choices only: never a health value. Theme, palette and true black live in the theme provider.
 */
export const SETTINGS_PREFS_KEY = 'settings-prefs';

export const ICON_IDS = ['litPeaks', 'duskGlow', 'clearNight'] as const;
export type AppIconId = (typeof ICON_IDS)[number];
export const DENSITIES = ['airy', 'balanced', 'dense'] as const;
export type Density = (typeof DENSITIES)[number];

export const DEFAULT_PREFS = {
  units: { weight: 'lb' as 'lb' | 'kg', height: 'ftin' as 'ftin' | 'cm', energy: 'kcal' as 'kcal' | 'kJ', water: 'floz' as 'floz' | 'ml',
    distance: 'mi' as 'mi' | 'km', clock: '12' as '12' | '24', week: 'mon' as 'mon' | 'sun' | 'sat' },
  goals: { kcal: 2200, protein: 165, train: 60, sleep: 480, weight: 178, pace: 0.5 },
  // la: the Live Activity look picked for each Home map case, 0 to 4 (Settings, Appearance, Live Activity). Each case keeps
  // its own pick, so switching maps never loses one; a fresh install starts on Ridge rule, Airglow edge and Accent edge.
  // wk: the in-workout screen's three choices (Settings, Appearance, Workout): how it moves between exercises, where the
  // rest timer sits and how an exercise's details open. Like the Live Activity looks they follow the account.
  look: { density: 'balanced' as Density, icon: 'litPeaks' as AppIconId, la: { ridge: 4, aurora: 1, basic: 4 }, wk: { ...WK_DEFAULTS } as WorkoutLook },
  // Face ID lock starts off and is only turned on in Settings, Privacy (owner's decision).
  priv: { lock: false, after: '1', blur: true, hide: false, crash: true, analytics: false },
  // Every reminder starts off and is only turned on in Settings, Reminders, which is also the first time iOS is asked
  // for notifications (owner's decision). "At most 2 a day" is a limit, not a reminder, so it stays on. Breakfast, lunch
  // and dinner only apply once Food reminders is on, so turning Food on still starts with all three meals. `v` marks a
  // save made with these defaults (see readSettingsPrefs).
  rem: { v: 2, cap: true, workout: false, workoutTime: '5:30 PM', rest: false, weekly: false, food: false, breakfast: true, lunch: true, dinner: true, oura: false,
    weeklyTime: '8:00 AM', breakfastTime: '9:30 AM', lunchTime: '1:30 PM', dinnerTime: '8:00 PM' },
  work: { rest: 120, auto: true, warm: true, warmN: 2, awake: true, haptics: true, bar: '45', barKg: '20',
    plates: { '55': false, '45': true, '35': true, '25': true, '10': true, '5': true, '2_5': true } as Record<string, boolean>,
    platesKg: { '25': true, '20': true, '15': true, '10': true, '5': true, '2_5': true, '1_25': true } as Record<string, boolean> },
  sync: { on: true },
  data: { lastBackup: 0 },
  later: {} as Record<string, boolean>,
};
export type SettingsPrefs = typeof DEFAULT_PREFS;

/** The reminders with a time of their own, kept as "5:30 PM" whatever clock is shown. */
export const REM_TIMES = ['workoutTime', 'weeklyTime', 'breakfastTime', 'lunchTime', 'dinnerTime'] as const;
export type RemTime = (typeof REM_TIMES)[number];
const TIME = /^(1[0-2]|[1-9]):[0-5]\d [AP]M$/;
const REM_VERSION = 2;
/** The reminders a new person started with before every reminder started off (2026-11-27). */
const OLD_REM_DEFAULTS: Record<string, unknown> = { cap: true, workout: true, workoutTime: '5:30 PM', rest: true, weekly: true, food: false, breakfast: true, lunch: true, dinner: true, oura: true };

const ENUMS: Record<string, readonly string[]> = {
  'units.weight': ['lb', 'kg'], 'units.height': ['ftin', 'cm'], 'units.energy': ['kcal', 'kJ'], 'units.water': ['floz', 'ml'],
  'units.distance': ['mi', 'km'], 'units.clock': ['12', '24'], 'units.week': ['mon', 'sun', 'sat'],
  'look.density': DENSITIES, 'look.icon': ICON_IDS, 'priv.after': ['0', '1', '5', '15'],
  'look.wk.nav': WK_OPTIONS.nav, 'look.wk.rest': WK_OPTIONS.rest, 'look.wk.info': WK_OPTIONS.info,
};
const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);

/** A saved value over the defaults, key by key: wrong types and unknown choices keep the default, so an old or damaged save still reads. */
export function readSettingsPrefs(saved: unknown): SettingsPrefs {
  const out = JSON.parse(JSON.stringify(DEFAULT_PREFS)) as SettingsPrefs;
  const merge = (into: Record<string, unknown>, from: unknown, path: string, open: boolean) => {
    if (!isObj(from)) return;
    for (const key of Object.keys(from)) {
      const here = path ? `${path}.${key}` : key, value = from[key], current = into[key];
      if (isObj(current)) merge(current, value, here, here === 'later');
      else if (current === undefined ? open && typeof value === 'boolean' : typeof value === typeof current) {
        if (ENUMS[here] && !ENUMS[here].includes(value as string)) continue;
        if (typeof value === 'number' && !Number.isFinite(value)) continue;
        into[key] = value;
      }
    }
  };
  merge(out as unknown as Record<string, unknown>, saved, '', false);
  // A save from before reminders started off, whose reminders still read exactly as those old defaults, was never a
  // choice about reminders (any change to another setting saved them along with it): it takes the new defaults. Any
  // reminder that differs from the old defaults was set by the person, so every reminder in that save is kept.
  const savedRem = isObj(saved) && isObj(saved.rem) ? saved.rem : null;
  if (savedRem && savedRem.v !== REM_VERSION && Object.entries(OLD_REM_DEFAULTS).every(([key, value]) => savedRem[key] === undefined || savedRem[key] === value)) {
    out.rem = { ...DEFAULT_PREFS.rem };
  }
  out.rem.v = REM_VERSION;
  // A time that does not read keeps its usual one.
  for (const key of REM_TIMES) if (!TIME.test(out.rem[key])) out.rem[key] = DEFAULT_PREFS.rem[key];
  // A look pick is one of five.
  for (const k of ['ridge', 'aurora', 'basic'] as const) {
    const pick = out.look.la[k];
    if (!Number.isInteger(pick) || pick < 0 || pick > 4) out.look.la[k] = DEFAULT_PREFS.look.la[k];
  }
  // Plates are open sets: a saved plate the defaults do not list is still kept.
  for (const set of ['plates', 'platesKg'] as const) {
    const from = isObj(saved) && isObj(saved.work) ? saved.work[set] : undefined;
    if (isObj(from)) for (const [k, v] of Object.entries(from)) if (typeof v === 'boolean') out.work[set][k] = v;
  }
  return out;
}

/** Sets one value by its dotted path ("units.weight") and returns a new object. */
export function withPref(prefs: SettingsPrefs, path: string, value: unknown): SettingsPrefs {
  const next = JSON.parse(JSON.stringify(prefs)) as Record<string, unknown>;
  const keys = path.split('.');
  let node = next;
  for (const key of keys.slice(0, -1)) { if (!isObj(node[key])) node[key] = {}; node = node[key] as Record<string, unknown>; }
  node[keys[keys.length - 1]] = value;
  return readSettingsPrefs(next);
}

export interface PrefsStorage { localGet<T>(key: string): T | undefined; localSave(key: string, value: unknown): void; subscribe?(listener: () => void): () => void }

/* Without a repository (a guest before the phone's store opens) the choices live in memory. */
let memory: unknown;
const memoryListeners = new Set<() => void>();
/** The in-memory store the choices use before the phone's store opens. */
export const memoryStore: PrefsStorage = {
  localGet: <T,>() => memory as T,
  localSave: (_key, value) => { memory = value; memoryListeners.forEach(l => l()); },
  subscribe: listener => { memoryListeners.add(listener); return () => { memoryListeners.delete(listener); }; },
};
/** Test hook: forget the in-memory choices. */
export function resetMemorySettingsPrefs() { memory = undefined; }

const cache = new WeakMap<PrefsStorage, { key: string; prefs: SettingsPrefs }>();
/** The saved choices, the same object while they are unchanged (for useSyncExternalStore). */
export function snapshot(storage: PrefsStorage): SettingsPrefs {
  let raw: unknown;
  try { raw = storage.localGet<unknown>(SETTINGS_PREFS_KEY); } catch { raw = undefined; }
  const prefs = readSettingsPrefs(raw);
  prefs.look.la = shownLa(storage, prefs.look.la);
  prefs.look.wk = shownWk(storage, prefs.look.wk);
  const key = JSON.stringify(prefs), hit = cache.get(storage);
  if (hit && hit.key === key) return hit.prefs;
  cache.set(storage, { key, prefs });
  return prefs;
}
/** This phone's own saved choices, without the account's look picks: what a save writes back, so a save of another
 * setting never turns the account's picks into this phone's own copy. */
export function phoneSettingsPrefs(storage: PrefsStorage): SettingsPrefs {
  let raw: unknown;
  try { raw = storage.localGet<unknown>(SETTINGS_PREFS_KEY); } catch { raw = undefined; }
  return readSettingsPrefs(raw);
}
export function loadSettingsPrefs(storage: PrefsStorage | null | undefined): SettingsPrefs { return snapshot(storage ?? memoryStore); }

