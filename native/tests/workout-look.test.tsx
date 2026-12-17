import type { PropsWithChildren } from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import type { Row } from '../src/data/rows';
import { ThemeProvider } from '../src/design/theme-provider';
import { DEFAULT_PREFS, loadSettingsPrefs, SETTINGS_PREFS_KEY, useSettingsPrefs } from '../src/features/settings/prefs';
import { noteSettingsPulled } from '../src/features/settings/synced-picks';
import { WorkoutSection } from '../src/features/settings/workout-section';
import { formatWk, lookChanged, readWk, readWorkoutLook, restingPoint, rubberBand, SHEET_HALF, sheetDims, sheetProgress, WK_DEFAULTS } from '../src/features/workout/logger/look';

/** A phone's store with the settings row that syncs (made-up values only). */
let accounts = 0;
function fakeRepo(local: Record<string, unknown> = {}, accent = 'aurora') {
  const owner = `wk-account-${++accounts}`;
  noteSettingsPulled(owner);
  const data = { ...local };
  let rows: Row[] = [{ table: 'settings', owner_id: 'u', id: '00000000-0000-4000-8000-000000000001', updated_at: 1, deleted_at: null, device_id: 'd', data: { theme_override: 'dark', accent, rest_seconds: 90 } }];
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(l => l());
  return {
    localGet: <T,>(key: string) => data[key] as T,
    localSave: jest.fn((key: string, value: unknown) => { data[key] = value; notify(); }),
    list: () => rows.map(r => ({ ...r, data: { ...r.data } })),
    save: jest.fn((_t: 'settings', d: Row['data'], id = '00000000-0000-4000-8000-000000000001') => {
      const prev = rows.find(r => r.id === id);
      rows = [...rows.filter(r => r.id !== id), { table: 'settings', owner_id: 'u', id, updated_at: (prev?.updated_at ?? 0) + 1, deleted_at: null, device_id: 'd', data: d }];
      notify();
    }),
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    owner,
    get accent() { return rows.at(-1)?.data.accent; },
  };
}
let mockRepository: ReturnType<typeof fakeRepo> | null = null;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ repository: mockRepository }) }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;

describe('workout screen choices', () => {
  test('defaults are one long list, the floating capsule and the pull-up sheet', () => {
    expect(WK_DEFAULTS).toEqual({ nav: 'list', rest: 'float', info: 'sheet' });
    expect(DEFAULT_PREFS.look.wk).toEqual(WK_DEFAULTS);
    expect(readWorkoutLook(undefined)).toEqual(WK_DEFAULTS);
    expect(lookChanged(WK_DEFAULTS)).toBe(false);
  });
  test('an unknown or missing choice (an older or newer app’s) falls back to its default, the rest are kept', () => {
    expect(readWorkoutLook({ nav: 'rail', rest: 'somewhere', info: 42 })).toEqual({ nav: 'rail', rest: 'float', info: 'sheet' });
    expect(readWorkoutLook('list')).toEqual(WK_DEFAULTS);
    expect(readWorkoutLook([1, 2])).toEqual(WK_DEFAULTS);
    expect(lookChanged({ ...WK_DEFAULTS, info: 'stretch' })).toBe(true);
    const saved = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { wk: { nav: 'bogus', rest: 'header' } } } });
    expect(loadSettingsPrefs(saved).look.wk).toEqual({ nav: 'list', rest: 'header', info: 'sheet' });
  });
  test('the synced line reads back the same, and an unreadable part keeps the phone’s', () => {
    const look = { nav: 'pages', rest: 'inline', info: 'stretch' } as const;
    expect(formatWk(look)).toBe('pages,inline,stretch');
    expect(readWk(formatWk(look), WK_DEFAULTS)).toEqual(look);
    expect(readWk('jump,nowhere', { ...WK_DEFAULTS, rest: 'log' })).toEqual({ nav: 'jump', rest: 'log', info: 'sheet' });
    expect(readWk(undefined, WK_DEFAULTS)).toEqual(WK_DEFAULTS);
    // The account's line wins over this phone's.
    const repo = fakeRepo({ [SETTINGS_PREFS_KEY]: { look: { wk: { nav: 'swipe', rest: 'float', info: 'sheet' } } } }, 'aurora;wk=rail,header,stretch');
    expect(loadSettingsPrefs(repo).look.wk).toEqual({ nav: 'rail', rest: 'header', info: 'stretch' });
  });
  test('a pick saves on the phone and to the account; Reset puts all three back', async () => {
    mockRepository = fakeRepo({}, 'sunset;black=1');
    const { result } = await renderHook(() => useSettingsPrefs());
    await act(() => result.current[1]('look.wk.nav', 'rail'));
    expect(result.current[0].look.wk).toEqual({ ...WK_DEFAULTS, nav: 'rail' });
    expect(mockRepository.accent).toBe('sunset;black=1;wk=rail,float,sheet');
    await act(() => result.current[1]('look.wk.info', 'stretch'));
    expect(mockRepository.accent).toBe('sunset;black=1;wk=rail,float,stretch');
    await act(() => result.current[1]('look.wk', { ...WK_DEFAULTS }));
    expect(result.current[0].look.wk).toEqual(WK_DEFAULTS);
    expect(mockRepository.accent).toBe('sunset;black=1;wk=list,float,sheet');
  });
});

