import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { router } from 'expo-router';
import { ThemeProvider } from '../src/design/theme-provider';
import { addMany, addSaved, quickAdd } from '../src/features/food/actions';
import { QuickSheet } from '../src/features/food/quick-sheet';
import { memoryRepository } from './workout-repository';

jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: jest.fn(), navigate: jest.fn() },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
const mockToast = jest.fn();
jest.mock('../src/features/shell/toast', () => ({ showToast: (...a: unknown[]) => mockToast(...a) }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
/** Made-up sample foods only. */
const blank = { fiber_g: null, sugar_g: null, sodium_mg: null };
const rice = { name: 'Synthetic rice', energy_kj: 200 * 4.184, protein_g: 4, carbs_g: 44, fat_g: 1, amount_g: 150, ...blank };
const beans = { name: 'Synthetic beans', energy_kj: 120 * 4.184, protein_g: 8, carbs_g: 20, fat_g: 0.5, amount_g: 100, ...blank };
const LUNCH = 'fd000000-0000-4000-8000-000000000001';
const DAY = '2026-10-28';
const FAILED = 'Nothing was logged. Try again.';

/** A repository whose writes fail, as a full disk or a storage error would. */
const failingRepo = () => { const repo = memoryRepository(); repo.atomic = () => { throw new Error('storage failed'); }; return repo; };

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 28, 13, 0)); mockToast.mockReset(); (router.back as jest.Mock).mockClear(); });
afterEach(() => jest.useRealTimers());

describe('a food add whose write fails', () => {
  test('logs nothing, says so, and reports it so the sheet can stay open', () => {
    const repo = failingRepo();
    expect(quickAdd(repo, DAY, LUNCH, rice, 2)).toBe(false);
    expect(addMany(repo, DAY, LUNCH, [{ food: rice, servings: 1 }, { food: beans, servings: 2 }])).toBe(false);
    expect(addSaved(repo, DAY, LUNCH, { name: 'Synthetic bowl', foods: [rice, beans] })).toBe(false);
    expect(repo.list('food_entries')).toEqual([]);
    expect(mockToast.mock.calls.map(c => c[0])).toEqual([FAILED, FAILED, FAILED]);
  });

  test('a food that was logged is never logged again because only its message failed', () => {
    const repo = memoryRepository();
    mockToast.mockImplementation(() => { throw new Error('toast failed'); });
    expect(quickAdd(repo, DAY, LUNCH, rice)).toBe(true);
    expect(addMany(repo, DAY, LUNCH, [{ food: rice, servings: 1 }, { food: beans, servings: 1 }])).toBe(true);
    expect(addSaved(repo, DAY, LUNCH, { name: 'Synthetic bowl', foods: [beans] })).toBe(true);
    expect(repo.list('food_entries')).toHaveLength(4);
  });

  test('Quick add keeps its sheet open with what was typed, then logs on the retry', async () => {
    const repo = memoryRepository(), save = repo.atomic;
    repo.atomic = () => { throw new Error('storage failed'); };
    await render(<QuickSheet repo={repo} meal={LUNCH} />, { wrapper });
    await fireEvent.changeText(screen.getByTestId('food-quick-kcal'), '250');
    const add = () => fireEvent.press(screen.getAllByRole('button', { name: /^Add/ }).at(-1)!);
    await add();
    expect(router.back).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(FAILED, expect.anything());
    expect(screen.getByTestId('food-quick-kcal').props.value).toBe('250');
    repo.atomic = save;
    await add();
    expect(repo.list('food_entries')).toHaveLength(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});
