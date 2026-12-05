import { act, render } from '@testing-library/react-native';
import type { HeroMotion } from '../src/features/home/hero/motion';
import type { Pager } from '../src/features/home/hero/day-pager';

// Counts the frames the map works out on the JS thread (each one hands the UI thread new uniforms), the days' curtains it draws
// into pictures, and what it asks of the day pager.
const mockFrames = { n: 0, days: [] as number[][], ui: [] as string[], shifts: [] as { a: number[]; b: number[]; e: number }[], looks: [] as unknown[], badDay: false, badPicture: false };
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: ({ children }: { children: unknown }) => children ?? null, Picture: () => null, BlendMode: { Plus: 12, SrcOver: 3 },
  createPicture: (draw: (c: unknown) => void) => { if (mockFrames.badPicture && draw.length) throw new Error('picture'); return {}; }, Skia: { XYWHRect: () => ({}) },
}));
jest.mock('../src/features/home/hero/aurora-scene', () => ({
  SPRITE_BOX: 70,
  AuroraScene: class { ok = true; w = 393; h = 300; skyEffect = {}; spriteEffect = {}; shown = [0, 0, 0]; setData() {} setPose() {}
    skyUniforms() { mockFrames.n++; return []; } sprites() { return []; } recordRise() { return {}; } recordDay(v: number[]) { if (mockFrames.badDay) throw new Error('day'); mockFrames.days.push(v); return {}; }
    recordShift(p: { a: number[]; b: number[]; e: number }) { mockFrames.shifts.push(p); return {}; } },
}));
jest.mock('react-native-gesture-handler', () => ({ GestureDetector: ({ children }: { children: unknown }) => children, useTapGesture: () => ({}) }));
jest.mock('react-native-reanimated', () => {
  const { useEffect, useState } = jest.requireActual('react');
  return {
    // runs after every render, as the UI thread would whenever what it reads changes
    useAnimatedReaction: (prep: () => unknown, react: (v: unknown, prev: unknown) => void) => { useEffect(() => { react(prep(), null); }); },
    runOnJS: (f: unknown) => f, runOnUI: (f: { name: string }) => (...a: unknown[]) => { mockFrames.ui.push(f.name); return (f as unknown as (...x: unknown[]) => void)(...a); },
    useSharedValue: (v: unknown) => useState(() => ({ value: v }))[0], useDerivedValue: (f: () => unknown) => ({ value: f() }),
    withSpring: (to: number) => to,
  };
});
import { AuroraCanvas } from '../src/features/home/hero/aurora-canvas-impl';

let kick: () => void = () => {};
const motion = {
  entering: false,
  frame: () => ({ f: { entering: false }, busy: false }), rest: () => {}, setKick: (k: () => void) => { kick = k; }, setWidth: () => {},
  start: () => {}, setDay: () => {}, focus: () => {}, setReduceMotion: () => {}, finishEntrance: () => {}, settle: () => {},
  setShift: (s: unknown) => { mockFrames.looks.push(s); },
} as unknown as HeroMotion;
const week = [0, 1, 2, 3, 4, 5, 6].map(i => [i / 10, 0.5, 0.6] as [number, number, number]), colors = {};
const pager = makePager();
function makePager() { const { restStrip } = jest.requireActual('../src/features/home/hero/day-pager'); return { vc: { value: 0 }, strip: { value: restStrip(6) }, off: { value: 0 }, swap: { value: 1 } } as unknown as Pager; }
const canvas = (paused: boolean, sel = 6, animate = false, onFail = () => {}) => <AuroraCanvas motion={motion} width={393} dpr={3} mode="dark" colors={colors} levels={3} glow={1} values={week[sel]} rest={false}
  sel={sel} week={week} pager={pager} onRest={() => {}} animate={animate} calm focus={0} paused={paused} reduceMotion={false} onTapSky={() => {}} onTouch={() => {}} onFail={onFail} />;
const frame = () => act(async () => { jest.advanceTimersByTime(20); });

beforeEach(() => { jest.useFakeTimers(); mockFrames.n = 0; mockFrames.days = []; mockFrames.ui = []; mockFrames.shifts = []; mockFrames.looks = []; mockFrames.badDay = false; mockFrames.badPicture = false; pager.strip.value = jest.requireActual('../src/features/home/hero/day-pager').restStrip(6); pager.vc.value = 0; });
afterEach(() => { jest.useRealTimers(); });

