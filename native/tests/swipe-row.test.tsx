/* Swipe to delete (components/swipe-row.tsx), the same in every list. Will, Dec 10, on the mockup's first try: "it looks super
   choppy and kinda just disappears immediately". These pin the rules that fixed it: the delete's motion runs before the
   data changes and is never skipped by Reduce Motion, and the actions sit where the finger has uncovered them. */
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { SWIPE, SWIPE_MOTION, SwipeRow, actionX, follow, fullAt, onRelease, slideOffThenClose } from '@/components/swipe-row';
import { ThemeProvider } from '../src/design/theme-provider';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

const W = 360;

describe('swipe to delete', () => {
  test('the row follows the finger to the left, and gives only a little to the right', () => {
    expect(follow(-120, W)).toBe(-120);
    expect(follow(-500, W)).toBe(-W);
    expect(follow(40, W)).toBe(10);
    expect(follow(400, W)).toBe(SWIPE.rubberMax);
  });

  test('letting go: past the full-swipe point it deletes; otherwise speed, then the nearer side, decides', () => {
    expect(fullAt(W, 1)).toBeCloseTo(198); // 55 percent of the row
    expect(fullAt(W, 2)).toBe(216); // both actions plus 56 pt
    expect(onRelease(-230, 0, W, 2)).toBe('run');
    expect(onRelease(-90, -1500, W, 2)).toBe('run'); // a hard flick once half the actions show
    expect(onRelease(-20, -1500, W, 2)).toBe('open'); // too little uncovered to delete on a flick
    expect(onRelease(-30, -400, W, 2)).toBe('open');
    expect(onRelease(-150, 400, W, 2)).toBe('close');
    expect(onRelease(-90, 0, W, 2)).toBe('open');
    expect(onRelease(-70, 0, W, 2)).toBe('close');
    expect(onRelease(-200, 0, W, 0)).toBe('close'); // a row with no actions never opens
  });

  test('the actions share what the row uncovers, each starting at its own edge, and Delete covers them all when full', () => {
    expect([0, 1].map(k => actionX(k, 2, -160, W, 0))).toEqual([200, 280]);
    expect([0, 1].map(k => actionX(k, 2, -200, W, 0))).toEqual([160, 260]);
    expect(actionX(1, 2, -240, W, 1)).toBe(120); // full: Delete starts at the row's edge
    expect(actionX(0, 1, 0, W, 0)).toBe(W); // closed: parked just off the right edge
    expect(actionX(0, 1, 30, W, 0)).toBe(W); // pulled right: still hidden
  });

  test('delete slides the row off, then closes it up, and only then changes the data, even with Reduce Motion on', () => {
    const steps: string[] = [], callbacks: unknown[] = [];
    const timing = ((to: number, cfg: { duration: number; reduceMotion: string }, cb?: (f: boolean) => void) => {
      steps.push(`to ${to} in ${cfg.duration} ms, reduce motion ${cfg.reduceMotion}`);
      // On a phone the end-of-animation callback runs on the UI thread, so it must be a worklet: a plain function there
      // threw, and the row slid off and stayed, never deleted (blind review, Dec 10).
      if (cb) callbacks.push(cb);
      cb?.(true);
      return to;
    }) as unknown as Parameters<typeof slideOffThenClose>[5];
    const v = (n: number) => { const s = { n, get: () => s.n, set: (m: number) => { s.n = m; } }; return s; };
    const x = v(-216), h = v(66), gone = v(0);
    slideOffThenClose(x, h, gone, W, () => steps.push(`data changes (row gone: ${gone.get()})`), timing);
    expect(steps).toEqual(['to -360 in 260 ms, reduce motion never', 'to 0 in 280 ms, reduce motion never', 'data changes (row gone: 1)']);
    expect(callbacks).toHaveLength(2);
    for (const cb of callbacks) expect((cb as { __workletHash?: number }).__workletHash).toEqual(expect.any(Number));
    expect(SWIPE_MOTION.settle).toMatchObject({ overshootClamping: true, reduceMotion: 'never' });
  });
});

// A row whose delete was refused comes back: its collapse style always names its height, so the zero it closed to is
// replaced (Reanimated never clears a key that drops out of an animated style). Blind review, Dec 10.
test('a row that is not being deleted keeps no height limit, and its action names the item', async () => {
  await render(<ThemeProvider><SwipeRow testID="row" open={false} onOpenChange={() => {}}
    actions={[{ id: 'delete', label: 'Delete', a11yLabel: 'Delete Oatmeal', icon: 'trash', color: '#ff3b30', run: () => {}, removes: true }]}>
    <Text>Oatmeal</Text></SwipeRow></ThemeProvider>);
  expect(StyleSheet.flatten(screen.getByTestId('row').props.style).maxHeight).toBe(100000);
  expect(screen.getByLabelText('Delete Oatmeal', { includeHiddenElements: true })).toBeTruthy();
});
