import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { MealScreen } from '../src/features/food/meal-screen';
import { saveFood } from '../src/features/food/model';
import { resetFoodDay } from '../src/features/food/selection';
import { addDrink } from '../src/features/food/water';
import { WaterSheet } from '../src/features/food/water-sheet';
import { clock, demoState, type RoutinesState } from '../src/features/routines/model';
import { RoutineDetail, RoutineHistory, RoutinesReorder } from '../src/features/routines/screens';
import { AddItem, NewRoutine } from '../src/features/routines/sheets';
import { createRoutinesStore, refreshNow } from '../src/features/routines/store';
import { DEFAULT_PREFS, SETTINGS_PREFS_KEY, withPref } from '../src/features/settings/prefs';
import { CardioLogSheet } from '../src/features/workout/sheets/cardio';
import { summaryDate } from '../src/features/workout/summary';
import { t } from '../src/i18n/en';
import { memoryRepository } from './workout-repository';

/* Settings, Units, Time: 24-hour. Will, Nov 28: "Fix both". The tiles followed it from then on; Routines, a workout's
 * summary, meal and water times and the cardio start time kept showing AM and PM. */

let mockRepository: ReturnType<typeof memoryRepository>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }), useIsFocused: () => true, useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
}));
jest.mock('expo-haptics', () => ({ selectionAsync: () => Promise.resolve(), impactAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('react-native-reanimated', () => require('./progress-mocks').reanimatedMock());
jest.mock('react-native-gesture-handler', () => require('./progress-mocks').gestureMock());
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));
jest.mock('../src/features/cardio/use-health-workouts', () => ({ useHealthWorkouts: () => null }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const pickClock = (v: '12' | '24') => mockRepository.localSave(SETTINGS_PREFS_KEY, withPref(DEFAULT_PREFS, 'units.clock', v));
const shown = () => JSON.stringify(screen.toJSON());
const AMPM = /\d ?(AM|PM)\b/;
const LUNCH = 'fd000000-0000-4000-8000-000000000001', DAY = '2026-11-22', AT = new Date(2026, 10, 22, 16, 12);
function demoStore() {
  let stored: unknown;
  return createRoutinesStore({ get: () => stored, save: (s: RoutinesState) => { stored = JSON.parse(JSON.stringify(s)); }, seed: () => demoState() });
}

const realNow = clock.now;
beforeEach(() => {
  jest.useFakeTimers({ now: AT });
  clock.now = () => AT; refreshNow();
  mockRepository = memoryRepository(); pickClock('24'); resetFoodDay();
});
afterEach(() => { clock.now = realNow; jest.useRealTimers(); });

describe('24-hour time', () => {
  test.each([
    ['a routine', () => <RoutineDetail store={demoStore()} rid="night" />, 'From 21:30 · Every day · 5 items'],
    ['Edit routines', () => <RoutinesReorder store={demoStore()} />, '05:00 to 11:00'],
    ['History', () => <RoutineHistory store={demoStore()} initial="night" />, '400 mg · 21:30'],
    ['New routine', () => <NewRoutine store={demoStore()} />, '15:00'],
  ])('%s', async (_name, draw, time) => {
    await render(draw(), { wrapper });
    expect(screen.getAllByText(time).length).toBeGreaterThan(0);
    expect(shown()).not.toMatch(AMPM);
  });

  test('Add item says when its routine starts', async () => {
    await render(<AddItem store={demoStore()} routine="night" />, { wrapper });
    // The arc draws once it knows its width.
    await fireEvent(screen.getByLabelText(t('routinesArcLabel')), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 122 } } });
    expect(shown()).toContain('21:30');
    expect(shown()).not.toMatch(AMPM);
  });

  test('a scroll that starts on the arc leaves the time alone; a tap and a sideways drag set it', async () => {
    await render(<AddItem store={demoStore()} routine="night" />, { wrapper });
    const arc = () => screen.getByLabelText(t('routinesArcLabel'));
    const at = (x: number, y: number) => ({ nativeEvent: { locationX: x, locationY: y, pageX: x, pageY: y } });
    await fireEvent(arc(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 122 } } });
    await fireEvent(arc(), 'responderGrant', at(150, 60));
    await fireEvent(arc(), 'responderMove', at(152, 40));
    await fireEvent(arc(), 'responderTerminate', at(152, 40));
    expect(shown()).toContain('21:30');
    expect(shown()).not.toContain('14:00');
    await fireEvent(arc(), 'responderGrant', at(150, 60));
    await fireEvent(arc(), 'responderRelease', at(150, 60));
    expect(shown()).toContain('14:00');
    await fireEvent(arc(), 'responderGrant', at(150, 60));
    await fireEvent(arc(), 'responderMove', at(20, 62));
    await fireEvent(arc(), 'responderRelease', at(20, 62));
    expect(shown()).toContain('05:00');
  });

  test('an open routine changes over when the setting does', async () => {
    pickClock('12');
    await render(<RoutineDetail store={demoStore()} rid="night" />, { wrapper });
    expect(screen.getByText('From 9:30 PM · Every day · 5 items')).toBeTruthy();
    await act(async () => { pickClock('24'); });
    expect(screen.getByText('From 21:30 · Every day · 5 items')).toBeTruthy();
    expect(shown()).not.toMatch(AMPM);
  });

  test('a meal and a drink', async () => {
    saveFood(mockRepository as never, DAY, LUNCH, { name: 'Synthetic rice', energy_kj: 836.8, protein_g: 4, carbs_g: 44, fat_g: 1, amount_g: 150, fiber_g: null, sugar_g: null, sodium_mg: null });
    addDrink(mockRepository as never, DAY, { oz: 8 });
    const meal = await render(<MealScreen repo={mockRepository as never} meal={LUNCH} />, { wrapper });
    expect(screen.getByText('16:12')).toBeTruthy();
    expect(screen.getByLabelText('Time eaten, 16:12')).toBeTruthy();
    await meal.unmount();
    await render(<WaterSheet repo={mockRepository as never} />, { wrapper });
    expect(screen.getByText('16:12')).toBeTruthy();
    expect(shown()).not.toMatch(AMPM);
  });

  test('the cardio start time', async () => {
    await render(<CardioLogSheet at={AT.getTime()} />, { wrapper });
    expect(screen.getByText('16:12')).toBeTruthy();
    expect(shown()).not.toMatch(AMPM);
  });

  test('a workout’s start and end, said once per half of the day on a 12-hour clock', () => {
    const a = AT.getTime(), b = a + 45 * 60_000, morning = new Date(2026, 10, 22, 11, 40).getTime();
    expect(summaryDate(a, b, '24')).toBe('Sun, Nov 22 · 16:12 to 16:57');
    expect(summaryDate(a, b, '12')).toBe('Sun, Nov 22 · 4:12 to 4:57 PM');
    expect(summaryDate(morning, morning + 45 * 60_000, '12')).toBe('Sun, Nov 22 · 11:40 AM to 12:25 PM');
  });
});

// Every time a person reads goes through settings/clock.ts (or a page's own words for it), which takes the setting. A time
// printed straight from the phone's locale ignores it.
test('no screen prints a time without the setting', () => {
  const root = path.join(__dirname, '../src'), found: string[] = [];
  const walk = (dir: string) => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return walk(file);
    if (!/\.tsx?$/.test(e.name)) return;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => { if (/toLocaleTimeString|\bhour: ?['"]|timeStyle/.test(line)) found.push(`${path.relative(root, file)}:${i + 1}`); });
  });
  walk(root);
  // The food day and the AI limit work out a day, nothing shown. The saved-copy label in i18n/en.ts takes the setting itself.
  const allowed = [/^features\/food\/ai\/quota\.ts:/, /^features\/food\/model\.ts:/, /^i18n\/en\.ts:/];
  expect(found.filter(f => !allowed.some(a => a.test(f)))).toEqual([]);
});
