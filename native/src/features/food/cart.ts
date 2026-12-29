import { useSyncExternalStore } from 'react';
import { kcalOf } from './day';
import type { Food } from './model';

/**
 * The Log food sheet's tray. While that sheet is open, the sheets it opens (a food's details, the barcode, Quick add,
 * Saved meals) put what they pick here instead of logging it straight away, and the sheet logs the lot in one go.
 * In memory only: it lasts as long as the sheet. A link can open a second Log food sheet over the first one, so each sheet
 * has its own tray: the one in front takes the food, and the one under it is as it was when that closes.
 */
export interface CartItem { key: string; food: Food; servings: number; name: string; kcal: number | null; p: number | null }
interface Cart { id: number; meal: string; items: CartItem[] }

let carts: Cart[] = [], made = 0;
const front = (): Cart | null => carts[carts.length - 1] ?? null;
const change = (next: Partial<Cart>) => { const cart = front(); if (!cart) return; carts = [...carts.slice(0, -1), { ...cart, ...next }]; emit(); };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
/** One food at a number of servings, as a line in the tray. */
export function cartItem(key: string, food: Food, servings = 1): CartItem {
  const kcal = kcalOf(food.energy_kj), p = num(food.protein_g);
  return { key, food, servings, name: String(food.name ?? ''), kcal: kcal == null ? null : kcal * servings, p: p == null ? null : p * servings };
}

/** Opens a tray in front of any other, and gives back what closes it. */
export function openCart(meal: string) {
  const id = ++made;
  carts = [...carts, { id, meal, items: [] }]; emit();
  return () => { carts = carts.filter(c => c.id !== id); emit(); };
}
/** Closes every tray. */
export function closeCart() { if (!carts.length) return; carts = []; emit(); }
/** The open tray, or null when the Log food sheet is not open. */
export const currentCart = (): Readonly<Cart> | null => front();
export function setCartMeal(meal: string) { if (front()?.meal !== meal) change({ meal }); }
export function addToCart(items: CartItem[]) { if (items.length) change({ items: [...front()?.items ?? [], ...items] }); }
/** Takes off every line added under a key (a food, or all of a saved meal's foods). */
export function removeFromCart(key: string) { change({ items: front()?.items.filter(i => i.key !== key) ?? [] }); }
export function removeCartAt(index: number) { change({ items: front()?.items.filter((_, i) => i !== index) ?? [] }); }
export const inCart = (key: string) => !!front()?.items.some(i => i.key === key);
/** The tray's energy and protein. A total none of the foods gave is unknown (null), never 0. */
export function cartTotals(items: readonly CartItem[]) {
  const total = (key: 'kcal' | 'p') => items.some(i => i[key] != null) ? items.reduce((a, i) => a + (i[key] ?? 0), 0) : null;
  const kcal = total('kcal'), p = total('p');
  return { kcal, p: p == null ? null : Math.round(p) };
}

/** The tray, redrawn on every change. The store hands the tray over itself: read beside the hook, the compiler would keep it. */
export const useCart = (): Readonly<Cart> | null => useSyncExternalStore(subscribe, front, front);
