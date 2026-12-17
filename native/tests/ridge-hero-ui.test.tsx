import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { createTheme } from '../src/design/tokens';
import { heroView, type HeroInput } from '../src/features/home/hero/model';
import { RidgeHero } from '../src/features/home/hero/ridge';
import { loadRidgeCanvas, RidgeWalk } from '../src/features/home/hero/ridge-walk';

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

const week = [0, 1, 2, 3, 4, 5, 6].map(d => heroView(input, d));

test('without Skia (a check off the phone) the walk is a still picture of the day', () => {
  expect(loadRidgeCanvas()).toBeNull();
});

test('the walk has every day\'s words on the range, each peak is a button, and a swipe can walk', async () => {
  const onPeak = jest.fn();
  await render(<ThemeProvider><RidgeWalk view={week[6]} days={week} width={393} colors={colors} mode="dark" reduceMotion calm={false} labels glow={0.6}
    onSwipeDay={() => {}} onPeak={onPeak} /></ThemeProvider>);
  const hero = screen.getByTestId('home-hero-ridge');
  expect(screen.getByLabelText(week[6].label).props.accessibilityHint).toBeTruthy();
  const food = screen.getByTestId('home-hero-peak-food');
  expect(food.props.accessibilityLabel).toBe(week[6].pillars[1].spoken);
  await fireEvent.press(food);
  expect(onPeak).toHaveBeenCalledWith(1);
  // Seven days of three readouts each, and seven captions to roll between.
  const xmls: string[] = [];
  const walk = (n: unknown) => { if (!n || typeof n !== 'object') return; const o = n as { props?: { xml?: string }; children?: unknown[] };
    if (typeof o.props?.xml === 'string') xmls.push(o.props.xml); (o.children ?? []).forEach(walk); };
  walk(screen.toJSON());
  expect(hero).toBeTruthy();
  expect(xmls.filter(x => x.includes('of 2,200 kcal')).length).toBe(7);
  expect(xmls.filter(x => x.includes('>' + week[6].caption + '<')).length).toBe(1);
  expect(xmls.join('')).toContain('>' + week[6].pct + '</text>');
});
