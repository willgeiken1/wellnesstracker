import { useEffect, useRef, useState } from 'react';
import { subscribeMinute } from '../shell/minute';
import { useAwayStore } from '../shell/scene-away';
import { attributedDay } from './model';

/**
 * The day picked in the Food tab's strip, shared by the strip, the tiles and the sheets they open. A pick is good for the
 * day it was made on: once today moves on (4 AM, or a new time zone) it lapses and Food shows the new today without being
 * told. Leaving Food for another tab lets it go too (floating-tabs.tsx), so Food always opens on today. Burned calories
 * from Apple Health are kept here as well, in memory only, so tiles drawn by the grid can read them without each asking
 * Health again.
 */
let picked: { day: string; on: string } | null = null;
let burned: Record<string, number> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
let version = 0;

/** Today for food (it starts at 4 AM). Working it out formats a date, so it is kept until the minute or the zone changes. */
let clock = { at: '', day: '' };
export function foodToday() {
  const now = new Date(), at = `${Math.floor(now.getTime() / 60_000)}|${now.getTimezoneOffset()}`;
  if (clock.at !== at) clock = { at, day: attributedDay(now) };
  return clock.day;
}
/** The day Food shows: the one picked, or today. Never a day still to come. */
export function foodDay() {
  const today = foodToday();
  return picked && picked.on === today && picked.day < today ? picked.day : today;
}
export function pickFoodDay(day: string | null) {
  const today = foodToday(), next = day && day < today ? day : null;
  if (next) anew = false;
  if (next === (picked?.on === today ? picked.day : null)) return;
  picked = next ? { day: next, on: today } : null; version++; emit();
}

/** Burned calories by day. Health readings stay in memory for this session and are never saved or sent. */
export function setBurned(next: Record<string, number>) {
  const same = Object.keys(next).length === Object.keys(burned).length && Object.entries(next).every(([k, v]) => burned[k] === v);
  if (same) return;
  burned = next; version++; emit();
}
export const burnedOn = (day: string): number | null => burned[day] ?? null;

/* Redrawn when a day is picked and when the clock moves past the end of the day, also while the app was away. */
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  const off = subscribeMinute(cb);
  return () => { listeners.delete(cb); off(); };
};
/** Everything a reader needs, as one string: the store hands this over, never the variables above, because the compiler
 * keeps what a component reads from a module for good (that kept Food on today whatever day was tapped, until Dec 29). */
const shown = () => { const day = foodDay(); return [day, foodToday(), burned[day] ?? '', version].join('|'); };
const read = (snapshot: string, held?: string) => {
  const [at, today, kcal] = snapshot.split('|'), day = held ?? at;
  return { day, today, isToday: day === today, burned: day === at ? kcal === '' ? null : Number(kcal) : burnedOn(day) };
};
/** The picked day, today's day and whether they are the same, redrawn when either changes. */
export function useFoodDay() { return read(useAwayStore(subscribe, shown)); }

/* ---------- the day an open sheet or screen is for ---------- */
interface Hold { day: string; /** Moves this sheet to another day, for the one sheet a shortcut can land on while it is open. */ move?: (day: string) => void }
const open: Hold[] = [];
let anew = false;
/** Logging opened from outside the Food tab (Home, a shortcut) is for today: a day picked earlier in Food's strip, or a
 * Food screen still open under the new one, must not quietly take the food. Food's own entry points keep its day. When Log
 * food is already in front, the shortcut lands on that same sheet, so it moves to today itself. */
export function logForToday() {
  pickFoodDay(null);
  const front = open[open.length - 1];
  if (front?.move) front.move(foodToday()); else anew = true;
}
const opensOn = () => (anew ? undefined : open[open.length - 1]?.day) ?? foodDay();
/**
 * The day a Food sheet or pushed screen works on: the one shown when it opened, kept until it closes. The strip's day can
 * change underneath (today rolls over at 4 AM), and food must still land on the day the sheet has been showing. A sheet
 * opened from another one is for the same day. `shortcut` is for Log food, which a shortcut can ask for while it is open.
 */
export function useOpenFoodDay({ shortcut = false }: { shortcut?: boolean } = {}) {
  const [day, setDay] = useState(opensOn), hold = useRef<Hold>({ day });
  useEffect(() => { hold.current.day = day; }, [day]);
  useEffect(() => {
    const mine = hold.current;
    mine.move = shortcut ? setDay : undefined;
    open.push(mine); anew = false;
    return () => { const i = open.indexOf(mine); if (i >= 0) open.splice(i, 1); };
  }, [shortcut]);
  return read(useAwayStore(subscribe, shown), day);
}
/** For tests: back to today with nothing burned. */
export function resetFoodDay() { picked = null; burned = {}; open.length = 0; anew = false; clock = { at: '', day: '' }; version++; emit(); }
