import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState } from 'react-native';
import type { PropsWithChildren } from 'react';
import { AuthContext } from '../src/auth/provider';
import { FOOD_DAY_AWAY, useFoodOpensOnToday } from '../src/components/floating-tabs';
import { ThemeProvider } from '../src/design/theme-provider';
import { dayView, duringDay, stripDays } from '../src/features/food/day';
import { LogSheet } from '../src/features/food/log-sheet';
import { MealScreen } from '../src/features/food/meal-screen';
import { attributedDay, saveFood } from '../src/features/food/model';
import { NutritionScreen } from '../src/features/food/nutrition-screen';
import { QuickSheet } from '../src/features/food/quick-sheet';
import { SavedSheet } from '../src/features/food/saved-sheet';
import { foodDay, foodToday, logForToday, pickFoodDay, resetFoodDay, useOpenFoodDay } from '../src/features/food/selection';
import { FoodTab } from '../src/features/food/tab';
import { addDrink, drinksOn, readWater } from '../src/features/food/water';
import { WaterSheet } from '../src/features/food/water-sheet';
import { resetTileStores } from '../src/features/tiles';
import { tileEdit } from '../src/features/tiles/store';
import '../src/features/food/tiles';
import { memoryRepository } from './workout-repository';

/**
 * Will, Dec 29: "i cant even tap the previous day, i want to be able to tap the days on the top of my screen and it'll go to
 * that days screen and then i can log things or edit logs for that day, but it should still default to today whenever you
 * open the tab". The tap was saved but the open tab never drew again, and the tests of Nov 27 and Dec 10 picked the day
 * before drawing, so they passed. Everything here taps, or lets the clock run, with Food already on screen.
 */
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: jest.fn(), navigate: jest.fn(), setParams: jest.fn() },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
  useIsFocused: () => true, useLocalSearchParams: () => ({}),
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/features/health/use-health-days', () => ({ useHealthDays: () => null }));
const mockToast = jest.fn();
jest.mock('../src/features/shell/toast', () => ({ showToast: (...a: unknown[]) => mockToast(...a) }));

type Repo = ReturnType<typeof memoryRepository>;
/** Made-up sample foods only. */
const blank = { fiber_g: null, sugar_g: null, sodium_mg: null };
const oats = { name: 'Synthetic oats', energy_kj: 150 * 4.184, protein_g: 5, carbs_g: 27, fat_g: 3, amount_g: 40, ...blank };
const rice = { name: 'Synthetic rice', energy_kj: 200 * 4.184, protein_g: 4, carbs_g: 44, fat_g: 1, amount_g: 150, ...blank };
const BREAKFAST = 'fd000000-0000-4000-8000-000000000000', LUNCH = 'fd000000-0000-4000-8000-000000000001';
const TODAY = '2026-10-28', YESTERDAY = '2026-10-27', TOMORROW = '2026-10-29';
const push = router.push as jest.Mock;
const entries = (repo: Repo) => repo.list('food_entries').map(r => `${r.data.day} ${r.data.name}`).sort();
const toasts = () => mockToast.mock.calls.map(c => c[0] as string);

const wrap = (repo: Repo) => function Wrapper({ children }: PropsWithChildren) {
  return <AuthContext.Provider value={{ repository: repo, pending: 0, syncStatus: 'idle', demo: false } as never}><ThemeProvider>{children}</ThemeProvider></AuthContext.Provider>;
};
const openFood = async (repo: Repo) => render(<FoodTab repo={repo} />, { wrapper: wrap(repo) });
const day = (label: RegExp) => screen.getByRole('button', { name: label });
const at = async (when: Date) => { await act(async () => { jest.setSystemTime(when); jest.advanceTimersByTime(5000); }); };

beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 28, 13, 0));
  mockToast.mockReset(); push.mockReset(); resetTileStores(); tileEdit.end(); resetFoodDay();
});
afterEach(() => { jest.useRealTimers(); resetFoodDay(); });

