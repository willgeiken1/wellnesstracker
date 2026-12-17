import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { CopySheet } from '../src/features/food/copy-sheet';
import { ItemSheet } from '../src/features/food/item-sheet';
import { LogSheet } from '../src/features/food/log-sheet';
import { saveFood } from '../src/features/food/model';
import { foodRoutes } from '../src/features/food/nav';
import { pickFoodDay, resetFoodDay } from '../src/features/food/selection';
import { foodQuickActions } from '../src/features/food/tab';
import { drinksOn, readWater } from '../src/features/food/water';
import { WaterSheet } from '../src/features/food/water-sheet';
import { memoryRepository } from './workout-repository';

/**
 * Cole's menus audit (Nov 27), items 1, 2 and 7: with an earlier day picked in Food's strip, logging suggested today's
 * meal, the + menu's water went to today in one tap, and Copy described yesterday from today. Everything here is
 * logged on the day the person picked and says that day, and nothing already logged moves or goes.
 */
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
const mockToast = jest.fn();
jest.mock('../src/features/shell/toast', () => ({ showToast: (...a: unknown[]) => mockToast(...a) }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
/** Made-up sample foods only. */
const blank = { fiber_g: null, sugar_g: null, sodium_mg: null };
const rice = { name: 'Synthetic rice', energy_kj: 200 * 4.184, protein_g: 4, carbs_g: 44, fat_g: 1, amount_g: 150, ...blank };
const oats = { name: 'Synthetic oats', energy_kj: 150 * 4.184, protein_g: 5, carbs_g: 27, fat_g: 3, amount_g: 40, ...blank };
const BREAKFAST = 'fd000000-0000-4000-8000-000000000000', LUNCH = 'fd000000-0000-4000-8000-000000000001';
const TODAY = '2026-10-28', EARLIER = '2026-10-26', BEFORE = '2026-10-25';
const push = router.push as jest.Mock;
/** Every food row, as day, meal and name, so a test can check nothing logged moved or went. */
const entries = (repo: ReturnType<typeof memoryRepository>) => repo.list('food_entries').map(r => `${r.data.day} ${r.data.meal_id} ${r.data.name}`).sort();

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 28, 13, 0)); mockToast.mockReset(); push.mockReset(); resetFoodDay(); });
afterEach(() => { jest.useRealTimers(); resetFoodDay(); });

describe('the + menu on an earlier day', () => {
  test('water opens that day\'s Water sheet and writes nothing, while today keeps its one-tap drink', () => {
    const repo = memoryRepository();
    const earlier = foodQuickActions(repo, EARLIER, TODAY, 'kcal');
    expect(earlier.water!.hint).toBe('For Mon, Oct 26');
    earlier.water!.run!();
    expect(push).toHaveBeenLastCalledWith('/food/water');
    expect(readWater(repo).log).toEqual({});

    const cup = readWater(repo).containers.find(c => c.quick)!;
    foodQuickActions(repo, TODAY, TODAY, 'kcal').water!.run!();
    expect(drinksOn(readWater(repo), TODAY).map(d => d.oz)).toEqual([cup.oz]);
    expect(drinksOn(readWater(repo), EARLIER)).toEqual([]);
  });

  test('Log a meal suggests that day\'s next meal and names the day', () => {
    const repo = memoryRepository();
    saveFood(repo, TODAY, BREAKFAST, oats);
    const earlier = foodQuickActions(repo, EARLIER, TODAY, 'kcal');
    expect(earlier.meal!.hint).toBe('Breakfast for Mon, Oct 26');
    earlier.meal!.run!();
    expect(push).toHaveBeenLastCalledWith({ pathname: '/food/log', params: { meal: BREAKFAST } });
    // Today is unchanged: breakfast is logged, so lunch is next.
    expect(foodQuickActions(repo, TODAY, TODAY, 'kcal').meal!.hint).toBe('Lunch is next');
  });

  test('Copy names the day it copies from, not yesterday', () => {
    const repo = memoryRepository();
    saveFood(repo, BEFORE, BREAKFAST, oats);
    expect(foodQuickActions(repo, EARLIER, TODAY, 'kcal').copy!.hint).toBe('From Sun, Oct 25');
    expect(foodQuickActions(repo, TODAY, TODAY, 'kcal').copy!.hint).toBeUndefined();
  });
});

