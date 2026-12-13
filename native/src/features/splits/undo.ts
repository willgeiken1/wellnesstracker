/*
 * Undo that takes back one change and nothing else. Each change keeps what it read before (`b`) and what it wrote
 * (`a`); Undo reads what is there now (`c`) and puts back only the parts that still read as that change left them. A
 * newer change to the same item wins and stays, and so does every change to anything else.
 */

/** One value: back to `b` while it still reads as the change left it (`a`), otherwise what it is now. */
export function merge3<T>(b: T, a: T, c: T, same: (x: T, y: T) => boolean = eq): T {
  return same(c, a) ? b : c;
}

export const eq = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

/**
 * A list of items with ids: an item the change added comes out again, an item it took out goes back next to the item
 * it followed, an item it changed goes back while it still reads as the change left it, and an order it changed goes
 * back while the items it moved are still in that order. Items added, removed or changed since are left as they are.
 */
export function mergeList<T>(b: readonly T[], a: readonly T[], c: readonly T[], id: (t: T) => string, same: (x: T, y: T) => boolean = eq): T[] {
  const bIds = b.map(id), aIds = a.map(id);
  const added = new Set(aIds.filter(x => !bIds.includes(x))), removed = bIds.filter(x => !aIds.includes(x));
  const aBy = new Map(a.map(t => [id(t), t])), bBy = new Map(b.map(t => [id(t), t]));
  let out = c.filter(t => !added.has(id(t))).map(t => {
    const k = id(t), was = bBy.get(k), left = aBy.get(k);
    return was && left && same(t, left) ? was : t;
  });
  // The order the change made, put back while the items in both still stand in it.
  const common = (list: readonly string[]) => list.filter(k => bIds.includes(k) && aIds.includes(k));
  const inC = common(out.map(id)), inA = common(aIds).filter(k => inC.includes(k)), inB = common(bIds).filter(k => inC.includes(k));
  if (inC.join('\u0000') === inA.join('\u0000') && inA.join('\u0000') !== inB.join('\u0000')) {
    const slots = out.map((t, i) => inC.includes(id(t)) ? i : -1).filter(i => i >= 0), by = new Map(out.map(t => [id(t), t]));
    const next = out.slice();
    slots.forEach((slot, j) => { next[slot] = by.get(inB[j])!; });
    out = next;
  }
  // What the change took out goes back after the item it followed.
  for (const k of removed) {
    if (out.some(t => id(t) === k)) continue;
    const at = bIds.indexOf(k);
    let pos = -1;
    for (let j = at - 1; j >= 0 && pos < 0; j--) { const p = out.findIndex(t => id(t) === bIds[j]); if (p >= 0) pos = p + 1; }
    // Nothing before it is still there: it goes just before the item it came before, or where it was.
    for (let j = at + 1; j < bIds.length && pos < 0; j++) { const p = out.findIndex(t => id(t) === bIds[j]); if (p >= 0) pos = p; }
    if (pos < 0) pos = Math.min(at, out.length);
    out = [...out.slice(0, pos), bBy.get(k)!, ...out.slice(pos)];
  }
  return out;
}
