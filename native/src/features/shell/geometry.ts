/** Where everything on the bar and in the quick action arc sits, worked out the way the mockup's shell does it.
 * All values are points in the tab screen's own coordinates (its full width and height). */

/** A tab at rest, the open tab and the + button, the room inside a pill, the gap between pieces and between tabs. */
export const DOCK = { ITEM: 46, ACTIVE: 56, PAD: 5, GAP: 8, IGAP: 4 } as const;
/** The bar's distance from the bottom edge: 24 points, or a little inside the home indicator's inset when that is larger. */
export const dockBottom = (insetBottom: number) => Math.max(24, insetBottom - 6);
/** Room a tab page leaves at its end so its last row scrolls clear of the bar and its fade (the mockup's 116 + bar offset). */
export const pageEndSpace = (insetBottom: number) => 116 + dockBottom(insetBottom);
/** The fade of the page colour behind the bar. */
export const fadeHeight = (insetBottom: number) => 106 + dockBottom(insetBottom);

const pillWidth = (n: number) => (n > 0 ? n * DOCK.ITEM + (n - 1) * DOCK.IGAP + 2 * DOCK.PAD : 0);

export interface DockLayout {
  /** Below 1 when the bar has to shrink to fit a narrow screen; it shrinks from its bottom centre. */
  scale: number;
  pillA: { x: number; width: number; shown: boolean };
  pillB: { x: number; width: number; shown: boolean };
  bubbleX: number;
  plusX: number;
  /** Per page in PAGES order: left edge, width, and whether it is on the bar (a hidden one shrinks away by its neighbour). */
  tabs: { x: number; width: number; shown: boolean }[];
  /** The + button's centre, for the arc. */
  plusCenter: { x: number; y: number };
}

/**
 * The bar for `count` pages with `visible` of them on it (indexes, in order) and `active` open. Tabs before the open one sit in a
 * pill on its left, the open one stands alone as the accent circle, the rest sit in a pill on its right, then the + button.
 */
export function layoutDock(width: number, height: number, insetBottom: number, count: number, visible: readonly number[], active: number): DockLayout {
  const { ITEM, ACTIVE, PAD, GAP, IGAP } = DOCK;
  const a = Math.max(0, visible.indexOf(active));
  const wA = pillWidth(a), wB = pillWidth(visible.length - 1 - a);
  const total = (wA ? wA + GAP : 0) + ACTIVE + (wB ? GAP + wB : 0) + GAP + ACTIVE;
  const scale = Math.min(1, (width - 16) / total);
  let x = (width - total) / 2;
  const startA = x + PAD;
  const pillA = wA ? { x, width: wA, shown: true } : { x, width: ACTIVE, shown: false };
  if (wA) x += wA + GAP;
  const ax = x; x += ACTIVE;
  const bx = x + GAP;
  const pillB = wB ? { x: bx, width: wB, shown: true } : { x: ax, width: ACTIVE, shown: false };
  if (wB) x = bx + wB;
  const plusX = x + GAP;
  const tabs = Array.from({ length: count }, (_, i) => {
    let j = visible.indexOf(i);
    const shown = j >= 0;
    if (!shown) { j = 0; visible.forEach((v, k) => { if (v < i) j = k; }); }
    const w = j === a ? ACTIVE : ITEM;
    const cx = j < a ? startA + j * (ITEM + IGAP) + ITEM / 2 : j === a ? ax + ACTIVE / 2 : bx + PAD + (j - a - 1) * (ITEM + IGAP) + ITEM / 2;
    return { x: cx - w / 2, width: w, shown };
  });
  const cy = height - dockBottom(insetBottom) - 28 * scale;
  return { scale, pillA, pillB, bubbleX: ax, plusX, tabs, plusCenter: { x: width / 2 + (plusX + ACTIVE / 2 - width / 2) * scale, y: cy } };
}

/* Advance widths of Plus Jakarta Sans Medium for characters 32 to 126, in thousandths of the font size, for a tile's hint.
 * Worked out from the font files the app ships; kerning only ever narrows a line, so these never under-count. */
const ADV_HINT = [173, 312, 429, 832, 646, 998, 754, 267, 323, 323, 499, 624, 299, 532, 317, 455, 724, 382, 599, 610, 638, 616, 599, 548, 629, 599, 317, 337, 624, 624, 624, 527, 928, 672, 692, 779, 741, 606, 583, 817, 735, 264, 386, 662, 535, 855, 738, 878, 645, 878, 648, 646, 522, 706, 667, 996, 618, 635, 580, 349, 455, 349, 624, 620, 362, 575, 669, 603, 669, 614, 397, 659, 580, 237, 237, 558, 237, 913, 580, 654, 669, 669, 350, 511, 396, 580, 533, 826, 511, 553, 460, 344, 332, 344, 624];
/** How wide a 13 point hint is on one line. */
export function hintWidth(hint: string): number {
  let w = 0;
  for (const ch of hint) { const c = ch.codePointAt(0) ?? 0; w += c >= 32 && c <= 126 ? ADV_HINT[c - 32] : 1000; }
  return w * TILE.hint / 1000;
}
/** The fullest hint that fits one line of a tile, longest first. When none fits (very large text, a long name the person
 * typed), the shortest is used and wraps; nothing is cut off. */
export function fitTileHint(hints: readonly string[], room: number): { text: string; fits: boolean } {
  const hit = hints.find(h => hintWidth(h) <= room);
  return hit != null ? { text: hit, fits: true } : { text: hints[hints.length - 1] ?? '', fits: false };
}

/** The + menu's tiles (Flow Fit, mockup v33 flowfit.css): 12 pt padding, a 36 pt icon badge, 8 pt between tiles, 96 pt tall
 * (64 pt for a tile that spans the row), the card 12 pt from the screen's sides with 12 pt inside it. */
export const TILE = { pad: 12, icon: 36, gap: 8, height: 96, wideHeight: 64, side: 12, inset: 12, hint: 13, press: 0.97 } as const;
/**
 * Where the + menu's card sits and how its tiles fill it: two columns, in the person's order, with an odd last tile spanning
 * the row. `bottom` puts the card 12 pt above the top of the dock and its + (`scale` is the dock's on a
 * narrow screen). `room` is the line a hint
 * has in a half tile and `wideRoom` in a tile that spans the row; `originX` is the + inside the card, so it grows out of it.
 */
export function menuCard(width: number, height: number, plus: { x: number; y: number }, n: number, scale = 1) {
  const inner = width - 2 * TILE.side - 2 * TILE.inset, half = (inner - TILE.gap) / 2;
  const rows: number[][] = [];
  for (let i = 0; i < n; i += 2) rows.push(i + 1 < n ? [i, i + 1] : [i]);
  return {
    // The card's bottom edge stands 12 pt clear of the top of the 56 pt dock (the + is as tall as the dock), as the mockup's is.
    side: TILE.side, rows, bottom: height - (plus.y - DOCK.ACTIVE / 2 * scale) + 12,
    room: half - 2 * TILE.pad, wideRoom: inner - 2 * TILE.pad - TILE.icon - 10,
    originX: plus.x - TILE.side,
  };
}

/** The shell's springs, as stiffness and damping on a unit mass: the old arc landed with a small overshoot, the open tab glides
 * and barely settles, sheets rise. */
export const SPRINGS = { open: { stiffness: 330, damping: 21 }, tab: { stiffness: 420, damping: 34 }, sheet: { stiffness: 300, damping: 32 } } as const;
/** How far a control shrinks under a finger, the way the mockup shows a press on the bar and the arc (a shrink, not a dim; see press.ts). */
export const PRESS_SCALE = 0.86;