describe('tapping a day', () => {
  test('shows that day in the open tab, says so, and Back to today returns', async () => {
    const repo = memoryRepository();
    saveFood(repo, YESTERDAY, BREAKFAST, oats); saveFood(repo, TODAY, BREAKFAST, rice);
    await openFood(repo);
    expect(screen.queryByTestId('food-day-bar')).toBeNull();
    expect(screen.getByLabelText(/^200 of [\d,]+ kcal eaten/)).toBeTruthy();

    await fireEvent.press(day(/^Tuesday, October 27/));
    expect(day(/^Tuesday, October 27/).props.accessibilityState.selected).toBe(true);
    expect(day(/^Today, /).props.accessibilityState.selected).toBe(false);
    expect(within(screen.getByTestId('food-day-bar')).getByText('Logging for Tue, Oct 27')).toBeTruthy();
    expect(screen.getByLabelText(/^150 of [\d,]+ kcal eaten/)).toBeTruthy();

    await fireEvent.press(screen.getByText('Back to today'));
    expect(screen.queryByTestId('food-day-bar')).toBeNull();
    expect(screen.getByLabelText(/^200 of [\d,]+ kcal eaten/)).toBeTruthy();
  });

  test('every way to log on the page works on that day, and today keeps what it had', async () => {
    const repo = memoryRepository();
    saveFood(repo, TODAY, BREAKFAST, oats);
    await openFood(repo);
    await fireEvent.press(day(/^Tuesday, October 27/));
    // Nothing is logged that day yet, so its next meal is breakfast although today's is lunch.
    await fireEvent.press(screen.getByLabelText('Log food'));
    expect(push).toHaveBeenLastCalledWith({ pathname: '/food/log', params: { meal: BREAKFAST } });
    await fireEvent.press(screen.getByLabelText('Add food to lunch'));
    expect(push).toHaveBeenLastCalledWith({ pathname: '/food/log', params: { meal: LUNCH } });
    // One tap water on the tile.
    await fireEvent.press(screen.getAllByLabelText(/^Add Glass, /)[0]);
    expect(drinksOn(readWater(repo), YESTERDAY)).toHaveLength(1);
    expect(drinksOn(readWater(repo), TODAY)).toHaveLength(0);
    expect(toasts().at(-1)).toMatch(/ on Tuesday$/);
    expect(screen.queryByText(/logged and closed/)).toBeNull();
    expect(entries(repo)).toEqual([`${TODAY} Synthetic oats`]);
  });

  test('days still to come can\'t be tapped', async () => {
    await openFood(memoryRepository());
    const next = day(/^Thursday, October 29/);
    expect(next.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(next);
    pickFoodDay(TOMORROW);
    expect(foodDay()).toBe(TODAY);
  });

  test('a save that arrives from another phone shows on the day being looked at', async () => {
    const repo = memoryRepository();
    await openFood(repo);
    await fireEvent.press(day(/^Tuesday, October 27/));
    await act(async () => { saveFood(repo, YESTERDAY, LUNCH, rice); });
    expect(screen.getByLabelText(/^200 of [\d,]+ kcal eaten/)).toBeTruthy();
    expect(screen.getByTestId('food-day-bar')).toBeTruthy();
  });
});

describe('Food opens on today', () => {
  function Tabs({ route }: { route: string }) { useFoodOpensOnToday(route); return null; }
  test('after another tab was in front, and not when a tile elsewhere opens a day in Food', async () => {
    const view = await render(<Tabs route="food" />);
    pickFoodDay(YESTERDAY);
    await view.rerender(<Tabs route="index" />);
    expect(foodDay()).toBe(TODAY);
    pickFoodDay(YESTERDAY); // This week on Home, a tapped column
    await view.rerender(<Tabs route="food" />);
    expect(foodDay()).toBe(YESTERDAY);
  });

  test('when the app comes back after half an hour, not after a quick look elsewhere', async () => {
    let change: (s: string) => void = () => {};
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, l) => { change = l as never; return { remove: () => {} } as never; });
    await render(<Tabs route="food" />);
    spy.mockRestore();
    pickFoodDay(YESTERDAY);
    change('background'); jest.setSystemTime(Date.now() + FOOD_DAY_AWAY - 60_000); change('active');
    expect(foodDay()).toBe(YESTERDAY);
    change('background'); jest.setSystemTime(Date.now() + FOOD_DAY_AWAY); change('active');
    expect(foodDay()).toBe(TODAY);
  });
});

