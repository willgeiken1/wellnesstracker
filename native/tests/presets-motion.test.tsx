import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import Svg from 'react-native-svg';
import { ThemeProvider } from '../src/design/theme-provider';
import { DEFAULT_APPEARANCE, formatAppearance, parseAppearance, PRESET_IDS, PRESETS, presetOf } from '../src/design/looks';
import { arcPath, RingArc, sweptArcProps } from '../src/components/ring-arc';
import { sweepAt, sweepDuration, sweepEase } from '../src/components/use-sweep';
import { CalorieRing } from '../src/features/food/ring';
import type { Repository } from '../src/data/repository';
import type { Row } from '../src/data/rows';
import { syntheticRow } from '../fixtures/sync';

function settingsRepository(accent?: string) {
  let saved: Row[] = accent ? [{ ...syntheticRow('settings'), data: { accent } }] : [];
  const listeners = new Set<() => void>();
  return {
    list: () => saved,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    save: (_table: unknown, data: Row['data']) => { saved = [{ ...syntheticRow('settings'), data }]; listeners.forEach(l => l()); return saved[0]; },
  } as unknown as Repository;
}
const savedAccent = (repository: Repository) => repository.list('settings')[0]?.data.accent;
const reduceMotion = (on: boolean) => jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
// Made-up day: 1,400 of 2,000 kcal.
const total = { energy_kj: 1400 * 4.184, protein_g: 90, carbs_g: 150, fat_g: 40 } as never;
const target = { energy_kj: 2000 * 4.184, protein_g: 150, carbs_g: 220, fat_g: 70 } as never;
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

describe('saved motion and strength', () => {
  test('older saved text reads with calm motion at medium strength', () => {
    for (const saved of ['goldenHour', 'dusk', 'orchidEvening;ring=liquid']) expect(parseAppearance(saved)).toMatchObject({ motion: 'calm', intensity: 2 });
  });
  test('round-trips and writes only what differs from the default', () => {
    expect(formatAppearance({ ...DEFAULT_APPEARANCE, motion: 'lively', intensity: 3 })).toBe('orchidEvening;motion=lively;strength=3');
    expect(parseAppearance('orchidEvening;ring=glass;motion=basic;strength=1')).toEqual({ ...DEFAULT_APPEARANCE, ring: 'glass', motion: 'basic', intensity: 1 });
  });
  test('an unknown motion or strength falls back alone', () => {
    expect(parseAppearance('goldenHour;ring=liquid;motion=wild;strength=9')).toEqual({ ...DEFAULT_APPEARANCE, palette: 'goldenHour', ring: 'liquid' });
    expect(parseAppearance('goldenHour;strength=__proto__;motion=constructor')).toMatchObject({ motion: 'calm', intensity: 2 });
  });
});

describe('presets', () => {
  test('each preset is recognised from the looks it sets, and a mix of two is none of them', () => {
    for (const id of PRESET_IDS) expect(presetOf(PRESETS[id])).toBe(id);
    expect(presetOf({ ...DEFAULT_APPEARANCE, ring: 'liquid', motion: 'calm' })).toBeNull();
    expect(presetOf(DEFAULT_APPEARANCE)).toBe('calm');
  });
});

