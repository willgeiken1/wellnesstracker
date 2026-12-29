import * as Haptics from 'expo-haptics';
import type { Repository } from '../../data/repository';
import { showToast } from '../shell/toast';
import { fill } from '../tiles/ui';
import { t } from '../../i18n/en';
import { dayWord, kcalOf } from './day';
import { energyTail, energyUnitOf, type EnergyUnit } from './energy';
import { deleteFood, logCombo, meals, saveFood, undoFood, type Combo, type Food, type Undo } from './model';
import { foodToday } from './selection';
import { addDrink, litresOn, readWater, removeDrink, sizeText, waterAmt, type Container } from './water';


/* What a tap that logs does: write it, give a light tap, and say so with Undo. Copy follows the final design. */

const light = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
export const mealName = (repo: Repository, id: string) => meals(repo).find(m => m.id === id)?.name ?? '';
const lower = (s: string) => s.toLowerCase();
/** The meal in a message: dinner today, Saturday's dinner on an earlier day, so a log on another day always says so. */
const mealOn = (repo: Repository, day: string, id: string) => {
  const meal = lower(mealName(repo, id)), today = foodToday();
  return day === today ? meal : fill(t('foodMealOnDay'), { day: dayWord(day, today), meal });
};
/** The end of a water message: today, or on Saturday. */
const onDay = (day: string) => { const today = foodToday(); return day === today ? t('foodTodayLower') : fill(t('foodOnDay'), { day: dayWord(day, today) }); };
/** " · 412 kcal" (or kJ, as Settings says), or nothing when the energy is unknown. */
export const kcalTail = (kcal: number | null, u: EnergyUnit = 'kcal') => energyTail(kcal, u);
const shortName = (name: string) => name.split(',')[0];

/** Logs foods into a meal and returns the undo tokens' release. */
export function logFoods(repo: Repository, day: string, meal: string, foods: { food: Food; servings?: number }[]) {
  const ids: string[] = [];
  repo.atomic(() => { for (const f of foods) ids.push(saveFood(repo, day, meal, f.food, f.servings ?? 1).id); });
  return () => { const tokens: Undo[] = []; repo.atomic(() => { for (const id of ids) { try { tokens.push(deleteFood(repo, id)); } catch { /* already gone */ } } }); return tokens; };
}

/** Runs a write. When it fails, nothing was logged (each write is atomic), so it says so and returns false: the
 * caller keeps its sheet open with the portions, meal and day still picked, ready to try again. */
function written(write: () => void): boolean {
  try { write(); return true; } catch { showToast(t('foodCannotAdd'), { color: 'food' }); return false; }
}
/** What follows a write that landed. A failed tap or message never reads as a failed write, so nothing is logged twice. */
function announce(run: () => void) { try { light(); run(); } catch { /* the food is logged; only the message failed */ } }

