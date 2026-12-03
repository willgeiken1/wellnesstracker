import { act, render } from '@testing-library/react-native';
import type { HeroMotion } from '../src/features/home/hero/motion';

// Counts the frames the map draws: each one records a picture.
const mockFrames = { n: 0 };
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: ({ children }: { children: unknown }) => children ?? null, Picture: () => null,
  Skia: { XYWHRect: () => ({}), PictureRecorder: () => { mockFrames.n++; return { beginRecording: () => ({}), finishRecordingAsPicture: () => ({}) }; } },
}));
jest.mock('../src/features/home/hero/aurora-scene', () => ({
  AuroraScene: class { ok = true; w = 393; h = 300; setData() {} settle() {} draw() {} },
}));
jest.mock('react-native-gesture-handler', () => ({ GestureDetector: ({ children }: { children: unknown }) => children, useTapGesture: () => ({}) }));
jest.mock('react-native-reanimated', () => ({ runOnJS: (f: unknown) => f }));
import { AuroraCanvas } from '../src/features/home/hero/aurora-canvas-impl';

let kick: () => void = () => {};
const motion = {
  frame: () => ({ f: {}, busy: false }), rest: () => {}, setOnSettle: () => {}, setKick: (k: () => void) => { kick = k; }, setWidth: () => {},
  start: () => {}, setDay: () => null, focus: () => {}, setReduceMotion: () => {}, finishEntrance: () => {},
} as unknown as HeroMotion;
const values = [0.4, 0.5, 0.6] as [number, number, number], colors = {};
const canvas = (paused: boolean) => <AuroraCanvas motion={motion} width={393} dpr={3} mode="dark" colors={colors} levels={3} glow={1} values={values} rest={false}
  sel={6} animate={false} calm focus={0} paused={paused} reduceMotion={false} onTapSky={() => {}} onTouch={() => {}} onFail={() => {}} />;
const frame = () => act(async () => { jest.advanceTimersByTime(20); });

beforeEach(() => { jest.useFakeTimers(); mockFrames.n = 0; });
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
