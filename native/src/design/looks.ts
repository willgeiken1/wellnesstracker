import { DEFAULT_PALETTE, paletteLocked, resolvePalette, type Palette } from "./tokens";

/** How every progress ring in the app is drawn. */
export const RING_LOOKS = ["contour", "liquid", "glass"] as const;
export type RingLook = (typeof RING_LOOKS)[number];
/** How much moves: nothing, a gentle sweep, or a sweep with a little bounce and a pulsing drop. */
export const MOTIONS = ["basic", "calm", "lively"] as const;
export type Motion = (typeof MOTIONS)[number];
/** How strong the effects are: 1 subtle, 2 medium, 3 full. */
export const INTENSITIES = [1, 2, 3] as const;
export type Intensity = (typeof INTENSITIES)[number];
/** The tab bar: tinted with the theme's background, left as clear system glass, or a floating bar where the
 * open tab stands apart in the accent colour. */
export const BAR_LOOKS = ["standard", "glass", "floating"] as const;
export type BarLook = (typeof BAR_LOOKS)[number];
/** The number keys in the logger: solid, or glass keys with a light rim. */
export const KEYPAD_LOOKS = ["plain", "glass"] as const;
export type KeypadLook = (typeof KEYPAD_LOOKS)[number];
/** The choice controls (Workouts, Progress, Insights, Appearance): one track, the plan's default, or a row of
 * separate pill chips that scrolls sideways when there are more than fit. */
export const SELECTOR_LOOKS = ["standard", "pills"] as const;
export type SelectorLook = (typeof SELECTOR_LOOKS)[number];
export type Looks = { palette: Palette; ring: RingLook; motion: Motion; intensity: Intensity; bar: BarLook; keypad: KeypadLook; selector: SelectorLook };
export const DEFAULT_APPEARANCE: Looks = { palette: DEFAULT_PALETTE, ring: "contour", motion: "calm", intensity: 2, bar: "standard", keypad: "plain", selector: "standard" };

type PresetLooks = Pick<Looks, "ring" | "motion" | "bar" | "keypad">;
/** A preset is a starting point that sets several looks at once. It never changes the theme or the strength. */
export const PRESETS = {
  basic: { ring: "contour", motion: "basic", bar: "standard", keypad: "plain" },
  calm: { ring: "contour", motion: "calm", bar: "standard", keypad: "plain" },
  fluid: { ring: "liquid", motion: "lively", bar: "standard", keypad: "plain" },
  glass: { ring: "glass", motion: "lively", bar: "glass", keypad: "glass" },
} as const satisfies Record<string, PresetLooks>;
export type Preset = keyof typeof PRESETS;
export const PRESET_IDS = Object.keys(PRESETS) as Preset[];
/** The preset the current looks add up to, or null when the person has mixed their own. */
export const presetOf = (looks: PresetLooks): Preset | null =>
  PRESET_IDS.find((id) => (["ring", "motion", "bar", "keypad"] as const).every((key) => PRESETS[id][key] === looks[key])) ?? null;

const oneOf = <T extends string>(options: readonly T[], value: string | undefined, fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

/**
 * Looks are saved as one line of text in the existing `accent` setting: the palette id, then `;key=value` for every
 * look that is not the default. A plain palette id or an accent name from before palettes still reads correctly,
 * and anything unknown falls back to the default for that look only.
 */
export function parseAppearance(saved: unknown): Looks {
  if (typeof saved !== "string") return DEFAULT_APPEARANCE;
  const [head, ...rest] = saved.split(";");
  const pairs = new Map(rest.map((part) => part.split("=", 2) as [string, string | undefined]));
  const palette = resolvePalette(head);
  return {
    palette: paletteLocked(palette) ? DEFAULT_PALETTE : palette,
    ring: oneOf(RING_LOOKS, pairs.get("ring"), DEFAULT_APPEARANCE.ring),
    motion: oneOf(MOTIONS, pairs.get("motion"), DEFAULT_APPEARANCE.motion),
    bar: oneOf(BAR_LOOKS, pairs.get("bar"), DEFAULT_APPEARANCE.bar),
    keypad: oneOf(KEYPAD_LOOKS, pairs.get("keypad"), DEFAULT_APPEARANCE.keypad),
    selector: oneOf(SELECTOR_LOOKS, pairs.get("selector"), DEFAULT_APPEARANCE.selector),
    intensity: INTENSITIES.find((level) => String(level) === pairs.get("strength")) ?? DEFAULT_APPEARANCE.intensity,
  };
}
export function formatAppearance(appearance: Looks): string {
  const saved = { ring: "ring", motion: "motion", intensity: "strength", bar: "bar", keypad: "keypad", selector: "selector" } as const;
  const extras = (["ring", "motion", "intensity", "bar", "keypad", "selector"] as const)
    .filter((key) => appearance[key] !== DEFAULT_APPEARANCE[key])
    .map((key) => `;${saved[key]}=${appearance[key]}`);
  return appearance.palette + extras.join("");
}

/* Other choices that follow the account ride in the same line as `;key=value` pairs after the looks (true black as
 * `;black=1`, the Live Activity look picks as `;la=`, the Home map as `;map=`). The pairs below belong to the looks;
 * every other pair is kept as it is when the looks change, so one choice never wipes another. */
const LOOK_PAIRS = new Set(["ring", "motion", "strength", "bar", "keypad", "selector"]);
const pairsOf = (saved: unknown): [string, string][] => typeof saved === "string"
  ? saved.split(";").slice(1).filter((part) => part.includes("=")).map((part) => [part.slice(0, part.indexOf("=")), part.slice(part.indexOf("=") + 1)])
  : [];
/** The value of one extra pair in a saved accent line, or undefined when it has none. */
export function accentPair(saved: unknown, key: string): string | undefined {
  return pairsOf(saved).find(([k]) => k === key)?.[1];
}
/** The pairs of a saved accent line that are not looks and not true black, as text to put after new looks. */
export function accentExtras(saved: unknown): string {
  return pairsOf(saved).filter(([k]) => !LOOK_PAIRS.has(k) && k !== "black").map(([k, v]) => `;${k}=${v}`).join("");
}
/** A saved accent line with one extra pair set (or left out when value is undefined); everything else stays. With no
 * line yet it starts from the default looks, so the palette still reads. A value never holds ";" or "=". */
export function withAccentPair(saved: unknown, key: string, value: string | undefined): string {
  const base = typeof saved === "string" && saved ? saved : formatAppearance(DEFAULT_APPEARANCE);
  const [head, ...rest] = base.split(";");
  const kept = rest.filter((part) => part.slice(0, part.includes("=") ? part.indexOf("=") : part.length) !== key);
  return [head, ...kept, ...(value === undefined ? [] : [`${key}=${value}`])].join(";");
}
