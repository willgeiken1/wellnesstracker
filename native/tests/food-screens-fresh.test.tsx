import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { MealScreen } from '../src/features/food/meal-screen';
import { saveFood } from '../src/features/food/model';
import { NutritionScreen } from '../src/features/food/nutrition-screen';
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

/* The repository is the same object after a save, and the compiler keeps a call's answer while its arguments stay the same:
   a Food screen left open while food is saved (a sync bringing in what was logged on another phone, a sheet over it) has to
   read the day again, not keep what it first read. */

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
/** Made-up sample food only. */
const bowl = { name: 'Synthetic bowl', energy_kj: 400 * 4.184, protein_g: 25, carbs_g: 50, fat_g: 11, fiber_g: null, sugar_g: null, sodium_mg: null, amount_g: null };
const LUNCH = 'fd000000-0000-4000-8000-000000000001';
const DAY = '2026-10-28';

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 28, 13, 0)); resetFoodDay(); });
afterEach(() => jest.useRealTimers());

test('a meal open on screen shows food saved while it is open', async () => {
  const repo = memoryRepository();
  await render(<MealScreen repo={repo} meal={LUNCH} />, { wrapper });
  expect(screen.queryByText('Synthetic bowl')).toBeNull();
  await act(async () => { saveFood(repo, DAY, LUNCH, bowl); });
  expect(screen.getByText('Synthetic bowl')).toBeTruthy();
});

test('the nutrition day and week views show food saved while they are open', async () => {
  const repo = memoryRepository();
  await render(<NutritionScreen repo={repo} />, { wrapper });
  await act(async () => { saveFood(repo, DAY, LUNCH, bowl); });
  expect(screen.getByLabelText(/^400 of [\d,]+ kcal/)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText('This week')); });
  await act(async () => { saveFood(repo, DAY, LUNCH, { ...bowl, name: 'Synthetic soup' }); });
  expect(screen.getAllByText(/800/).length).toBeGreaterThan(0);
});
