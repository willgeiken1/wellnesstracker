import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Text } from 'react-native';
import * as nativeIntent from '../src/app/+native-intent';
import { NavigationShell } from '../src/app/_layout';
import FoodBarcode from '../src/app/food/barcode';
import FoodCopy from '../src/app/food/copy';
import FoodItem from '../src/app/food/item';
import FoodLog from '../src/app/food/log';
import FoodQuick from '../src/app/food/quick';
import { AuthContext, useAuth } from '../src/auth/provider';
import { ThemeProvider } from '../src/design/theme-provider';
import { closeCart, currentCart } from '../src/features/food/cart';
import { saveFood } from '../src/features/food/model';
import { pickFoodDay, resetFoodDay } from '../src/features/food/selection';
import { memoryRepository } from './workout-repository';
jest.mock('../src/auth/provider', () => ({ useAuth: jest.fn(), AuthContext: require('react').createContext(null) }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('../src/features/shell/toast', () => ({ ...jest.requireActual('../src/features/shell/toast'), showToast: jest.fn() }));

const Linking = jest.requireMock('expo-linking') as { addEventListener: unknown };
/**
 * A link (insight://food/log, from the Shortcuts app say) can arrive while Log food is open for an earlier day. The router
 * then lands on that same sheet, and until Dec 29 it switched to today with yesterday's food still in the tray, so Log saved
 * that food on the wrong day. Real routes, the real link gate and made-up sample foods.
 */
const blank = { fiber_g: null, sugar_g: null, sodium_mg: null };
const oats = { name: 'Synthetic oats', energy_kj: 150 * 4.184, protein_g: 5, carbs_g: 27, fat_g: 3, amount_g: 40, ...blank };
const rice = { ...oats, name: 'Synthetic rice' };
const BREAKFAST = 'fd000000-0000-4000-8000-000000000000', LUNCH = 'fd000000-0000-4000-8000-000000000001', DINNER = 'fd000000-0000-4000-8000-000000000002';
const YESTERDAY = '2026-10-27', TODAY = '2026-10-28';
let repo: ReturnType<typeof memoryRepository>, links: ((e: { url: string }) => void)[] = [];
const routes = {
  'sign-in': () => null, _layout: () => <AuthContext.Provider value={{ repository: repo } as never}><ThemeProvider><NavigationShell access /></ThemeProvider></AuthContext.Provider>,
  '(tabs)/index': () => <Text>Home</Text>, 'food/log': FoodLog, 'food/barcode': FoodBarcode, 'food/quick': FoodQuick, 'food/copy': FoodCopy, 'food/item': FoodItem,
  '+native-intent': nativeIntent,
};
beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 28, 13, 0)); resetFoodDay(); closeCart(); links = [];
  repo = memoryRepository();
  jest.mocked(useAuth).mockReturnValue({ repository: repo, ready: true, demo: true, session: null, pending: 0, syncStatus: 'idle' } as never);
  jest.spyOn(Linking as never, 'addEventListener').mockImplementation(((_: string, cb: (e: { url: string }) => void) => { links.push(cb); return { remove: () => {} }; }) as never);
  saveFood(repo, '2026-10-20', BREAKFAST, oats);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });
const shortcut = async () => { await act(async () => { links.forEach(l => l({ url: 'insight://food/log' })); for (let i = 0; i < 5; i++) await Promise.resolve(); jest.advanceTimersByTime(2000); }); };
const go = async (href: string) => { await act(async () => { router.push(href as '/'); jest.advanceTimersByTime(1000); }); };
const logged = () => repo.list('food_entries').filter(r => r.data.day !== '2026-10-20').map(r => `${r.data.day} ${r.data.meal_id} ${r.data.name}`);

