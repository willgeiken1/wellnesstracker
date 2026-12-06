import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { createTheme } from '../src/design/tokens';
import { MAP_DEFAULTS, resetMemoryMapPrefs } from '../src/features/home/hero/prefs';
import { MapSection, auroraPreview, ridgePreview } from '../src/features/settings/map-section';
import { summary } from '../src/features/settings/home';
import { DEFAULT_PREFS } from '../src/features/settings/prefs';
import { showToast } from '../src/features/shell/toast';

jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));
beforeEach(() => { resetMemoryMapPrefs(); jest.mocked(showToast).mockClear(); });
const flip = (name: RegExp, v: boolean) => act(() => { fireEvent(screen.getByRole('switch', { name }), 'valueChange', v); });

test('Appearance › Home map picks a map as a picture, hides it from Home, and folds the fine-tuning under Map details', async () => {
  await render(<ThemeProvider><MapSection /></ThemeProvider>);
  expect(screen.getByRole('radio', { name: 'Aurora' })).toBeChecked();
  expect(screen.getByText('Every map shows the same numbers. Your Live Activity follows this choice.')).toBeTruthy();
  // The fine-tuning stays folded until Map details opens it.
  expect(screen.queryByTestId('appearance-map-detail-rows')).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: 'Ridgeline' }));
  expect(screen.getByRole('radio', { name: 'Ridgeline' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Aurora' })).not.toBeChecked();
  // Numbers only is the map off: the score and the three values.
  await fireEvent.press(screen.getByRole('radio', { name: 'Numbers only' }));
  expect(screen.getByRole('radio', { name: 'Numbers only' })).toBeChecked();
  expect(screen.getByText('Just the score and your three values. Your Live Activity follows this choice.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'Ridgeline' }));
  // Show on Home off keeps the choice and says the Live Activity uses Basic.
  await flip(/^Show on Home/, false);
  expect(screen.getByText('Your map choice is kept. With no map on Home, your Live Activity uses the Basic looks.')).toBeTruthy();
  expect(screen.queryByTestId('appearance-map-details')).toBeNull();
  // Picking a map puts it back on Home.
  await fireEvent.press(screen.getByRole('radio', { name: 'Ridgeline' }));
  expect(screen.getByRole('switch', { name: /^Show on Home/ })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Ridgeline' })).toBeChecked();
  // No message pops up over the screen after any choice.
  expect(showToast).not.toHaveBeenCalled();
});

test('Map details opens the detail rows, and Reset map details keeps the map in use', async () => {
  const onPick = jest.fn();
  await render(<ThemeProvider><MapSection onPick={onPick} /></ThemeProvider>);
  await fireEvent.press(screen.getByRole('radio', { name: 'Ridgeline' }));
  expect(onPick).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('appearance-map-details'));
  expect(screen.getByTestId('appearance-map-detail-rows')).toBeTruthy();
  expect(screen.getByText('Detail')).toBeTruthy();
  expect(screen.getByText('Reduce Motion in iOS also turns movement off here.')).toBeTruthy();
  await flip(/^This week/, !MAP_DEFAULTS.week);
  await fireEvent.press(screen.getByTestId('appearance-map-reset'));
  if (MAP_DEFAULTS.week) expect(screen.getByRole('switch', { name: /^This week/ })).toBeChecked();
  else expect(screen.getByRole('switch', { name: /^This week/ })).not.toBeChecked();
  expect(screen.getByRole('radio', { name: 'Ridgeline' })).toBeChecked();
  expect(screen.getByRole('switch', { name: /^Show on Home/ })).toBeChecked();
  // Folding it again hides the rows.
  await fireEvent.press(screen.getByTestId('appearance-map-details'));
  expect(screen.queryByTestId('appearance-map-detail-rows')).toBeNull();
  expect(showToast).not.toHaveBeenCalled();
  expect(MAP_DEFAULTS.style).toBe('aurora');
});

test('both style pictures draw the sample day in the palette colours of either look', () => {
  for (const mode of ['dark', 'light'] as const) {
    const c = createTheme(mode, 'orchidEvening') as unknown as Record<string, string>;
    for (const xml of [auroraPreview(c, mode), ridgePreview(c, mode)]) {
      expect(xml.startsWith('<svg')).toBe(true);
      expect(xml).toContain('>63<');
      expect(xml).toContain(c.training);
    }
  }
});

test('the Settings rows read the real calorie target, and reminders read Off where notifications are missing', () => {
  expect(summary('goals', DEFAULT_PREFS as never, 'System', 0, false, { kcal: 2000 })).toBe('2,000 kcal');
  expect(summary('reminders', DEFAULT_PREFS as never, 'System', 0, false, { limited: true })).toBe('Off');
  expect(summary('reminders', DEFAULT_PREFS as never, 'System', 0, false)).toBe('0 on');
  // The count still follows the switches once some are on.
  expect(summary('reminders', { ...DEFAULT_PREFS, rem: { ...DEFAULT_PREFS.rem, workout: true, weekly: true, food: true, rest: true } } as never, 'System', 0, false)).toBe('4 on');
  // The Reconnect Oura alert is not available yet (its switch shows as coming later), so a saved "on" is not counted.
  expect(summary('reminders', { ...DEFAULT_PREFS, rem: { ...DEFAULT_PREFS.rem, workout: true, weekly: true, oura: true, rest: true } } as never, 'System', 0, false)).toBe('3 on');
});
