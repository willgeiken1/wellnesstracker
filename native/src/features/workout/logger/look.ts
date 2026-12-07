/* How the in-workout screen moves, where its rest timer sits and how an exercise's details open: the three choices in
 * Settings › Appearance › Workout. Plain data and maths only (no React), so settings, sync and tests can read it. */

export const WK_NAV = ['list', 'swipe', 'jump', 'pages', 'rail'] as const;
export const WK_REST = ['float', 'log', 'inline', 'header'] as const;
export const WK_INFO = ['sheet', 'stretch'] as const;
export type WkNav = (typeof WK_NAV)[number];
export type WkRest = (typeof WK_REST)[number];
export type WkInfo = (typeof WK_INFO)[number];
export type WorkoutLook = { nav: WkNav; rest: WkRest; info: WkInfo };
/** One long list, the floating rest capsule and the pull-up sheet. */
export const WK_DEFAULTS: WorkoutLook = { nav: 'list', rest: 'float', info: 'sheet' };
export const WK_KEYS = ['nav', 'rest', 'info'] as const;
export const WK_OPTIONS: { [K in keyof WorkoutLook]: readonly WorkoutLook[K][] } = { nav: WK_NAV, rest: WK_REST, info: WK_INFO };

/** A saved look over the defaults: anything missing or unknown (an older or newer app's choice) reads as the default. */
export function readWorkoutLook(saved: unknown): WorkoutLook {
  const from = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, unknown> : {};
  const pick = <K extends keyof WorkoutLook>(k: K): WorkoutLook[K] =>
    (WK_OPTIONS[k] as readonly unknown[]).includes(from[k]) ? from[k] as WorkoutLook[K] : WK_DEFAULTS[k];
  return { nav: pick('nav'), rest: pick('rest'), info: pick('info') };
}
/** Whether any of the three differs from its default (Settings then offers Reset to defaults). */
export const lookChanged = (look: WorkoutLook) => WK_KEYS.some(k => look[k] !== WK_DEFAULTS[k]);

/** The synced line, `list,float,sheet`. */
export const formatWk = (look: WorkoutLook) => WK_KEYS.map(k => look[k]).join(',');
/** The account's line over this phone's choices: each part that names a known choice wins, anything else keeps the phone's. */
export function readWk(saved: string | undefined, phone: WorkoutLook): WorkoutLook {
  const parts = saved?.split(',') ?? [], out = { ...phone };
  WK_KEYS.forEach((k, i) => { if ((WK_OPTIONS[k] as readonly string[]).includes(parts[i])) (out as Record<string, string>)[k] = parts[i]; });
  return out;
}

/* ---------- the details sheet's drag ---------- */

/** The visible height of the sheet resting halfway, as on the mockup. */
export const SHEET_HALF = 392;
/** Where the sheet's top sits (as a translateY from fully open) at each resting point. */
export type SheetStop = 'closed' | 'half' | 'full';
export type SheetDims = { closed: number; half: number; full: number };
/** The three resting points for a sheet `height` tall whose tucked-away bar shows `bar` points. */
export function sheetDims(height: number, bar: number): SheetDims {
  'worklet';
  return { closed: Math.max(0, height - bar), half: Math.max(0, height - SHEET_HALF), full: 0 };
}
/** A drag past the ends gives way less and less: above full it stretches by the 0.72 power, below tucked by a fifth. */
export function rubberBand(y: number, d: SheetDims): number {
  'worklet';
  if (y < d.full) return d.full - Math.pow(d.full - y, 0.72);
  if (y > d.closed) return d.closed + (y - d.closed) * 0.2;
  return y;
}
/** Where a released sheet comes to rest: the point nearest where a throw at `vy` points per millisecond would carry it
 * in 220 ms. A slow release stays near where it was let go; a flick carries it on. */
export function restingPoint(y: number, vy: number, d: SheetDims): SheetStop {
  'worklet';
  const proj = y + vy * 220;
  let best: SheetStop = 'half', far = Infinity;
  for (const k of ['full', 'half', 'closed'] as const) {
    const gap = Math.abs(d[k] - proj);
    if (gap < far) { far = gap; best = k; }
  }
  return best;
}
/** How far up the sheet is, from 0 tucked to 1 halfway and beyond: the dim behind it and the chevron's turn follow it. */
export function sheetProgress(y: number, d: SheetDims): number {
  'worklet';
  if (d.closed <= d.half) return 1;
  return Math.max(0, Math.min(1, (d.closed - y) / (d.closed - d.half)));
}
