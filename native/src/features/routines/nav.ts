import { useState } from 'react';
import { router } from 'expo-router';
import type { Picked } from './library';
import type { ItemType, OwnTypeId } from './model';

/** What a sheet asks the pick sheet for: one name from the library, or the picks of a new routine, starting on one side. */
export type PickAsk = { kind: 'one'; done: (name: string, type: ItemType) => void } | { kind: 'many'; from: 'mine' | 'library'; picked: readonly Picked[]; done: (picked: Picked[]) => void };
let pickAsk: PickAsk | null = null;
/** What the pick sheet was opened for. None when it was opened cold, by a link. */
export const pickAsked = () => pickAsk;
/** The same, held for as long as the sheet is open. */
export const usePickAsked = () => useState(pickAsked)[0];

/** Where the Routines screens and sheets live. */
export const routinesRoutes = {
  /** The Routines tab itself (from a tile placed on another tab). */
  tab: () => router.navigate('/routines'),
  detail: (routine: string) => router.push({ pathname: '/routines/detail', params: { routine } }),
  reorder: () => router.push('/routines/reorder'),
  history: (routine = 'all') => router.push({ pathname: '/routines/history', params: { routine } }),
  add: (p: { type?: string; routine?: string } = {}) => router.push({ pathname: '/routines/add', params: p }),
  /** An item, opened in the Add item sheet with what it has: change it, or remove it. */
  edit: (item: string) => router.push({ pathname: '/routines/add', params: { edit: item } }),
  /** The pick sheet: one name from the library, or any number from the tabs and the library. */
  pick: (ask: PickAsk) => { pickAsk = ask; router.push('/routines/pick'); },
  converter: (p: { from?: 'add-item'; amt?: string; unit?: string } = {}) => router.push({ pathname: '/routines/converter', params: p }),
  pause: (routine?: string) => router.push({ pathname: '/routines/pause', params: routine ? { routine } : {} }),
  newRoutine: () => router.push('/routines/new'),
};
/** Puts a sheet or screen away: back to what opened it, or to the Routines tab when it was opened cold. */
export function closeRoutines() { if (router.canGoBack()) router.back(); else router.replace('/routines'); }

/* The tab's text tabs. Kept here so a tile (Supplies, Peptides, Medications) can open one. */
export type RoutinesTab = 'routines' | 'supplements' | 'peptides' | 'medications' | 'other' | 'boosters' | OwnTypeId;
let tab: RoutinesTab = 'routines';
const listeners = new Set<() => void>();
export const routinesTab = {
  get: () => tab,
  set(next: RoutinesTab) { if (next === tab) return; tab = next; listeners.forEach(l => l()); },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};
