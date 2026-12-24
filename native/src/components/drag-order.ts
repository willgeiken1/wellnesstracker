/*
 * The arithmetic behind DragList (components/drag-list.tsx), kept apart so it runs on the UI thread as worklets and in
 * Jest as plain functions. Rows are told apart by key; heights come from each row's own layout.
 */

/** The fallback height of a row not measured yet. */
export const ROW_GUESS = 66;

/** `list` with the item at `from` taken out and put back at `to`. Out-of-range moves return a copy unchanged. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  'worklet';
  const out = list.slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [it] = out.splice(from, 1);
  out.splice(to, 0, it);
  return out;
}

/**
 * Where a row lifted from place `at` and dragged `dy` points lands: it passes a neighbour once it is more than half way
 * over it. `heights` are the rows' heights in list order.
 */
export function dropAt(at: number, dy: number, heights: readonly number[]): number {
  'worklet';
  let i = at, left = dy;
  if (dy > 0) while (i < heights.length - 1 && left > (heights[i + 1] ?? ROW_GUESS) / 2) { left -= heights[i + 1] ?? ROW_GUESS; i++; }
  else while (i > 0 && -left > (heights[i - 1] ?? ROW_GUESS) / 2) { left += heights[i - 1] ?? ROW_GUESS; i--; }
  return i;
}

/** The heights of `keys`, in order, from what has been measured. */
export function heightsOf(keys: readonly string[], measured: Readonly<Record<string, number>>): number[] {
  'worklet';
  return keys.map(k => measured[k] ?? ROW_GUESS);
}

/** The top of the row `key` when the rows stand in `keys` order, or 0 for a key not in the list. */
export function topOf(keys: readonly string[], measured: Readonly<Record<string, number>>, key: string): number {
  'worklet';
  let y = 0;
  for (const k of keys) { if (k === key) return y; y += measured[k] ?? ROW_GUESS; }
  return 0;
}

/** The list's whole height. */
export function totalOf(keys: readonly string[], measured: Readonly<Record<string, number>>): number {
  'worklet';
  let y = 0;
  for (const k of keys) y += measured[k] ?? ROW_GUESS;
  return y;
}

/**
 * The order shown while a row is held: the committed order with the held row moved to where it would land. Nothing held
 * (`from` < 0) is the committed order.
 */
export function previewOrder(keys: readonly string[], from: number, to: number): string[] {
  'worklet';
  return from < 0 || to < 0 ? keys.slice() : moveItem(keys, from, to);
}

/** Auto-scroll: points per frame to scroll for a finger at `y` (window points) in a viewport from `top` to `bottom`.
 * It starts `edge` points from either end and speeds up to `max` at the very end. */
export const AUTO_SCROLL = { edge: 72, max: 14 };
export function edgeSpeed(y: number, top: number, bottom: number): number {
  'worklet';
  // Read in the body, never as parameter defaults: a worklet unpacks what it captures at the top of its body, after its
  // defaults have run, so a default that reads a captured value throws on the UI thread and closes the app
  // (tests/worklet-scope.test.ts keeps every worklet free of these).
  const { edge, max } = AUTO_SCROLL;
  if (bottom - top < edge * 2.5) return 0;
  if (y < top + edge) return -max * Math.min(1, (top + edge - y) / edge);
  if (y > bottom - edge) return max * Math.min(1, (y - (bottom - edge)) / edge);
  return 0;
}

/** Where to scroll next: `offset` moved by `speed`, kept between 0 and the farthest the content can scroll. */
export function nextOffset(offset: number, speed: number, content: number, viewport: number): number {
  'worklet';
  return Math.max(0, Math.min(Math.max(0, content - viewport), offset + speed));
}