describe('Settings › Appearance › Workout', () => {
  test('three groups of choices with the defaults marked; Reset shows only once something changed', async () => {
    mockRepository = fakeRepo();
    await render(<WorkoutSection />, { wrapper });
    for (const g of ['nav', 'rest', 'info']) expect(screen.getByTestId(`appearance-wk-${g}`)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'One long list, Default', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Floating capsule, Default', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Pull-up sheet, Default', checked: true })).toBeTruthy();
    expect(screen.queryByTestId('appearance-wk-reset')).toBeNull();
    await fireEvent.press(screen.getByTestId('appearance-wk-rest-header'));
    expect(screen.getByRole('radio', { name: 'In the header', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Floating capsule, Default', checked: false })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('appearance-wk-reset'));
    expect(screen.getByRole('radio', { name: 'Floating capsule, Default', checked: true })).toBeTruthy();
    expect(screen.queryByTestId('appearance-wk-reset')).toBeNull();
  });
});

describe('the details sheet’s drag', () => {
  const d = sheetDims(780, 88);
  test('rests tucked with the bar showing, halfway with 392 pt showing, or full', () => {
    expect(d).toEqual({ closed: 692, half: 780 - SHEET_HALF, full: 0 });
    expect(sheetDims(300, 88).half).toBe(0);
  });
  test('a slow release stays at the nearest point; a flick carries on to the next', () => {
    expect(restingPoint(650, 0, d)).toBe('closed');
    expect(restingPoint(420, 0, d)).toBe('half');
    expect(restingPoint(120, 0, d)).toBe('full');
    // From near tucked, a flick up (−1.5 pt/ms × 220 ms = 330 pt) lands at half, not full.
    expect(restingPoint(650, -1.5, d)).toBe('half');
    // A hard flick up from half goes full; a flick down from half tucks it away.
    expect(restingPoint(388, -2, d)).toBe('full');
    expect(restingPoint(388, 1.2, d)).toBe('closed');
  });
  test('past either end it gives way less and less', () => {
    expect(rubberBand(300, d)).toBe(300);
    expect(rubberBand(-100, d)).toBeCloseTo(-Math.pow(100, 0.72));
    expect(rubberBand(-100, d)).toBeGreaterThan(-100);
    expect(rubberBand(792, d)).toBeCloseTo(712);
  });
  test('the dim follows the sheet from tucked to halfway', () => {
    expect(sheetProgress(d.closed, d)).toBe(0);
    expect(sheetProgress(d.half, d)).toBe(1);
    expect(sheetProgress(0, d)).toBe(1);
    expect(sheetProgress((d.closed + d.half) / 2, d)).toBeCloseTo(0.5);
  });
});
