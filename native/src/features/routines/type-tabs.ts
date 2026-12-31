import type { IconName } from '@/components/kit';
import { t } from '@/i18n/en';
import { ITEM_TYPES, byType, ownTypeName, ownTypes, type BuiltInType, type ItemType, type RoutinesState } from './model';
import type { RoutinesTab } from './nav';

/* The item types as the screens show them: their names, icons and tabs. A type of the person's own has its own tab. */

const ICON: Record<BuiltInType, IconName> = { Supplement: 'rt-pill', Peptide: 'rt-vial', Medication: 'rt-med', Enhancer: 'rt-bolt', Other: 'rt-dots' };
const NAME: Record<BuiltInType, string> = {
  Supplement: t('routinesTSupplement'), Peptide: t('routinesTPeptide'), Medication: t('routinesTMedication'), Enhancer: t('routinesTEnhancer'), Other: t('routinesTOther'),
};
const TAB: Record<BuiltInType, RoutinesTab> = { Supplement: 'supplements', Peptide: 'peptides', Medication: 'medications', Enhancer: 'boosters', Other: 'other' };
const isBuiltIn = (type: ItemType): type is BuiltInType => (ITEM_TYPES as readonly string[]).includes(type);

export const typeIcon = (type: BuiltInType) => ICON[type];
export const typeName = (type: BuiltInType) => NAME[type];
/** What stands for a type of the person's own in its circle: its first letter. */
export const typeLetter = (name: string) => name.charAt(0).toUpperCase();
/** The icon of an item's row on its tab: a tick for habits and the person's own types. */
export const rowIcon = (type: ItemType): IconName => (isBuiltIn(type) && type !== 'Other' ? ICON[type] : 'rt-checkc');
/** The tab an item of this type sits on. */
export const tabOf = (type: ItemType): RoutinesTab => (isBuiltIn(type) ? TAB[type] : type);
/** The tab's own name. */
export function tabName(s: RoutinesState, tab: RoutinesTab): string {
  switch (tab) {
    case 'routines': return t('routinesTabRoutines');
    case 'supplements': return t('routinesTabSupplements');
    case 'peptides': return t('routinesTabPeptides');
    case 'medications': return t('routinesTabMedications');
    case 'other': return t('routinesTabOther');
    case 'boosters': return t('routinesTabBoosters');
    default: return ownTypeName(s, tab) ?? t('routinesTabOther');
  }
}
/** The tabs there are now: the app's own, Boosters while there is one, then each of the person's types that has an item. */
export function routinesTabs(s: RoutinesState): RoutinesTab[] {
  return ['routines', 'supplements', 'peptides', 'medications', 'other', ...(byType(s, 'Enhancer').length ? ['boosters' as const] : []), ...ownTypes(s).map(ty => ty.id)];
}