describe('the sweep', () => {
  test('with motion off the ring is at its value at every moment', () => {
    for (const k of [0, 0.3, 1]) expect(sweepAt(0, 0.7, k, 'basic', 2)).toBe(0.7);
    expect(sweepDuration('basic', 3)).toBe(0);
  });
  test('calm rises steadily and stops on the value', () => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map(k => sweepAt(0.2, 0.8, k, 'calm', 2));
    expect(steps[0]).toBeCloseTo(0.2);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(steps.at(-1)).toBe(0.8);
    expect(Math.max(...steps)).toBe(0.8);
  });
  test('lively runs a little past the value, further at full strength, then settles on it', () => {
    const peak = (strength: 1 | 2 | 3) => Math.max(...Array.from({ length: 101 }, (_, i) => sweepAt(0, 0.5, i / 100, 'lively', strength)));
    expect(peak(1)).toBeGreaterThan(0.5);
    expect(peak(3)).toBeGreaterThan(peak(1));
    expect(peak(3)).toBeLessThan(0.6);
    expect(sweepAt(0, 0.5, 1, 'lively', 3)).toBe(0.5);
    expect(sweepAt(0, 0.5, 0, 'lively', 3)).toBeCloseTo(0);
  });
  test('a liquid ring that appears with motion on starts empty and ends on its value', async () => {
    jest.useFakeTimers();
    const ring = (progress: number) => <Svg><RingArc look="liquid" cx={50} cy={50} r={40} width={12} progress={progress} color="#112233" track="#000000" ink="#FFFFFF" dark motion="calm" /></Svg>;
    const paths = () => JSON.stringify(screen.toJSON());
    const view = await render(ring(0.5));
    expect(paths()).not.toContain(arcPath(50, 50, 40, 0.5));
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(paths()).toContain(arcPath(50, 50, 40, 0.5));
    await view.rerender(ring(0.9));
    expect(paths()).not.toContain(arcPath(50, 50, 40, 0.9));
    await act(async () => { jest.advanceTimersByTime(700); });
    expect(paths()).toContain(arcPath(50, 50, 40, 0.9));
    jest.useRealTimers();
  });
  test('contour and glass sweep on the UI thread along the same curve', () => {
    for (const motion of ['calm', 'lively'] as const) for (const strength of [1, 2, 3] as const) {
      const ease = sweepEase(motion, strength);
      for (const k of [0, 0.2, 0.5, 0.8, 1]) expect(0.2 + 0.6 * ease(k)).toBeCloseTo(sweepAt(0.2, 0.8, k, motion, strength), 10);
    }
  });
  test('a swept arc is hidden while empty and draws its value once it has one', () => {
    expect(sweptArcProps(50, 50, 40, 0).opacity).toBe(0);
    expect(sweptArcProps(50, 50, 40, 0.5)).toEqual({ d: arcPath(50, 50, 40, 0.5), opacity: 1 });
    expect(sweptArcProps(50, 50, 40, 1.2, 0.85).d).toBe(arcPath(50, 50, 40, 0.85));
  });
  test('with motion on, a contour ring draws its arc and both echoes as swept arcs; with it off, as still ones', async () => {
    const ring = (motion: 'calm' | 'basic') => <Svg><RingArc look="contour" cx={50} cy={50} r={40} width={12} progress={0.5} color="#112233" track="#000000" ink="#FFFFFF" dark motion={motion} /></Svg>;
    const view = await render(ring('calm'));
    expect(screen.queryAllByTestId('ring-arc-swept')).toHaveLength(3);
    await view.rerender(ring('basic'));
    expect(screen.queryAllByTestId('ring-arc-swept')).toHaveLength(0);
    expect(JSON.stringify(screen.toJSON())).toContain(arcPath(50, 50, 40, 0.5));
  });
});

describe('Reduce Motion', () => {
  const food = (accent: string) => <ThemeProvider repository={settingsRepository(accent)}><CalorieRing total={total} target={target} /></ThemeProvider>;
  test('with it on, a lively liquid ring is drawn still and at its value, and the saved choice is kept', async () => {
    reduceMotion(true);
    const repository = settingsRepository('orchidEvening;ring=liquid;motion=lively');
    await render(<ThemeProvider repository={repository}><CalorieRing total={total} target={target} /></ThemeProvider>);
    expect(screen.queryAllByTestId('ring-drop-pulsing')).toHaveLength(0);
    expect(JSON.stringify(screen.toJSON())).toContain(arcPath(100, 100, 88, 0.7));
    // The saved choice is kept, so it comes back when Reduce Motion is turned off.
    expect(savedAccent(repository)).toBe('orchidEvening;ring=liquid;motion=lively');
  });
  test('with it off, the same ring has a breathing drop', async () => {
    reduceMotion(false);
    const view = await render(food('orchidEvening;ring=liquid;motion=lively'));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
    expect(screen.queryAllByTestId('ring-drop-pulsing').length).toBeGreaterThan(0);
    view.unmount();
  });
  test('calm motion never adds the breathing drop', async () => {
    reduceMotion(false);
    await render(food('orchidEvening;ring=liquid'));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 900)); });
    expect(screen.queryAllByTestId('ring-drop-pulsing')).toHaveLength(0);
    expect(screen.queryAllByTestId('ring-drop').length).toBeGreaterThan(0);
  });
});

// Appearance has no tab bar, keypad or choice-button pickers any more (the redesign dropped them); saved text still reads.
describe('tab bar and keypad looks', () => {
  test('both read back on their own, and older saved text gets the standard bar and plain keys', () => {
    expect(parseAppearance('goldenHour;ring=liquid')).toMatchObject({ bar: 'standard', keypad: 'plain' });
    expect(parseAppearance('goldenHour;bar=mirror;keypad=chrome')).toMatchObject({ bar: 'standard', keypad: 'plain' });
    expect(formatAppearance({ ...DEFAULT_APPEARANCE, bar: 'glass' })).toBe('orchidEvening;bar=glass');
    expect(parseAppearance('orchidEvening;bar=glass')).toMatchObject({ bar: 'glass', keypad: 'plain' });
    expect(parseAppearance('goldenHour;bar=floating').bar).toBe('floating');
  });
  test('choice buttons read back as Pills, and older saved text stays Standard', () => {
    expect(parseAppearance('goldenHour;bar=floating').selector).toBe('standard');
    expect(parseAppearance('goldenHour;selector=chips').selector).toBe('standard');
    expect(parseAppearance(formatAppearance({ ...DEFAULT_APPEARANCE, palette: 'berryMeadow', selector: 'pills' }))).toMatchObject({ palette: 'berryMeadow', selector: 'pills' });
  });
  test('a glass ring with a standard bar is your own mix', () => {
    expect(presetOf({ ...PRESETS.glass, bar: 'standard' })).toBeNull();
  });
});
