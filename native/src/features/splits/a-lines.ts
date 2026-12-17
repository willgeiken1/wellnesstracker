import { tr, trCount } from '../workout/tr';
import type { SplitStore, SplitView } from './store';
import { dayMuscles, weekdayNames, weekdayOfToday } from './ui';

/* The split editor's words for a split and its days (split-editor-final `runLine`, `daySub`, `whenTxt`). */

/** The day marked Today: the one in progress, today's, or in Rotate in order the day that is up (a rest day too). A workout that
 *  isn't a split day marks none (mockup `nowDay`). */
export function upIndex(v: SplitView): number {
  const t = v.now;
  if (t.kind === 'live') return t.focus;
  if (t.kind === 'rest') {
    if (v.def.mode !== 'rotate' || !v.days.length) return -1;
    const at = (v.state.carry ?? v.state.ptr) % v.days.length;
    return v.days[at]?.rest ? at : t.focus;
  }
  return t.focus;
}

/** How the split runs, in one line (`runLine`): "Rotates in order · 3 days and a rest" or "Set weekdays · 4 a week". */
export function runLine(def: SplitView['def']): string {
  const n = def.days.filter(d => !d.rest).length, r = def.days.length - n;
  if (!def.days.length) return tr('saNoDays');
  if (def.mode === 'rotate') return tr('saRotates', { days: trCount('sxDayCount', n), rest: r ? (r === 1 ? tr('saAndRest') : tr('saAndRests', { n: r })) : '' });
  return tr('saWeekdaysRun', { n: def.week.filter(w => w >= 0).length });
}
/** A day's muscles for a list (`mus`): the first three, the first capitalised. */
export function musLine(store: SplitStore, names: readonly string[]): string {
  return dayMuscles(store, names).slice(0, 3).map((m, i) => i ? m.toLowerCase() : m).join(', ');
}
/** A rest day's name: its own, or Rest. */
export const restName = (name: string) => name || tr('sxRestName');
/** The weekdays a day trains on, short (`wdLine`): "Mon, Thu", or No weekday yet. */
export function wdLine(v: SplitView, index: number): string {
  const abbr = tr('splitWeekdayAbbr').split(','), o = v.def.week.map((w, k) => w === index ? k : -1).filter(k => k >= 0);
  return o.length ? o.map(k => abbr[k]).join(', ') : tr('saNoWeekday');
}
/** A day's line in the Days list (`daySub`): all its muscles, each capitalised (mockup `capLine`), or its exercise count. */
export function dayLine(store: SplitStore, v: SplitView, d: SplitView['days'][number]): string {
  if (d.rest) return tr('sxRestAndRecover');
  const names = d.exercises.map(e => e.name);
  const what = names.length ? dayMuscles(store, names).join(', ') || trCount('sxEx', names.length) : tr('sxNoExercisesYet');
  return v.def.mode === 'rotate' ? what : `${wdLine(v, d.index)} · ${what}`;
}

/** When a day comes (the v35 day page's line): Today, its number in the order (Day 4), or its weekdays (Monday, Thursday). */
export function whenLine(v: SplitView, index: number): string {
  if (v.def.mode === 'rotate') {
    const L = v.days.length, up = upIndex(v), u = up >= 0 || v.now.kind === 'live' ? up : v.state.ptr % (L || 1);
    if (index === u) return tr('saToday');
    return tr('saDayN', { n: v.days.slice(0, index + 1).filter(d => !d.rest).length });
  }
  const o = v.def.week.map((w, k) => w === index ? k : -1).filter(k => k >= 0);
  if (!o.length) return tr('saNoWeekday');
  return o.includes(weekdayOfToday(v.today)) ? tr('saToday') : o.map(k => weekdayNames()[k]).join(', ');
}
