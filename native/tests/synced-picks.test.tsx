import type { PropsWithChildren } from 'react';
import { act, render, renderHook } from '@testing-library/react-native';
import type { Repository } from '../src/data/repository';
import { ThemeProvider, useTheme } from '../src/design/theme-provider';
import { accentExtras, accentPair, parseAppearance, withAccentPair } from '../src/design/looks';
import type { Row } from '../src/data/rows';
import { loadMapPrefs, MAP_DEFAULTS, MAP_PREFS_KEY, useMapPrefs } from '../src/features/home/hero/prefs';
import { DEFAULT_PREFS, loadSettingsPrefs, SETTINGS_PREFS_KEY, useSettingsPrefs } from '../src/features/settings/prefs';
import { formatLa, formatMap, noteSettingsPulled, PICKS_WAITING_KEY, readLa, readMap, seedSyncedPicks } from '../src/features/settings/synced-picks';
import { phonePicks, SyncedPicksSeed } from '../src/features/settings/synced-picks-seed';
import { activityLook } from '../src/features/workout/live-looks';

/** A phone's store: local choices, the settings rows that sync, and the repository's gate for sending choices. */
let accounts = 0;
function fakeRepo(local: Record<string, unknown> = {}, accent?: string, pulled = true, owner = `account-${++accounts}`) {
  if (pulled) noteSettingsPulled(owner);
  const data = { ...local };
  let rows: Row[] = accent === undefined ? [] : [{ table: 'settings', owner_id: 'u', id: '00000000-0000-4000-8000-000000000001', updated_at: 1, deleted_at: null, device_id: 'd', data: { theme_override: 'dark', accent, rest_seconds: 90 } }];
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(l => l());
  return {
    localGet: <T,>(key: string) => data[key] as T,
    localSave: jest.fn((key: string, value: unknown) => { data[key] = value; notify(); }),
    list: () => rows.map(r => ({ ...r, data: { ...r.data } })),
    save: jest.fn((_t: 'settings', d: Row['data'], id = '00000000-0000-4000-8000-000000000009') => {
      const prev = rows.find(r => r.id === id);
      rows = [...rows.filter(r => r.id !== id), { table: 'settings', owner_id: 'u', id, updated_at: (prev?.updated_at ?? 0) + 1, deleted_at: null, device_id: 'd', data: d }];
      notify();
    }),
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    owner,
    get accent() { return rows.at(-1)?.data.accent; },
    get row() { return rows.at(-1); },
  };
}
let mockRepository: ReturnType<typeof fakeRepo> | null = null;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ repository: mockRepository }) }));

describe('extra pairs in the accent line', () => {
  test('set, read and replace one pair; the palette and looks read the same', () => {
    const base = 'aurora;ring=glass;black=1';
    const withLa = withAccentPair(base, 'la', '2,3,0');
    expect(withLa).toBe('aurora;ring=glass;black=1;la=2,3,0');
    expect(accentPair(withLa, 'la')).toBe('2,3,0');
    expect(withAccentPair(withLa, 'la', '1,1,1')).toBe('aurora;ring=glass;black=1;la=1,1,1');
    expect(parseAppearance(withLa)).toEqual(parseAppearance(base));
  });
  test('with no saved accent it starts from the default palette', () => {
    const line = withAccentPair(undefined, 'map', '1,1,ridge,1,1,1,full,1,1');
    expect(parseAppearance(line)).toEqual(parseAppearance(undefined));
    expect(accentPair(line, 'map')).toBe('1,1,ridge,1,1,1,full,1,1');
  });
  test('a change of looks keeps the picks and map but not old look pairs or true black', () => {
    expect(accentExtras('aurora;ring=glass;black=1;la=2,3,0;map=1,0,ridge,2,1,0.5,calm,1,0')).toBe(';la=2,3,0;map=1,0,ridge,2,1,0.5,calm,1,0');
    expect(accentExtras('aurora')).toBe('');
    expect(accentExtras(null)).toBe('');
  });
});

describe('reading the account’s line', () => {
  test('look picks: each readable pick wins, the rest stay the phone’s', () => {
    const phone = { ridge: 4, aurora: 1, basic: 4 };
    expect(readLa('0,2,3', phone)).toEqual({ ridge: 0, aurora: 2, basic: 3 });
    expect(readLa('9,x,', phone)).toEqual(phone);
    expect(readLa(undefined, phone)).toEqual(phone);
    expect(formatLa({ ridge: 0, aurora: 2, basic: 3 })).toBe('0,2,3');
  });
  test('Home map: written and read back the same, glow with its decimals', () => {
    const m = { ...MAP_DEFAULTS, map: false, style: 'ridge' as const, detail: 2 as const, glow: 0.35, motion: 'calm' as const, week: false };
    expect(formatMap(m)).toBe('1,0,ridge,2,1,0.35,calm,1,0');
    expect({ ...MAP_DEFAULTS, ...readMap(formatMap(m)) }).toEqual(m);
    expect(readMap(undefined)).toBeUndefined();
  });
});