const names = () => (((screen as unknown as { getRouterState(): unknown }).getRouterState() as { routes: { state?: { routes: { name: string }[] } }[] }).routes[0].state?.routes ?? []).map(r => r.name);
const openYesterday = async () => { await act(async () => { pickFoodDay(YESTERDAY); }); await go(`/food/log?meal=${BREAKFAST}`); expect(screen.getByTestId('food-log-day')).toBeTruthy(); };
const add = () => fireEvent.press(screen.getByRole('button', { name: /^Add Synthetic oats/ }));

describe('a link to Log food while Log food is open for an earlier day', () => {
  beforeEach(async () => { await renderRouter(routes as never, { initialUrl: '/' }); await openYesterday(); });

  test('food waiting in the tray keeps its day and meal, and is saved once, there', async () => {
    await add();
    await shortcut();
    expect(names()).toEqual(['(tabs)/index', 'food/log']); // the same sheet, not a new one
    for (const at of ['food-log-day', 'food-log-offer']) expect(within(screen.getByTestId(at)).getByText('For Tuesday, October 27')).toBeTruthy();
    expect(logged()).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Log 1 food to Breakfast, Tuesday, October 27' }));
    expect(logged()).toEqual([`${YESTERDAY} ${BREAKFAST} Synthetic oats`]);
  });

  test('it moves to today only when Move to today is tapped, and keeps the meal', async () => {
    await add();
    expect(screen.queryByRole('button', { name: 'Move to today' })).toBeNull();
    await shortcut();
    await fireEvent.press(screen.getByRole('button', { name: 'Move to today' }));
    for (const at of ['food-log-day', 'food-log-offer']) expect(screen.queryByTestId(at)).toBeNull();
    expect(logged()).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Log 1 food to Breakfast' }));
    expect(logged()).toEqual([`${TODAY} ${BREAKFAST} Synthetic oats`]);
  });

  test('an empty sheet starts over on today, at the next meal of today', async () => {
    await act(async () => { saveFood(repo, TODAY, BREAKFAST, rice); });
    await shortcut();
    expect(screen.queryByTestId('food-log-day')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move to today' })).toBeNull();
    await add();
    await fireEvent.press(screen.getByRole('button', { name: 'Log 1 food to Lunch' }));
    expect(logged()).toEqual([`${TODAY} ${BREAKFAST} Synthetic rice`, `${TODAY} ${LUNCH} Synthetic oats`]);
  });

  test('with another sheet in front it opens a new Log food for today, and the food under it is still there after', async () => {
    await add(); await go('/food/quick');
    await shortcut();
    expect(names()).toEqual(['(tabs)/index', 'food/log', 'food/quick', 'food/log']);
    expect(currentCart()?.items).toEqual([]);
    await act(async () => { router.back(); jest.advanceTimersByTime(1000); });
    await act(async () => { router.back(); jest.advanceTimersByTime(1000); });
    expect(names()).toEqual(['(tabs)/index', 'food/log']);
    await fireEvent.press(screen.getByRole('button', { name: 'Log 1 food to Breakfast, Tuesday, October 27' }));
    expect(logged()).toEqual([`${YESTERDAY} ${BREAKFAST} Synthetic oats`]);
  });
});

test('an empty sheet keeps a meal that was tapped by hand', async () => {
  await renderRouter(routes as never, { initialUrl: '/' }); await openYesterday();
  await fireEvent.press(screen.getByRole('tab', { name: 'Dinner' }));
  await shortcut();
  await add();
  await fireEvent.press(screen.getByRole('button', { name: 'Log 1 food to Dinner' }));
  expect(logged()).toEqual([`${TODAY} ${DINNER} Synthetic oats`]);
});

test('a link with nothing open logs to today', async () => {
  await renderRouter(routes as never, { initialUrl: '/' });
  await act(async () => { pickFoodDay(YESTERDAY); });
  await shortcut();
  expect(names()).toEqual(['(tabs)/index', 'food/log']);
  expect(screen.queryByTestId('food-log-day')).toBeNull();
});
