import { createTheme } from '../src/design/tokens';
import { addDay, buildRange, frontAt, liveRange, nearestFirst } from '../src/features/home/hero/ridge-range';
import { swipeDrag, swipeTarget } from '../src/features/home/hero/day-swipe';
import { ridgeColors, walkPct } from '../src/features/home/hero/ridge-scene';

const K = ridgeColors(createTheme('dark') as unknown as Record<string, string>, 'dark');
const W = 393, H = 352;
const days = Array.from({ length: 7 }, (_, d) => ({ v: [0.3 + d * 0.08, 0.62, d % 3 ? 1 : 0.7], met: [0, 0, d % 3 ? 1 : 0], rest: [false, false, false] }));
/** Path data back to [x, y] points. */
const pts = (d: string) => d.slice(1).split('L').map(p => p.split(' ').map(Number));

describe('Ridgeline walks along one range', () => {
  test('at rest on a day, the view\'s outlines are exactly the week\'s range under it, so a walk starts without a jump', () => {
    const r = buildRange(W, H, days, K, 1);
    for (const sel of [0, 3, 6]) {
      addDay(r, W, H, days, K, sel);
      const live = liveRange(W, H, days, sel, days[sel].v, K, 1);
      const world = new Map(pts(r.front).map(([x, y]) => [x, y]));
      const front = pts(live.front);
      expect(front[0][0]).toBeLessThanOrEqual(sel * W - 4);
      expect(front[front.length - 1][0]).toBeGreaterThanOrEqual(sel * W + W + 4);
      for (const [x, y] of front) expect(world.get(x)).toBe(y);
      r.far.forEach((l, i) => {
        const wl = new Map(pts(l.days[sel]!).map(([x, y]) => [x, y]));
        for (const [x, y] of pts(live.far[i].line)) expect(wl.get(x)).toBe(y);
      });
      expect(live.summits).toEqual(r.summits[sel]);
    }
  });
  test('every far range has the same steps for every day, so any two days blend', () => {
    const r = buildRange(W, H, days, K, 2);
    for (let d = 0; d < 7; d++) addDay(r, W, H, days, K, d);
    for (const l of r.far) {
      const n = pts(l.line).length;
      for (const d of l.days) expect(pts(d!).length).toBe(n);
      // The range reaches past either end of the week by the swipe's give, at this range's parallax.
      expect(l.x0).toBeLessThan(-0.3 * W * l.pf);
      expect(l.x1).toBeGreaterThan(6.3 * W * l.pf + W);
    }
  });
  test('a day\'s peaks stand at their values; past the week the range runs out into a low plain', () => {
    const v = (d: number) => d >= 0 && d < 7 ? days[d].v : null;
    const yb = Math.round(H * 0.705);
    expect(frontAt(3 * W + 0.5 * W, W, H, v)).toBeLessThan(yb - 40);
    expect(Math.abs(frontAt(-0.5 * W, W, H, v) - (yb - 1.5))).toBeLessThan(4);
    expect(Math.abs(frontAt(7.5 * W, W, H, v) - (yb - 1.5))).toBeLessThan(4);
  });
  test('the score counts across a walk, and a day with nothing logged never shows as 0', () => {
    const p = [50, 60, null, 80, 90, 70, 63];
    expect(walkPct(p, 0)).toBe('50');
    expect(walkPct(p, 0.5)).toBe('55');
    expect(walkPct(p, 1.2)).toBe('60');
    expect(walkPct(p, 1.7)).toBe('');
    expect(walkPct(p, 2.6)).toBe('80');
    expect(walkPct(p, 6)).toBe('63');
    expect(walkPct(p, 6.3)).toBe('63');
    expect(walkPct(p, -0.3)).toBe('50');
  });
});

// Regression: the score's animated reaction calls walkPct on the UI thread, and a plain function there throws on device
// (jest runs it on the JS thread, so only the worklet tag shows it).
describe('UI-thread helpers', () => {
  it('walkPct and the swipe helpers the pan calls are worklets', () => {
    for (const fn of [walkPct, swipeDrag, swipeTarget]) expect((fn as { __workletHash?: number }).__workletHash).toBeDefined();
  });
});

// Regression: the deferred build order skipped days 5 and 6 when the range was built with day 0 or 1 selected.
describe('nearestFirst', () => {
  it('visits every day once, nearest first, from any selected day', () => {
    for (let s = 0; s < 7; s++) {
      const o = nearestFirst(s, 7);
      expect([...o].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (let i = 1; i < o.length; i++) expect(Math.abs(o[i]! - s)).toBeGreaterThanOrEqual(Math.abs(o[i - 1]! - s));
    }
    expect(nearestFirst(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(nearestFirst(3, 7)).toEqual([3, 2, 4, 1, 5, 0, 6]);
  });
});