describe('the sheets on an earlier day', () => {
  test('Log food says the day and opens on that day\'s next meal', async () => {
    const repo = memoryRepository();
    saveFood(repo, TODAY, BREAKFAST, oats);
    pickFoodDay(EARLIER);
    await render(<LogSheet repo={repo} />, { wrapper });
    expect(screen.getByTestId('food-log-day')).toHaveTextContent('For Monday, October 26');
    expect(screen.getByRole('tab', { name: 'Breakfast' })).toBeSelected();
  });

  test('Water says the day and adds the drink to it, not to today', async () => {
    const repo = memoryRepository(), cup = readWater(repo).containers.find(c => c.quick)!;
    pickFoodDay(EARLIER);
    await render(<WaterSheet repo={repo} />, { wrapper });
    expect(screen.getByTestId('food-water-day')).toHaveTextContent('For Monday, October 26');
    await fireEvent.press(screen.getAllByRole('button', { name: new RegExp(`^Add ${cup.name}`) })[0]);
    expect(drinksOn(readWater(repo), EARLIER).map(d => d.oz)).toEqual([cup.oz]);
    expect(drinksOn(readWater(repo), TODAY)).toEqual([]);
  });

  test('Copy names both days and only adds: nothing already logged moves', async () => {
    const repo = memoryRepository();
    saveFood(repo, BEFORE, BREAKFAST, oats);
    saveFood(repo, BEFORE, LUNCH, rice);
    saveFood(repo, EARLIER, LUNCH, rice);
    saveFood(repo, TODAY, LUNCH, rice);
    const before = entries(repo);
    pickFoodDay(EARLIER);
    await render(<CopySheet repo={repo} />, { wrapper });
    expect(screen.getByText('Copy Sun, Oct 25')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Lunch.*Already logged$/ })).not.toBeChecked();
    expect(screen.queryByText('Logged today')).toBeNull();
    const go = screen.getByTestId('food-copy-go');
    expect(go).toHaveTextContent(/^Copy 1 meal to Mon, Oct 26/);
    await fireEvent.press(go);
    expect(mockToast).toHaveBeenLastCalledWith('Copied breakfast to Mon, Oct 26', expect.anything());
    expect(entries(repo)).toEqual([...before, `${EARLIER} ${BREAKFAST} Synthetic oats`].sort());
  });

  test('Copy with nothing on the day before says which day was empty', async () => {
    pickFoodDay(EARLIER);
    await render(<CopySheet repo={memoryRepository()} />, { wrapper });
    expect(screen.getByText('Nothing logged on Sun, Oct 25')).toBeTruthy();
  });

  test('food details logs on the day it was opened for, with that day\'s next meal', async () => {
    const repo = memoryRepository();
    saveFood(repo, TODAY, BREAKFAST, oats);
    pickFoodDay(EARLIER);
    foodRoutes.item({ food: rice, meal: '', day: EARLIER });
    await render(<ItemSheet repo={repo} />, { wrapper });
    expect(screen.getByTestId('food-item-day')).toHaveTextContent('For Monday, October 26');
    await fireEvent.press(screen.getByTestId('food-item-add'));
    expect(repo.list('food_entries').find(r => r.data.name === 'Synthetic rice')!.data).toMatchObject({ day: EARLIER, meal_id: BREAKFAST });
  });

  test('a shortcut that says today logs today, even with an earlier day picked', async () => {
    const repo = memoryRepository();
    pickFoodDay(EARLIER);
    foodRoutes.item({ food: rice, meal: LUNCH, day: TODAY });
    await render(<ItemSheet repo={repo} />, { wrapper });
    expect(screen.queryByTestId('food-item-day')).toBeNull();
    await fireEvent.press(screen.getByTestId('food-item-add'));
    expect(entries(repo)).toEqual([`${TODAY} ${LUNCH} Synthetic rice`]);
  });

  test('editing a logged food keeps it on its own day', async () => {
    const repo = memoryRepository();
    saveFood(repo, EARLIER, LUNCH, rice);
    const row = repo.list('food_entries')[0];
    // The strip has moved back to today since the entry was opened.
    foodRoutes.item({ food: row.data, meal: LUNCH, day: EARLIER, entryId: row.id });
    await render(<ItemSheet repo={repo} />, { wrapper });
    await fireEvent.press(screen.getByTestId('food-item-add'));
    expect(entries(repo)).toEqual([`${EARLIER} ${LUNCH} Synthetic rice`]);
  });
});
