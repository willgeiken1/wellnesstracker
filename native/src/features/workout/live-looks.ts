import { createTheme, type Palette } from '@/design/tokens';
import type { MessageKey } from '@/i18n/en';
import { MAP_PREFS_KEY, readMapPrefs, type MapPrefs } from '@/features/home/hero/prefs';
import { loadSettingsPrefs, type PrefsStorage } from '@/features/settings/prefs-model';

/*
 * The fifteen looks of the workout's Live Activity: five for each Home map setting, all with the same information and
 * controls. Which five are on offer follows Settings, Appearance, Home map (Ridgeline, Aurora, or Basic when the map is off);
 * each keeps its own pick, saved as `look.la` in the settings choices. The widget draws them in Swift
 * (modules/insight-live-activity/widget/WorkoutLooks.swift); Settings draws the same looks in its preview.
 */
export type LookCase = 'ridge' | 'aurora' | 'basic';
export const LOOK_CASES: readonly LookCase[] = ['ridge', 'aurora', 'basic'];
/** Each case's pick on a fresh install, 0 to 4: Ridge rule, Airglow edge, Accent edge. */
export const LOOK_DEFAULTS: Readonly<Record<LookCase, number>> = { ridge: 4, aurora: 1, basic: 4 };
export const LOOK_CASE_NAMES: Readonly<Record<LookCase, MessageKey>> = { ridge: 'laRidgeline', aurora: 'laAurora', basic: 'laBasic' };

export interface LookSpec {
  name: MessageKey; line: MessageKey;
  /** The mark drawn across the card. */
  deco?: 'horizon' | 'rule' | 'ranges' | 'limb' | 'edge' | 'contours' | 'night' | 'accent';
  /** How the sets show beside the exercise (a plain "Set 3 of 4" when none). */
  set?: 'peaks' | 'ticks' | 'arc' | 'segs';
  /** How the rest shows under its countdown. */
  rest: 'none' | 'ridge' | 'tick' | 'arc' | 'grad' | 'air' | 'ring' | 'tr';
  layout?: 'ring' | 'big';
  /** The log check in the airglow gradient. */
  check?: 'air';
  /** The globe's night colour behind the card. */
  bg?: 'night';
  /** Room under the header for the mark. */
  pad?: number;
}

export const LOOKS: Readonly<Record<LookCase, readonly LookSpec[]>> = {
  ridge: [
    { name: 'laHorizon', line: 'laHorizonLine', deco: 'horizon', rest: 'none' },
    { name: 'laSummits', line: 'laSummitsLine', set: 'peaks', rest: 'ridge' },
    { name: 'laRanges', line: 'laRangesLine', deco: 'ranges', rest: 'grad' },
    { name: 'laGoalTick', line: 'laGoalTickLine', set: 'ticks', rest: 'tick' },
    { name: 'laRidgeRule', line: 'laRidgeRuleLine', deco: 'rule', rest: 'none', pad: 9 },
  ],
  aurora: [
    { name: 'laLimb', line: 'laLimbLine', deco: 'limb', rest: 'none' },
    { name: 'laAirglow', line: 'laAirglowLine', deco: 'edge', rest: 'air' },
    { name: 'laLimbGauge', line: 'laLimbGaugeLine', set: 'arc', rest: 'arc' },
    { name: 'laContours', line: 'laContoursLine', deco: 'contours', rest: 'ring', check: 'air' },
    { name: 'laNight', line: 'laNightLine', deco: 'night', rest: 'air', bg: 'night' },
  ],
  basic: [
    { name: 'laClassic', line: 'laClassicLine', rest: 'tr' },
    { name: 'laRing', line: 'laRingLine', rest: 'tr', layout: 'ring' },
    { name: 'laBigType', line: 'laBigTypeLine', rest: 'tr', layout: 'big' },
    { name: 'laSegments', line: 'laSegmentsLine', set: 'segs', rest: 'tr' },
    { name: 'laAccentEdge', line: 'laAccentEdgeLine', deco: 'accent', rest: 'tr' },
  ],
};

/** The looks on offer for the Home map as set: Basic when the map is hidden or off. */
export function lookCase(map: Pick<MapPrefs, 'hero' | 'map' | 'style'>): LookCase {
  if (!map.hero || !map.map) return 'basic';
  return map.style === 'ridge' ? 'ridge' : 'aurora';
}

/** A saved pick, or the case's default when it is missing or out of range. */
export function lookPick(la: Partial<Record<LookCase, unknown>> | undefined, kind: LookCase): number {
  const v = la?.[kind];
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 5 ? v : LOOK_DEFAULTS[kind];
}

/** The look the Live Activity draws now, from this phone's map and settings choices. */
export function activityLook(storage: PrefsStorage | null | undefined): { kind: LookCase; pick: number } {
  let map: MapPrefs;
  try { map = readMapPrefs(storage?.localGet<unknown>(MAP_PREFS_KEY)); } catch { map = readMapPrefs(undefined); }
  const kind = lookCase(map);
  return { kind, pick: lookPick(loadSettingsPrefs(storage).look.la, kind) };
}

/** #RRGGBB `t` of the way from `a` to `b`, each channel rounded (the mockup's mix; the widget's WorkoutHex.mix). */
export function hexMix(a: string, b: string, t: number): string {
  const ch = (h: string) => { const s = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16) || 0); };
  const x = ch(a), y = ch(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** The colours the looks draw in: the palette's Dark tokens, whatever the app's own look (the card is always dark). */
export interface LookColors { tr: string; fo: string; sl: string; ac: string; ok: string; tx: string; mu: string; air: string; air2: string; card: string; night: string }
export function lookColors(palette: Palette): LookColors {
  const d = createTheme('dark', palette);
  const card = hexMix(d.surface, '#000000', 0.3);
  return {
    tr: d.training, fo: d.food, sl: d.sleep, ac: d.accent, ok: d.success, tx: d.text, mu: d['text-muted'],
    air: hexMix(d.accent, '#FFFFFF', 0.3), air2: hexMix(d.sleep, d.accent, 0.3), card, night: hexMix(card, d.sleep, 0.08),
  };
}