describe('the choices follow the account', () => {
  beforeEach(() => { mockRepository = null; });

  test('the account’s picks and map win over this phone’s, and the Live Activity uses them', () => {
    const repo = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { la: { ridge: 4, aurora: 1, basic: 4 } } }, [MAP_PREFS_KEY]: { ...MAP_DEFAULTS, style: 'aurora' } },
      'aurora;la=0,3,2;map=1,1,ridge,1,1,1,full,1,1');
    expect(loadSettingsPrefs(repo).look.la).toEqual({ ridge: 0, aurora: 3, basic: 2 });
    expect(loadMapPrefs(repo).style).toBe('ridge');
    expect(activityLook(repo)).toEqual({ kind: 'ridge', pick: 0 });
  });

  test('picking a look saves it on the phone and to the account, keeping the other settings', async () => {
    mockRepository = fakeRepo({}, 'sunset;black=1');
    const { result } = await renderHook(() => useSettingsPrefs());
    await act(() => result.current[1]('look.la.aurora', 3));
    expect(result.current[0].look.la.aurora).toBe(3);
    expect(mockRepository.accent).toBe('sunset;black=1;la=4,3,4');
    expect(mockRepository.row?.data).toMatchObject({ theme_override: 'dark', rest_seconds: 90 });
    // Other settings stay on the phone only.
    await act(() => result.current[1]('units.weight', 'kg'));
    expect(mockRepository.save).toHaveBeenCalledTimes(1);
  });

  test('a Home map change, and Reset, go to the account too', async () => {
    mockRepository = fakeRepo({}, 'aurora');
    const { result } = await renderHook(() => useMapPrefs());
    await act(() => result.current[1]({ style: 'ridge', glow: 0.5 }));
    expect(mockRepository.accent).toBe('aurora;map=1,1,ridge,1,1,0.5,full,1,1');
    await act(() => result.current[1](null));
    expect(mockRepository.accent).toBe(`aurora;map=${formatMap(MAP_DEFAULTS)}`);
    expect(result.current[0]).toEqual(MAP_DEFAULTS);
  });

  test('a choice from another device redraws this one', async () => {
    mockRepository = fakeRepo({}, 'aurora');
    const { result } = await renderHook(() => useMapPrefs());
    expect(result.current[0].style).toBe('aurora');
    await act(() => { mockRepository!.save('settings', { ...mockRepository!.row!.data, accent: 'aurora;map=1,1,ridge,1,1,1,full,1,1' }, mockRepository!.row!.id); });
    expect(result.current[0].style).toBe('ridge');
  });

  test('earlier choices made on this phone go to an account that has none, once its settings have come down', () => {
    const local = { [SETTINGS_PREFS_KEY]: { look: { la: { ridge: 1, aurora: 2, basic: 0 } } }, [MAP_PREFS_KEY]: { ...MAP_DEFAULTS, style: 'ridge' } };
    const waiting = fakeRepo(local, undefined, false);
    seedSyncedPicks(waiting, phonePicks(waiting));
    expect(waiting.save).not.toHaveBeenCalled();
    const ready = fakeRepo(local, 'aurora');
    seedSyncedPicks(ready, phonePicks(ready));
    expect(ready.accent).toBe(`aurora;la=1,2,0;map=${formatMap({ ...MAP_DEFAULTS, style: 'ridge' })}`);
  });

  test('an account that already has them keeps its own, and a phone that never chose sends nothing', () => {
    const synced = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { la: { ridge: 1, aurora: 2, basic: 0 } } }, [MAP_PREFS_KEY]: MAP_DEFAULTS }, 'aurora;la=3,3,3;map=1,1,ridge,1,1,1,full,1,1');
    seedSyncedPicks(synced, phonePicks(synced));
    expect(synced.save).not.toHaveBeenCalled();
    // Every save of the settings writes the whole set, so a phone that only changed its units still holds the default picks.
    const untouched = fakeRepo({ [SETTINGS_PREFS_KEY]: { ...DEFAULT_PREFS, units: { ...DEFAULT_PREFS.units, weight: 'kg' } }, [MAP_PREFS_KEY]: MAP_DEFAULTS }, 'aurora');
    seedSyncedPicks(untouched, phonePicks(untouched));
    expect(untouched.save).not.toHaveBeenCalled();
  });

  test('a guest and example data keep their picks on the phone and never write a settings row', async () => {
    for (const owner of ['guest', 'demo']) {
      mockRepository = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { la: { ridge: 1, aurora: 2, basic: 0 } } } }, undefined, true, owner);
      seedSyncedPicks(mockRepository, phonePicks(mockRepository));
      const { result } = await renderHook(() => useSettingsPrefs());
      await act(() => result.current[1]('look.la.basic', 2));
      expect(result.current[0].look.la).toEqual({ ridge: 1, aurora: 2, basic: 2 });
      expect(mockRepository.save).not.toHaveBeenCalled();
    }
  });

  test('a pick before the first pull stays on the phone, then goes to the account after it, changing only that pick', async () => {
    const repo = fakeRepo({}, undefined, false);
    mockRepository = repo;
    const { result } = await renderHook(() => useSettingsPrefs());
    await act(() => result.current[1]('look.la.ridge', 4));
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.localGet(PICKS_WAITING_KEY)).toEqual({ la: { ridge: 4 } });
    // The pull brings the account's row with its own picks; the pick made while waiting is the newest and wins, though
    // it equals the default, and the account's other picks stay.
    await act(() => { repo.save('settings', { theme_override: 'light', accent: 'aurora;black=1;la=0,0,0' }, '00000000-0000-4000-8000-000000000001'); });
    expect(result.current[0].look.la).toEqual({ ridge: 4, aurora: 0, basic: 0 });
    noteSettingsPulled(repo.owner);
    seedSyncedPicks(repo, phonePicks(repo));
    expect(repo.accent).toBe('aurora;black=1;la=4,0,0');
    expect(repo.row?.data.theme_override).toBe('light');
    expect(repo.localGet(PICKS_WAITING_KEY)).toEqual({});
  });

  test('a Home map change before the first pull changes only that choice in the account after it', async () => {
    const repo = fakeRepo({}, undefined, false);
    mockRepository = repo;
    const { result } = await renderHook(() => useMapPrefs());
    await act(() => result.current[1]({ week: false }));
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.localGet(PICKS_WAITING_KEY)).toEqual({ map: { week: false } });
    repo.save('settings', { theme_override: 'dark', accent: 'aurora;map=1,1,ridge,2,1,1,full,1,1' }, '00000000-0000-4000-8000-000000000001');
    noteSettingsPulled(repo.owner);
    seedSyncedPicks(repo, phonePicks(repo));
    expect(repo.accent).toBe('aurora;map=1,1,ridge,2,1,1,full,1,0');
    expect(repo.localGet(PICKS_WAITING_KEY)).toEqual({});
  });

  test('after the sync stops (a sign-out, then signing in again) a pick waits for the new sync’s first pull', async () => {
    const repo = fakeRepo({}, 'aurora;la=0,0,0');
    mockRepository = repo;
    await render(<SyncedPicksSeed repository={repo} pulled={false} pullRevision={0} />);
    const { result } = await renderHook(() => useSettingsPrefs());
    await act(() => result.current[1]('look.la.basic', 2));
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.localGet(PICKS_WAITING_KEY)).toEqual({ la: { basic: 2 } });
    await render(<SyncedPicksSeed repository={repo} pulled pullRevision={1} />);
    expect(repo.accent).toBe('aurora;la=0,0,2');
  });

  test('this phone’s own copy goes to the account once, not again after an older app drops the line', () => {
    const repo = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { la: { ridge: 1, aurora: 2, basic: 0 } } } }, 'aurora');
    seedSyncedPicks(repo, phonePicks(repo));
    expect(repo.accent).toBe('aurora;la=1,2,0');
    repo.save('settings', { ...repo.row!.data, accent: 'sunset' }, repo.row!.id);
    repo.save.mockClear();
    seedSyncedPicks(repo, phonePicks(repo));
    expect(repo.save).not.toHaveBeenCalled();
  });

  test('saving another setting keeps this phone’s own picks, not the account’s', async () => {
    mockRepository = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { la: { ridge: 1, aurora: 2, basic: 0 } } } }, 'aurora;la=3,3,3');
    const { result } = await renderHook(() => useSettingsPrefs());
    expect(result.current[0].look.la).toEqual({ ridge: 3, aurora: 3, basic: 3 });
    await act(() => result.current[1]('units.weight', 'kg'));
    expect((mockRepository.localGet<{ look: { la: unknown } }>(SETTINGS_PREFS_KEY)).look.la).toEqual({ ridge: 1, aurora: 2, basic: 0 });
  });

  test('a Home map field written by a newer app is kept when this app saves the map', async () => {
    mockRepository = fakeRepo({}, 'aurora;map=1,1,ridge,1,1,1,full,1,1,7,x');
    const { result } = await renderHook(() => useMapPrefs());
    await act(() => result.current[1]({ week: false }));
    expect(mockRepository.accent).toBe('aurora;map=1,1,ridge,1,1,1,full,1,0,7,x');
  });

  test('changing the theme, palette or true black keeps the picks and map in the account', async () => {
    const repo = fakeRepo({}, 'aurora;la=0,3,2;map=1,1,ridge,1,1,1,full,1,1');
    const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider repository={repo as unknown as Repository}>{children}</ThemeProvider>;
    const { result } = await renderHook(useTheme, { wrapper });
    await act(() => result.current.setTrueBlack(true));
    await act(() => result.current.setOverride('light'));
    expect(accentPair(repo.accent, 'la')).toBe('0,3,2');
    expect(accentPair(repo.accent, 'map')).toBe('1,1,ridge,1,1,1,full,1,1');
    expect(String(repo.accent).split(';')).toContain('black=1');
    expect(repo.row?.data.theme_override).toBe('light');
  });
});