/** One food, one tap: "Added chicken breast to dinner · 280 kcal", with Undo. False when nothing was logged. */
export function quickAdd(repo: Repository, day: string, meal: string, food: Food, servings = 1): boolean {
  let undo: () => Undo[] = () => [];
  if (!written(() => { undo = logFoods(repo, day, meal, [{ food, servings }]); })) return false;
  announce(() => {
    const mn = mealOn(repo, day, meal), kcal = kcalOf(food.energy_kj);
    showToast(fill(t('foodAddedTo'), { food: lower(shortName(String(food.name))), meal: mn }) + kcalTail(kcal == null ? null : kcal * servings, energyUnitOf(repo)), {
      color: 'food', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { undo(); showToast(fill(t('foodRemovedFrom'), { meal: mn }), { color: 'food' }); } } });
  });
  return true;
}
/** Several foods at once (the log sheet's tray): "Added 3 foods to lunch". False when nothing was logged. */
export function addMany(repo: Repository, day: string, meal: string, foods: { food: Food; servings: number }[]): boolean {
  if (foods.length === 1) return quickAdd(repo, day, meal, foods[0].food, foods[0].servings);
  let undo: () => Undo[] = () => [];
  if (!written(() => { undo = logFoods(repo, day, meal, foods); })) return false;
  announce(() => {
    const mn = mealOn(repo, day, meal);
    showToast(fill(t('foodAddedMany'), { count: foods.length, meal: mn }), {
      color: 'food', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { undo(); showToast(fill(t('foodRemovedFrom'), { meal: mn }), { color: 'food' }); } } });
  });
  return true;
}
/** A saved meal's total from the foods that give it, or null when none does, so an unknown total is never shown as 0. */
const comboSum = (vals: (number | null)[]) => { const k = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)); return k.length ? k.reduce((a, v) => a + v, 0) : null; };
export const comboKcal = (c: Combo): number | null => comboSum(c.foods.map(f => kcalOf(f.energy_kj)));
export const comboProtein = (c: Combo): number | null => comboSum(c.foods.map(f => (typeof f.protein_g === 'number' ? f.protein_g : null)));
/** A saved meal into a meal: "Added overnight oats to breakfast · 380 kcal". False when nothing was logged. */
export function addSaved(repo: Repository, day: string, meal: string, combo: Combo): boolean {
  const before = new Set(repo.list('food_entries').map(r => r.id));
  if (!written(() => logCombo(repo, combo, day, meal))) return false;
  announce(() => {
    const ids = repo.list('food_entries').filter(r => !before.has(r.id)).map(r => r.id), mn = mealOn(repo, day, meal);
    showToast(fill(t('foodAddedTo'), { food: lower(combo.name), meal: mn }) + kcalTail(comboKcal(combo), energyUnitOf(repo)), {
      color: 'food', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { repo.atomic(() => ids.forEach(id => { try { deleteFood(repo, id); } catch { /* gone */ } })); showToast(fill(t('foodRemovedFrom'), { meal: mn }), { color: 'food' }); } } });
  });
  return true;
}
/** Takes a food off a meal, with Undo that puts it back. */
export function removeFood(repo: Repository, id: string, meal: string) {
  const day = String(repo.get('food_entries', id)?.data.day ?? foodToday()), token = deleteFood(repo, id);
  showToast(fill(t('foodRemovedNamed'), { meal: mealOn(repo, day, meal) }), { color: 'food', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { undoFood(repo, token); } } });
}

/** One container, one tap: "Added Glass, 8 oz · 57 oz today" (or "on Saturday"), with Undo. */
export function addWater(repo: Repository, day: string, what: { c: Container } | { oz: number }) {
  const { drink, undo } = addDrink(repo, day, what); light();
  const s = readWater(repo), u = s.unit;
  const name = 'c' in what ? what.c.name : t('foodWaterOther');
  showToast(fill(t('foodWaterAdded'), { name, size: sizeText(drink.oz, u), total: waterAmt(litresOn(s, day), u), when: onDay(day) }), {
    color: 'water', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { undo(); const n = readWater(repo); showToast(fill(t('foodWaterGone'), { name, total: waterAmt(litresOn(n, day), n.unit), when: onDay(day) }), { color: 'water' }); } } });
}
/** Takes a drink off a day: "Removed Glass · 49 oz", with Undo. */
export function dropWater(repo: Repository, day: string, id: string) {
  const { drink, undo } = removeDrink(repo, day, id); if (!drink) return;
  const s = readWater(repo);
  showToast(fill(t('foodWaterRemoved'), { name: drink.name, total: waterAmt(litresOn(s, day), s.unit), when: onDay(day) }), {
    color: 'water', ms: 4200, action: { label: t('foodUndoBtn'), onAction: () => { undo(); const n = readWater(repo); showToast(fill(t('foodWaterBack'), { name: drink.name, total: waterAmt(litresOn(n, day), n.unit), when: onDay(day) }), { color: 'water' }); } } });
}