test('coming back to Home keeps the still map as it was, with no frame to draw', async () => {
  const view = await render(canvas(false));
  await frame();
  const drawn = mockFrames.n;
  expect(drawn).toBeGreaterThan(0);
  await view.rerender(canvas(true));
  await frame();
  await view.rerender(canvas(false));
  await frame();
  expect(mockFrames.n).toBe(drawn);
});

test('a frame asked for while Home was away is drawn when it comes back, and not before', async () => {
  const view = await render(canvas(false));
  await frame();
  const drawn = mockFrames.n;
  await view.rerender(canvas(true));
  await act(async () => { kick(); });
  await frame();
  expect(mockFrames.n).toBe(drawn);
  await view.rerender(canvas(false));
  await frame();
  expect(mockFrames.n).toBe(drawn + 1);
});

test('each day of the week is drawn once, the shown day first and then outward, and only again when its data changes', async () => {
  const view = await render(canvas(false));
  expect(mockFrames.days[0]).toBe(week[6]);
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(mockFrames.days.map(v => week.indexOf(v as [number, number, number]))).toEqual([6, 5, 4, 3, 2, 1, 0]);
  await view.rerender(canvas(false));
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(mockFrames.days).toHaveLength(7);
});

test('a day picked on the week moves the strip one place toward it; without motion it swaps at once', async () => {
  const view = await render(canvas(false));
  await view.rerender(canvas(false, 2, true));
  expect(mockFrames.ui).toEqual(['pagerVisit']);
  expect(pager.strip.value).toMatchObject({ vsel: -1, day: 2 });
  expect(pager.vc.value).toBe(-1);
  await view.rerender(canvas(false, 3, false));
  expect(mockFrames.ui).toEqual(['pagerVisit', 'pagerRest']);
  expect(pager.strip.value).toEqual({ vsel: -1, day: 3, layers: [{ v: -1, day: 3 }] });
});

test('from any day, every day of the week is drawn ahead, nearest first', async () => {
  pager.strip.value = jest.requireActual('../src/features/home/hero/day-pager').restStrip(0);
  await render(canvas(false, 0));
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(mockFrames.days.map(v => week.indexOf(v as [number, number, number]))).toEqual([0, 1, 2, 3, 4, 5, 6]);
});

test('between two days the JS thread draws their blend for where the strip stands, and the limb follows it', async () => {
  const view = await render(canvas(false));
  await frame();
  pager.strip.value = { vsel: -1, day: 5, layers: [{ v: 0, day: 6 }, { v: -1, day: 5 }] };
  pager.vc.value = -0.5;
  await view.rerender(canvas(false));
  await frame();
  expect(mockFrames.shifts).toHaveLength(1);
  expect(mockFrames.shifts[0]).toMatchObject({ a: week[5], b: week[6], e: 0.5 });
  expect(mockFrames.looks.at(-1)).toMatchObject({ values: [0.55, 0.5, 0.6], day: 6 });
  // at a day the day's own picture shows, so no blend is drawn; at rest on one day the limb is its own again
  pager.vc.value = -1;
  await view.rerender(canvas(false));
  await frame();
  expect(mockFrames.shifts).toHaveLength(1);
  pager.strip.value = { vsel: -1, day: 5, layers: [{ v: -1, day: 5 }] };
  await view.rerender(canvas(false));
  await frame();
  expect(mockFrames.looks.at(-1)).toBeNull();
});

// Regression: an error while the map draws used to stop the app (Build 6); now Home switches to another style instead.
test('a day that throws while it is drawn hands Home to another style once, instead of stopping the app', async () => {
  mockFrames.badDay = true;
  const onFail = jest.fn();
  await render(canvas(false, 6, false, onFail));
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(onFail).toHaveBeenCalledTimes(1);
});

test('a frame that throws on the UI thread still returns a picture and hands Home to another style once', async () => {
  const onFail = jest.fn();
  const view = await render(canvas(false, 6, false, onFail));
  await frame();
  mockFrames.badPicture = true;
  await view.rerender(canvas(false, 6, false, onFail));
  await view.rerender(canvas(false, 6, false, onFail));
  expect(onFail).toHaveBeenCalledTimes(1);
});
