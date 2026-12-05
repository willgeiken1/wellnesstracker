import { act, render } from '@testing-library/react-native';
import { createTheme } from '../src/design/tokens';
import { ridgeColors } from '../src/features/home/hero/ridge-scene';

// Skia stubbed: counts the paths worked out from outlines (the slow part, on the JS thread) and the blends a walk frame asks for,
// and keeps the UI thread's picture function so a frame can be drawn at any point of a walk.
const mockSkia = { parsed: 0, blends: [] as number[], draws: 0, pictures: [] as (() => unknown)[], badOutline: false, badDraw: false };
jest.mock('@shopify/react-native-skia', () => {
  const path = () => ({});
  const builder = () => { const b = { lineTo: () => b, close: () => b, build: path }; return b; };
  const paint = () => new Proxy({}, { get: () => () => {} });
  const canvas = new Proxy({}, { get: (_, k) => () => { if (k === 'drawPath') { if (mockSkia.badDraw) throw new Error('draw'); mockSkia.draws++; } } });
  return {
    Canvas: ({ children }: { children: unknown }) => children ?? null, Picture: () => null,
    BlendMode: { DstIn: 6 }, BlurStyle: { Normal: 0 }, PaintStyle: { Stroke: 1 }, StrokeCap: { Round: 1 }, StrokeJoin: { Round: 1 }, TileMode: { Repeat: 1, Clamp: 0 },
    vec: (x: number, y: number) => ({ x, y }),
    createPicture: (f: (c: unknown) => void) => { f(canvas); return {}; },
    Skia: {
      Color: () => Float32Array.of(0.5, 0.5, 0.5, 1), XYWHRect: () => ({}), Paint: paint,
      Path: { MakeFromSVGString: () => { mockSkia.parsed++; return mockSkia.badOutline ? null : path(); }, Interpolate: (_a: unknown, _b: unknown, w: number) => { mockSkia.blends.push(w); return path(); }, Trim: path },
      PathBuilder: { MakeFromPath: builder },
      Shader: { MakeLinearGradient: () => ({}), MakeBlend: () => ({}) },
      MaskFilter: { MakeBlur: () => ({}) }, PathEffect: { MakeDash: () => ({}) },
    },
  };
});
jest.mock('react-native-reanimated', () => {
  const { useState } = jest.requireActual('react');
  return {
    useSharedValue: (v: unknown) => useState(() => ({ value: v }))[0],
    useDerivedValue: (f: () => unknown) => { mockSkia.pictures.push(f); return { value: null }; },
    runOnJS: (f: (...a: unknown[]) => unknown) => f,
  };
});
import { RidgeCanvas } from '../src/features/home/hero/ridge-canvas-impl';

const K = ridgeColors(createTheme('dark') as unknown as Record<string, string>, 'dark');
const days = Array.from({ length: 7 }, (_, d) => ({ v: [0.3 + d * 0.08, 0.62, 1], met: [0, 0, 1], rest: [false, false, false] }));

beforeEach(() => {
  jest.useFakeTimers(); mockSkia.parsed = 0; mockSkia.blends = []; mockSkia.draws = 0; mockSkia.pictures = [];
  mockSkia.badOutline = false; mockSkia.badDraw = false;
});
afterEach(() => { jest.useRealTimers(); });

test('a walk only moves and blends the range: no frame works out an outline, and every day is ready soon after it shows', async () => {
  const cam = { value: 6 }, f = { value: [1, 1, 1] }, ta = { value: 1 };
  await render(<RidgeCanvas width={393} height={352} K={K} detail={1} glow={0.6} days={days} sel={6} cam={cam as never} f={f as never} ta={ta as never} live={null} />);
  await act(async () => { jest.advanceTimersByTime(2000); });
  const parsed = mockSkia.parsed, frame = mockSkia.pictures[mockSkia.pictures.length - 1];
  // The front ridge, and four far ranges with no day and each of the seven days.
  expect(parsed).toBe(1 + 4 * 8);
  for (const at of [6, 5.75, 5.5, 4.2, 6.3, -0.2]) {
    cam.value = at; mockSkia.blends = []; mockSkia.draws = 0;
    frame();
    expect(mockSkia.parsed).toBe(parsed);
    expect(mockSkia.draws).toBeGreaterThan(8);
    // On a day the range is that day's own; between two it blends them by how near each is.
    if (Number.isInteger(at)) expect(mockSkia.blends).toEqual([]);
    else expect(mockSkia.blends).toEqual(new Array(4).fill(1 - (at - Math.floor(at))));
  }
});

test('the opening build and a quick log follow the day\'s values; the same values reuse the outlines', async () => {
  const cam = { value: 6 }, f = { value: [1, 1, 1] }, ta = { value: 1 };
  const el = (live: { v: number[]; met: number[]; r: number } | null) => <RidgeCanvas width={393} height={352} K={K} detail={1} glow={0.6} days={days} sel={6}
    cam={cam as never} f={f as never} ta={ta as never} live={live} />;
  const view = await render(el({ v: [0.1, 0.2, 0.3], met: [0, 0, 0], r: 0.2 }));
  const after = mockSkia.parsed;
  await view.rerender(el({ v: [0.1, 0.2, 0.3], met: [0, 0, 0], r: 0.5 }));
  expect(mockSkia.parsed).toBe(after);
  await view.rerender(el({ v: [0.2, 0.3, 0.4], met: [0, 0, 0], r: 0.6 }));
  expect(mockSkia.parsed).toBe(after + 5);
});

test('an outline Skia can\'t read is reported once instead of stopping the app', async () => {
  const cam = { value: 6 }, f = { value: [1, 1, 1] }, ta = { value: 1 }, onFail = jest.fn();
  mockSkia.badOutline = true;
  // Before, the null path went on to the path builder unchecked, and an error there had nowhere to go but the app.
  await render(<RidgeCanvas width={393} height={352} K={K} detail={1} glow={0.6} days={days} sel={6} cam={cam as never} f={f as never} ta={ta as never}
    live={{ v: [0.1, 0.2, 0.3], met: [0, 0, 0], r: 0.2 }} onFail={onFail} />);
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(onFail).toHaveBeenCalledTimes(1);
});

test('a frame that can\'t be drawn shows nothing and is reported, and the UI thread carries on', async () => {
  const cam = { value: 6 }, f = { value: [1, 1, 1] }, ta = { value: 1 }, onFail = jest.fn();
  await render(<RidgeCanvas width={393} height={352} K={K} detail={1} glow={0.6} days={days} sel={6} cam={cam as never} f={f as never} ta={ta as never} live={null} onFail={onFail} />);
  await act(async () => { jest.advanceTimersByTime(2000); });
  const frame = mockSkia.pictures[mockSkia.pictures.length - 1];
  mockSkia.badDraw = true;
  expect(() => frame()).not.toThrow();
  expect(frame()).toBeTruthy();
  expect(onFail).toHaveBeenCalledTimes(1);
});
