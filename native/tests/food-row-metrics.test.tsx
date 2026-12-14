import { render, screen, within } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { StyleSheet, type TextStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';
import { ThemeProvider } from '../src/design/theme-provider';
import { tokens } from '../src/design/tokens';
import { MealScreen } from '../src/features/food/meal-screen';
import { LogSheet } from '../src/features/food/log-sheet';
import { saveFood } from '../src/features/food/model';
import { NutritionScreen } from '../src/features/food/nutrition-screen';
import { ContainersSheet } from '../src/features/food/containers-sheet';
import { WaterSheet } from '../src/features/food/water-sheet';
import { addDrink, readWater } from '../src/features/food/water';
import { closeCart } from '../src/features/food/cart';
import { resetFoodDay } from '../src/features/food/selection';
import { memoryRepository } from './workout-repository';

jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {}, setOptions: () => {} }),
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/features/shell/toast', () => ({ showToast: () => {} }));

/* Food rows at the mockup's (v33) heights, in pt. Made-up sample food only. */
const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const bowl = { name: 'Synthetic bowl', energy_kj: 400 * 4.184, protein_g: 25, carbs_g: 50, fat_g: 11, fiber_g: 4, sugar_g: null, sodium_mg: null, amount_g: 300 };
const LUNCH = 'fd000000-0000-4000-8000-000000000001';
const DAY = '2026-10-28';
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 28, 13, 0)); resetFoodDay(); closeCart(); });
afterEach(() => jest.useRealTimers());

const flat = (n: TestInstance): TextStyle => {
  const s = n.props.style;
  return StyleSheet.flatten(typeof s === 'function' ? s({ pressed: false }) : s) ?? {};
};
const num = (v: unknown) => typeof v === 'number' ? v : 0;
/** A row's height: its own padding round the 48 pt tap area inside it. */
function rowAround(tap: TestInstance) {
  const inner = num(flat(tap).minHeight);
  for (let n = tap.parent; n; n = n.parent) {
    const s = flat(n);
    const top = num(s.paddingTop ?? s.paddingVertical), bottom = num(s.paddingBottom ?? s.paddingVertical);
    if (top || bottom) return top + inner + bottom;
  }
  return inner;
}

test('meal detail: each food row is 68 pt', async () => {
  const repo = memoryRepository();
  saveFood(repo, DAY, LUNCH, bowl);
  await render(<MealScreen repo={repo} meal={LUNCH} />, { wrapper });
  expect(rowAround(screen.getByRole('button', { name: /^Synthetic bowl, .*Edit$/ }))).toBe(68);
});

test('log food: each Recent row is 68 pt', async () => {
  const repo = memoryRepository();
  saveFood(repo, '2026-10-27', LUNCH, bowl);
  await render(<LogSheet repo={repo} meal={LUNCH} />, { wrapper });
  expect(rowAround(screen.getByRole('button', { name: /^Synthetic bowl.*Show details$/ }))).toBe(68);
});

test('water: each drink\'s time is 15 pt bold', async () => {
  const repo = memoryRepository(), cup = readWater(repo).containers[0];
  addDrink(repo, DAY, { c: cup }, new Date(2026, 9, 28, 9, 55).getTime());
  await render(<WaterSheet repo={repo} />, { wrapper });
  const time = screen.getByText('9:55 AM');
  expect(flat(time)).toMatchObject({ fontSize: 15, fontFamily: tokens.font.heading });
});

test('water containers: rows are 69 pt apart and the icon sits 16 pt further from the grip', async () => {
  const repo = memoryRepository(), cs = readWater(repo).containers;
  await render(<ContainersSheet repo={repo} />, { wrapper });
  expect(flat(screen.getByTestId(`container-row-${cs[0].id}`)).height).toBe(68);
  expect(flat(screen.getByTestId(`container-row-${cs[1].id}`)).height).toBe(69);
  const row = flat(screen.getByTestId(`container-row-${cs[1].id}`)), grip = flat(screen.getByTestId(`container-grip-${cs[1].id}`, { includeHiddenElements: true }));
  // The handle is the shared drag handle, hidden from VoiceOver (the row has Move earlier and Move later).
  // Row padding, the grip and the gap after it: where the icon starts, 16 pt more than the old 46.
  expect(num(row.paddingLeft) + num(grip.width) + num(row.gap)).toBe(62);
});

test('nutrition: a macro row with its meter is 74 pt', async () => {
  const repo = memoryRepository();
  saveFood(repo, DAY, LUNCH, bowl);
  await render(<NutritionScreen repo={repo} />, { wrapper });
  const row = screen.getByTestId('nutrient-Protein'), s = flat(row);
  const texts = within(row).getAllByText(/.+/).map(flat).filter(t => t.fontSize === 15.5 || t.fontSize === 13);
  const name = texts.find(t => t.fontSize === 15.5)!, note = texts.filter(t => t.fontSize === 13).at(-1)!;
  // padding + name line + 8 pt + 7 pt cells + the note's gap + its line + padding
  const h = num(s.paddingVertical) * 2 + num(name.lineHeight) + 8 + 7 + num(note.marginTop) + num(note.lineHeight);
  expect(Math.round(h)).toBe(74);
});