describe('the clock', () => {
  test('at 4 AM an open tab moves on to the new day, from today and from an earlier day, and no log moves', async () => {
    jest.setSystemTime(new Date(2026, 9, 29, 3, 58));
    const repo = memoryRepository();
    saveFood(repo, TODAY, BREAKFAST, oats);
    await openFood(repo);
    expect(day(/^Today, Wednesday, October 28/)).toBeTruthy();
    await at(new Date(2026, 9, 29, 4, 0, 1));
    expect(day(/^Today, Thursday, October 29/).props.accessibilityState.selected).toBe(true);

    await fireEvent.press(day(/^Wednesday, October 28/));
    expect(screen.getByTestId('food-day-bar')).toBeTruthy();
    await at(new Date(2026, 9, 30, 4, 0, 1));
    expect(day(/^Today, Friday, October 30/).props.accessibilityState.selected).toBe(true);
    expect(screen.queryByTestId('food-day-bar')).toBeNull();
    expect(entries(repo)).toEqual([`${TODAY} Synthetic oats`]);
  });

  test('a sheet open across 4 AM logs on the day it was opened for, and says which', async () => {
    jest.setSystemTime(new Date(2026, 9, 29, 3, 58));
    const repo = memoryRepository();
    await render(<QuickSheet repo={repo} />, { wrapper: wrap(repo) });
    expect(screen.queryByTestId('food-quick-day')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('food-quick-kcal'), '120');
    await at(new Date(2026, 9, 29, 4, 0, 1));
    expect(within(screen.getByTestId('food-quick-day')).getByText('For Wednesday, October 28')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('food-quick-add'));
    expect(entries(repo)).toEqual([`${TODAY} Quick add`]);
    expect(toasts().at(-1)).toContain('Wednesday’s breakfast');
  });

  test('a new time zone moves today and lets the pick go, and never leaves Food on a day to come', () => {
    let zone = 'America/Chicago';
    const Real = Intl.DateTimeFormat, offset = jest.spyOn(Date.prototype, 'getTimezoneOffset');
    const formats = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(((l?: string, o?: Intl.DateTimeFormatOptions) => new Real(l, { timeZone: zone, ...o })) as never);
    const fly = (to: string, minutes: number) => { zone = to; offset.mockReturnValue(minutes); };
    try {
      jest.setSystemTime(new Date('2026-10-28T20:00:00Z'));
      fly('Asia/Tokyo', -540); // 5 AM on the 29th
      expect(foodToday()).toBe(TOMORROW);
      pickFoodDay(TODAY); expect(foodDay()).toBe(TODAY);
      fly('America/Chicago', 300); // 3 PM on the 28th
      expect(foodToday()).toBe(attributedDay(new Date(), 'America/Chicago'));
      expect(foodDay()).toBe(TODAY);
      pickFoodDay(YESTERDAY); expect(foodDay()).toBe(YESTERDAY);
      fly('Asia/Tokyo', -540);
      expect(foodDay()).toBe(TOMORROW);
    } finally { formats.mockRestore(); offset.mockRestore(); }
  });
});

