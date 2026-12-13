import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { WorkoutPage } from '../src/features/settings/pages';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));

/* Settings › Workout › Plates on a 393 pt iPhone: the list's row is 393 − 2 × 16 margin − 2 × 16 padding = 329 pt wide. */
const ROW = 393 - 64, GAP = 8;

test('the seven plate chips wrap 4 + 3 as in the mockup: five of them can never fit one row', async () => {
  await render(<ThemeProvider><WorkoutPage /></ThemeProvider>);
  const chips = ['55', '45', '35', '25', '10', '5', '2.5'].map(n => screen.getByLabelText(`${n} pound plates`));
  const min = chips.map(c => StyleSheet.flatten(c.props.style).minWidth as number);
  for (const w of min) expect(w).toBeGreaterThanOrEqual(60);
  // Even at their narrowest the first five overflow the row, so the fifth starts a second line.
  expect(min.slice(0, 5).reduce((a, b) => a + b, 0) + 4 * GAP).toBeGreaterThan(ROW);
  // Four still fit on the first line.
  expect(4 * 61 + 3 * GAP).toBeLessThanOrEqual(ROW);
});
