/** Unilateral exercises log each set once per side. The side's name says which limb, read from the exercise's main muscle. */
export type Side = 'left' | 'right';
export type Limb = 'arm' | 'leg' | null;
export const SIDES: readonly Side[] = ['left', 'right'];
export const otherSide = (side: Side): Side => side === 'left' ? 'right' : 'left';

const ARM = new Set(['chest', 'biceps', 'triceps', 'forearms', 'frontDelts', 'sideDelts', 'rearDelts', 'lats', 'upperBack', 'traps']);
const LEG = new Set(['quads', 'hamstrings', 'glutes', 'calves', 'abductors', 'adductors']);
/** The limb an exercise works one side at a time: an arm for upper-body muscles, a leg for lower-body ones, and none when the
 * main muscle doesn't say (core, lower back, or a custom exercise without one). */
export function limbOf(main: string | undefined | null): Limb {
  if (!main) return null;
  return ARM.has(main) ? 'arm' : LEG.has(main) ? 'leg' : null;
}
/** The copy key for a side's name: "Left arm", "Right leg", or plain "Left" when the limb is unclear. */
export function sideKey(side: Side, limb: Limb) {
  const s = side === 'left' ? 'Left' : 'Right';
  return limb === 'arm' ? `side${s}Arm` as const : limb === 'leg' ? `side${s}Leg` as const : `side${s}` as const;
}