describe('sheets and screens keep the day they opened on', () => {
  let seen = '';
  function Probe() { seen = useOpenFoodDay().day; return null; }

  test('a sheet opened from a meal of an earlier day is for that day, even once the strip is back on today', async () => {
    const repo = memoryRepository(), wrapper = wrap(repo);
    saveFood(repo, YESTERDAY, LUNCH, rice);
    pickFoodDay(YESTERDAY);
    const meal = await render(<MealScreen repo={repo} meal={LUNCH} />, { wrapper });
    await act(async () => { pickFoodDay(null); });
    expect(screen.getByText('Tue, Oct 27')).toBeTruthy();
    const sheet = await render(<Probe />);
    expect(seen).toBe(YESTERDAY);
    await sheet.unmount(); await meal.unmount();
    await render(<Probe />);
    expect(seen).toBe(TODAY);
  });

  test('logging from Home or a shortcut is for today, whatever Food has open', async () => {
    pickFoodDay(YESTERDAY);
    const under = await render(<Probe />);
    logForToday();
    const sheet = await render(<Probe />);
    expect(seen).toBe(TODAY);
    // One opened from it stays with it.
    await render(<Probe />);
    expect(seen).toBe(TODAY);
    await sheet.unmount(); await under.unmount();
  });

  test('a Log food shortcut moves the Log food sheet that is already open to today, and later sheets keep their day', async () => {
    const repo = memoryRepository(), wrapper = wrap(repo);
    pickFoodDay(YESTERDAY);
    const under = await render(<Probe />);
    const log = await render(<LogSheet repo={repo} />, { wrapper });
    expect(screen.getByTestId('food-log-day')).toBeTruthy();
    await act(async () => { logForToday(); });
    expect(screen.queryByTestId('food-log-day')).toBeNull();
    await render(<Probe />); // opened from the sheet, now for today
    expect(seen).toBe(TODAY);
    await screen.unmount(); await log.unmount();
    const next = await render(<Probe />); // opened from the screen under it, still on its own day
    expect(seen).toBe(YESTERDAY);
    await next.unmount(); await under.unmount();
  });

  test.each([
    ['Log food', 'food-log-day', (r: Repo) => <LogSheet repo={r} />], ['Quick add', 'food-quick-day', (r: Repo) => <QuickSheet repo={r} />],
    ['Saved meals', 'food-saved-day', (r: Repo) => <SavedSheet repo={r} />], ['Water', 'food-water-day', (r: Repo) => <WaterSheet repo={r} />],
  ])('%s says which earlier day it is for, and nothing for today', async (_name, id, sheet) => {
    const repo = memoryRepository(), wrapper = wrap(repo);
    const now = await render(sheet(repo), { wrapper });
    expect(screen.queryByTestId(id)).toBeNull();
    await now.unmount();
    pickFoodDay(YESTERDAY);
    await render(sheet(repo), { wrapper });
    expect(within(screen.getByTestId(id)).getByText('For Tuesday, October 27')).toBeTruthy();
  });

  test('Nutrition names the day and its week', async () => {
    const repo = memoryRepository();
    pickFoodDay('2026-10-24');
    await render(<NutritionScreen repo={repo} />, { wrapper: wrap(repo) });
    expect(screen.getAllByText('Sat, Oct 24').length).toBeGreaterThan(0);
    expect(screen.getByText('Last week')).toBeTruthy();
    expect(screen.queryByText('Today')).toBeNull();
  });
});

describe('food added later for an earlier day', () => {
  test('has no clock time, because the time it was typed in is not when it was eaten', async () => {
    const repo = memoryRepository();
    saveFood(repo, YESTERDAY, LUNCH, rice); addDrink(repo, YESTERDAY, { oz: 8 }); addDrink(repo, TODAY, { oz: 8 });
    const v = dayView(repo, YESTERDAY, { today: TODAY });
    expect(v.logged).toBe(1);
    expect(v.meals.map(m => m.time)).toEqual([null, null, null, null]);
    pickFoodDay(YESTERDAY);
    const past = await render(<WaterSheet repo={repo} />, { wrapper: wrap(repo) });
    expect(screen.queryByText('1:00 PM')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Remove Other amount'));
    expect(drinksOn(readWater(repo), YESTERDAY)).toHaveLength(0);
    expect(drinksOn(readWater(repo), TODAY)).toHaveLength(1);
    await past.unmount(); pickFoodDay(null);
    await render(<WaterSheet repo={repo} />, { wrapper: wrap(repo) });
    expect(screen.getByText('1:00 PM')).toBeTruthy();
  });

  test('a food day runs from 4 AM to 4 AM', () => {
    expect(duringDay(new Date(2026, 9, 29, 3, 59).getTime(), TODAY)).toBe(true);
    expect(duringDay(new Date(2026, 9, 29, 4, 0).getTime(), TODAY)).toBe(false);
    expect(duringDay(new Date(2026, 9, 28, 3, 59).getTime(), TODAY)).toBe(false);
    expect(stripDays(TODAY).filter(d => d.future).every(d => d.day > TODAY)).toBe(true);
  });
});
