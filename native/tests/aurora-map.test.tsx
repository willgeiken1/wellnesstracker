import { act, render, screen } from '@testing-library/react-native';
import { AURORA_KEY, auroraGuard, WALK_SETTLE_MS } from '../src/features/home/hero/walk-guard';

// Aurora itself needs the phone's Skia; here it stands in as a marker that notes the launch mark it saw, or as one that throws.
const mockAurora = { throws: false, marks: [] as unknown[] };
jest.mock('../src/features/home/hero/aurora', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    loadAuroraCanvas: () => () => null,
    AuroraHero: () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories reach the module this way
      mockAurora.marks.push(require('../src/features/home/hero/launch-catch').memoryMark('insightMapAurora'));
      if (mockAurora.throws) throw new Error('aurora');
      return <T testID="aurora">aurora</T>;
    },
  };
});
import { AuroraMap } from '../src/features/home/hero/aurora-map';
import type { AuroraProps } from '../src/features/home/hero/aurora';
import { memoryMark, resetMemoryMarks } from '../src/features/home/hero/launch-catch';

const map = (onFail: () => void) => <AuroraMap {...({ onFail } as unknown as AuroraProps)} />;

beforeEach(() => { jest.useFakeTimers(); auroraGuard.reset(); resetMemoryMarks(); mockAurora.throws = false; mockAurora.marks = []; });
afterEach(() => { jest.useRealTimers(); });

test('Aurora draws only after this launch has kept its mark, and a launch that settled keeps Aurora next time', async () => {
  const onFail = jest.fn();
  const view = await render(map(onFail));
  expect(screen.getByTestId('aurora')).toBeTruthy();
  expect(mockAurora.marks.length).toBeGreaterThan(0);
  for (const m of mockAurora.marks) expect(m).toEqual({ run: 'embedded', state: 'starting' });
  await act(async () => { jest.advanceTimersByTime(WALK_SETTLE_MS + 10); });
  expect(memoryMark(AURORA_KEY)).toEqual({ run: 'embedded', state: 'ok' });
  await view.unmount();
  auroraGuard.reset();
  await render(map(onFail));
  expect(screen.getByTestId('aurora')).toBeTruthy();
  expect(onFail).not.toHaveBeenCalled();
});

test('after a launch that stopped before Aurora settled, Home opens on another style', async () => {
  const view = await render(map(() => {}));
  await view.unmount();
  auroraGuard.reset();
  const onFail = jest.fn();
  await render(map(onFail));
  expect(screen.queryByTestId('aurora')).toBeNull();
  expect(onFail).toHaveBeenCalled();
});

test('an Aurora that throws hands Home to another style at once, and stays off on the next launch', async () => {
  mockAurora.throws = true;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const onFail = jest.fn();
  const view = await render(map(onFail));
  expect(screen.queryByTestId('aurora')).toBeNull();
  expect(onFail).toHaveBeenCalled();
  expect(memoryMark(AURORA_KEY)).toEqual({ run: 'embedded', state: 'off' });
  await view.unmount();
  mockAurora.throws = false;
  auroraGuard.reset();
  const again = jest.fn();
  await render(map(again));
  expect(screen.queryByTestId('aurora')).toBeNull();
  expect(again).toHaveBeenCalled();
});
