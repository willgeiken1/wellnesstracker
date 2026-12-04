import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { createTheme } from '../src/design/tokens';
import { heroView, type HeroInput } from '../src/features/home/hero/model';
import { RidgeHero } from '../src/features/home/hero/ridge';

const NOW = new Date(2026, 10, 22, 14, 0);
const full = { trainMin: 45, kcal: 2000, sleepMin: 450 };
const input: HeroInput = { now: NOW, days: [...Array.from({ length: 6 }, () => full), { trainMin: 24, kcal: 1364, sleepMin: 413 }],
  goals: { kcal: 2200, trainMin: 60, sleepMin: 480 }, energy: 'kcal', hide: false };
const colors = createTheme('dark') as unknown as Record<string, string>;
const view = heroView(input, 6);

test('the range reads out the day, and each peak is a button that says which one was tapped', async () => {
  const onPeak = jest.fn();
  await render(<ThemeProvider><RidgeHero view={view} width={393} colors={colors} mode="dark" reduceMotion calm={false} labels glow={0.6}
    onPeak={onPeak} /></ThemeProvider>);
  expect(screen.getByTestId('home-hero-ridge')).toBeTruthy();
  expect(screen.getByLabelText(view.label)).toBeTruthy();
  const food = screen.getByTestId('home-hero-peak-food');
  expect(food.props.accessibilityLabel).toBe(view.pillars[1].spoken);
  await fireEvent.press(food);
  expect(onPeak).toHaveBeenCalledWith(1);
});

test('with labels off there are no peak buttons', async () => {
  await render(<ThemeProvider><RidgeHero view={view} width={393} colors={colors} mode="dark" reduceMotion calm={false} labels={false} glow={0.6} /></ThemeProvider>);
  expect(screen.queryByTestId('home-hero-peak-food')).toBeNull();
});
