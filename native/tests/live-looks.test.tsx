import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { palettes } from '../src/design/tokens';
import { MAP_DEFAULTS, MAP_PREFS_KEY, resetMemoryMapPrefs } from '../src/features/home/hero/prefs';
import Appearance from '../src/features/settings/appearance';
import { DEFAULT_PREFS, SETTINGS_PREFS_KEY, readSettingsPrefs, resetMemorySettingsPrefs, type PrefsStorage } from '../src/features/settings/prefs';
import { showToast } from '../src/features/shell/toast';
import { LOOKS, LOOK_CASES, LOOK_DEFAULTS, activityLook, hexMix, lookCase, lookColors, lookPick } from '../src/features/workout/live-looks';
import { t } from '../src/i18n/en';

jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));
beforeEach(() => { resetMemoryMapPrefs(); resetMemorySettingsPrefs(); jest.mocked(showToast).mockClear(); });

/** A phone's local store with the two saved choices the look reads. */
function storage(saved: Record<string, unknown> = {}): PrefsStorage {
  const data = { ...saved };
  return { localGet: <T,>(key: string) => data[key] as T, localSave: (key, value) => { data[key] = value; } };
}

describe('the fifteen looks', () => {
  test('five for each Home map case, each named and described, with the suggested picks of the design', () => {
    expect(LOOK_CASES).toEqual(['ridge', 'aurora', 'basic']);
    for (const c of LOOK_CASES) {
      expect(LOOKS[c]).toHaveLength(5);
      for (const o of LOOKS[c]) { expect(t(o.name).length).toBeGreaterThan(0); expect(t(o.line).length).toBeGreaterThan(0); }
    }
    expect(LOOKS.ridge.map(o => t(o.name))).toEqual(['Horizon', 'Summits', 'Far ranges', 'Goal tick', 'Ridge rule']);
    expect(LOOKS.aurora.map(o => t(o.name))).toEqual(['Limb', 'Airglow edge', 'Limb gauge', 'Contours', 'Night tint']);
    expect(LOOKS.basic.map(o => t(o.name))).toEqual(['Classic', 'Ring', 'Big type', 'Segments', 'Accent edge']);
    expect(LOOK_DEFAULTS).toEqual({ ridge: 4, aurora: 1, basic: 4 });
  });
  test('the case follows the Home map: Basic when the map is hidden or off', () => {
    expect(lookCase(MAP_DEFAULTS)).toBe('aurora');
    expect(lookCase({ ...MAP_DEFAULTS, style: 'ridge' })).toBe('ridge');
    expect(lookCase({ ...MAP_DEFAULTS, style: 'ridge', map: false })).toBe('basic');
    expect(lookCase({ ...MAP_DEFAULTS, hero: false })).toBe('basic');
  });
  test('a saved pick is one of five, or the case’s suggestion', () => {
    expect(lookPick({ ridge: 2 }, 'ridge')).toBe(2);
    expect(lookPick({ ridge: 2 }, 'aurora')).toBe(1);
    for (const junk of [5, -1, 1.5, '2', null, Number.NaN]) expect(lookPick({ basic: junk }, 'basic')).toBe(4);
    expect(lookPick(undefined, 'ridge')).toBe(4);
    const read = readSettingsPrefs({ look: { la: { ridge: 0, aurora: 9, basic: 2.5 } } });
    expect(read.look.la).toEqual({ ridge: 0, aurora: 1, basic: 4 });
    expect(readSettingsPrefs(undefined).look.la).toEqual(DEFAULT_PREFS.look.la);
  });
  test('the look in use reads this phone’s map and settings choices', () => {
    expect(activityLook(null)).toEqual({ kind: 'aurora', pick: 1 });
    expect(activityLook(storage())).toEqual({ kind: 'aurora', pick: 1 });
    const la = { ridge: 2, aurora: 3, basic: 0 };
    const prefs = { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look, la } };
    expect(activityLook(storage({ [SETTINGS_PREFS_KEY]: prefs }))).toEqual({ kind: 'aurora', pick: 3 });
    expect(activityLook(storage({ [SETTINGS_PREFS_KEY]: prefs, [MAP_PREFS_KEY]: { ...MAP_DEFAULTS, style: 'ridge' } }))).toEqual({ kind: 'ridge', pick: 2 });
    expect(activityLook(storage({ [SETTINGS_PREFS_KEY]: prefs, [MAP_PREFS_KEY]: { ...MAP_DEFAULTS, hero: false } }))).toEqual({ kind: 'basic', pick: 0 });
    // A store that cannot be read still gives a look.
    expect(activityLook({ localGet: () => { throw new Error('closed'); }, localSave: () => {} })).toEqual({ kind: 'aurora', pick: 1 });
  });
  test('colours mix as the design does, channel by channel, and every palette gives hex colours', () => {
    expect(hexMix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(hexMix('#102030', '#000000', 0.3)).toBe('#0B1622');
    expect(hexMix('#ABCDEF', '#123456', 0)).toBe('#ABCDEF');
    for (const id of palettes) for (const v of Object.values(lookColors(id))) expect(v).toMatch(/^#[0-9A-F]{6}$/i);
  });
});

describe('Appearance › Live Activity', () => {
  const look = (c: string, i: number) => screen.getByTestId(`appearance-live-look-${c}-${i}`);
  test('shows the looks for the map in use, and each case keeps its own pick', async () => {
    await render(<ThemeProvider><Appearance /></ThemeProvider>);
    // Aurora is the map on a fresh install, so its looks show, Airglow edge picked and suggested.
    expect(screen.getByTestId('appearance-live-hint')).toHaveTextContent('In use, because your Home map is Aurora.');
    expect(look('aurora', 1)).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Airglow edge, suggested' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aurora, in use' })).toBeSelected();
    await fireEvent.press(look('aurora', 3));
    expect(look('aurora', 3)).toBeChecked();
    expect(look('aurora', 1)).not.toBeChecked();
    expect(screen.getByTestId('appearance-live-desc')).toHaveTextContent(/^Contours\./);
    // Your look sums it up.
    expect(screen.getByTestId('appearance-look').props.accessibilityLabel).toContain('Contours');

    // Peeking at Ridgeline shows its five without changing the map.
    await fireEvent.press(screen.getByTestId('appearance-live-case-ridge'));
    expect(screen.getByTestId('appearance-live-hint')).toHaveTextContent('Shown when your Home map is Ridgeline. Your map stays as it is.');
    expect(look('ridge', 4)).toBeChecked();
    await fireEvent.press(look('ridge', 0));
    expect(look('ridge', 0)).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Aurora' })).toBeChecked();
    expect(screen.getByTestId('appearance-look').props.accessibilityLabel).toContain('Contours');

    // Picking Ridgeline as the map makes its looks the ones in use, with the pick made while peeking.
    await fireEvent.press(screen.getByRole('radio', { name: 'Ridgeline' }));
    expect(screen.getByTestId('appearance-live-hint')).toHaveTextContent('In use, because your Home map is Ridgeline.');
    expect(screen.getByRole('button', { name: 'Ridgeline, in use' })).toBeSelected();
    expect(look('ridge', 0)).toBeChecked();
    expect(screen.getByTestId('appearance-look').props.accessibilityLabel).toContain('Horizon');

    // Numbers only uses the Basic looks; Aurora's pick is still there when it comes back.
    await fireEvent.press(screen.getByRole('radio', { name: 'Numbers only' }));
    expect(screen.getByTestId('appearance-live-hint')).toHaveTextContent('In use, because the map is off.');
    expect(look('basic', 4)).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Aurora' }));
    expect(look('aurora', 3)).toBeChecked();
    // No message pops up over the screen after any of these choices.
    expect(showToast).not.toHaveBeenCalled();
  });
  test('the moment to preview and Try it are there for every look', async () => {
    await render(<ThemeProvider><Appearance /></ThemeProvider>);
    for (const name of ['Lifting', 'Resting', 'All logged']) {
      await fireEvent.press(screen.getByRole('tab', { name }));
      expect(screen.getByRole('tab', { name })).toBeSelected();
    }
    expect(screen.getByTestId('appearance-live-try-lock')).toBeTruthy();
    expect(screen.getByTestId('appearance-live-try-island')).toBeTruthy();
    expect(showToast).not.toHaveBeenCalled();
  });
});
