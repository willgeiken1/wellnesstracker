import { itemById, type BuiltInType, type Item, type ItemType, type RoutinesState } from './model';

/*
 * The library: common names to pick, so nobody has to type them. It holds plain names only. No amounts, no times, nothing
 * about what anything does, and no peptides or medications, so it never suggests a dose or a treatment (App Store 1.4.1).
 */

export interface LibraryGroup { type: BuiltInType; names: readonly string[] }
export const LIBRARY: readonly LibraryGroup[] = [
  { type: 'Supplement', names: ['Ashwagandha', 'B12', 'Calcium', 'Collagen', 'Creatine', 'Electrolytes', 'Fiber', 'Fish oil', 'Folate', 'Glycine', 'Iron', 'L-theanine', 'Magnesium',
    'Multivitamin', 'Potassium', 'Probiotic', 'Protein powder', 'Vitamin C', 'Vitamin D3', 'Vitamin K2', 'Zinc'] },
  { type: 'Enhancer', names: ['Beta-alanine', 'Caffeine', 'Citrulline', 'Pre-workout'] },
  { type: 'Other', names: ['Breathwork', 'Cold shower', 'Foam rolling', 'Journal', 'Meditate', 'Mobility', 'Morning sunlight', 'Read', 'Sauna', 'Screens off', 'Skincare', 'Stretch', 'Walk'] },
];

/** One thing picked for a routine: an item the person has, or a name from the library. */
export interface Picked { id?: string; name: string; type: ItemType }

/** The person's own item with a name, whatever its capitals. */
export const itemNamed = (s: RoutinesState, name: string): Item | undefined => { const want = name.toLowerCase(); return s.items.find(i => i.name.toLowerCase() === want); };
/** The item a pick stands for now, if there is one: saving a name to a tab, or taking it back, keeps it picked. */
export const pickedItem = (s: RoutinesState, p: Picked): Item | undefined => (p.id ? itemById(s, p.id) : undefined) ?? itemNamed(s, p.name);
/** What tells one pick from another. */
export const pickKey = (s: RoutinesState, p: Picked) => pickedItem(s, p)?.id ?? `lib:${p.name}`;
/** What a new routine is made from: the items it takes, and the names that become new items. */
export function splitPicks(s: RoutinesState, picked: readonly Picked[]): { items: string[]; picks: { name: string; type: ItemType }[] } {
  const items: string[] = [], picks: { name: string; type: ItemType }[] = [];
  for (const p of picked) { const i = pickedItem(s, p); if (i) items.push(i.id); else picks.push({ name: p.name, type: p.type }); }
  return { items, picks };
}
