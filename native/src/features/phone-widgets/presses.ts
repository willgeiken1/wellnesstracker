import type { Repository } from '@/data/repository';
import { attributedDay } from '@/features/food/model';
import { dayOfDrink, putDrink, removeDrink, WATER_ICONS, type WaterIconName } from '@/features/food/water';

/*
 * What the Home Screen's Water widget did while the app was away (modules/insight-live-activity). Each tap is its own
 * file in the storage the app shares with its widgets, with an id made at the tap. The app saves it to the water log
 * and notes the id in the same step, then the file goes. A tap can therefore arrive twice (the app closed between the
 * two) and still count once.
 */

/** One tap on a widget button (InsightWidgetPress in Swift). */
export interface WidgetPress {
  id: string; type: 'water' | 'undo';
  /** The account the widget showed (widgetAccount), so a tap is never saved to another one. */
  account: string;
  /** When it was tapped, in milliseconds. */
  at: number;
  /** water: the drink. */
  container?: string; name?: string; oz?: number; icon?: string;
  /** undo: the tap it takes back. */
  target?: string;
}

const ACCOUNT_KEY = 'phoneWidgetAccount', SAVED_KEY = 'phoneWidgetSaved';
/** Ids kept: far more than could wait at once. */
const KEEP = 300;

/** The made-up name this account goes by in the storage shared with the widgets, or null before it has one. Never the
 * account's own id. Kept with the account's data, so it is gone once that is erased. */
export function savedWidgetAccount(repo: Repository): string | null {
  const v = repo.localGet<{ owner?: unknown; key?: unknown }>(ACCOUNT_KEY);
  return v && v.owner === repo.owner && typeof v.key === 'string' && v.key ? v.key : null;
}
export function widgetAccount(repo: Repository): string {
  const saved = savedWidgetAccount(repo);
  if (saved) return saved;
  const key = Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')).join('');
  repo.localSave(ACCOUNT_KEY, { owner: repo.owner, key });
  return key;
}

const savedIds = (repo: Repository): string[] => { const v = repo.localGet<unknown>(SAVED_KEY); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; };
/** The taps saved so far, newest last: the widgets leave these out of what they add to the app's own total. */
export const savedPresses = (repo: Repository, count = 60) => savedIds(repo).slice(-count);

const drinkId = (press: string) => `widget-${press}`;
const usable = (p: WidgetPress) => !!p && typeof p.id === 'string' && !!p.id && Number.isFinite(p.at) && (p.type === 'water' || p.type === 'undo');

/**
 * Saves the taps that belong to this account, oldest first, and returns the ids that are done with. Taps for another
 * account are left for it. A save that fails throws, and the taps from there on stay for the next try.
 */
export function savePresses(repo: Repository, presses: readonly WidgetPress[], done: (id: string) => void = () => {}): string[] {
  const account = savedWidgetAccount(repo), out: string[] = [];
  if (!account) return out;
  const mine = presses.filter(p => usable(p) && p.account === account).sort((a, b) => a.at - b.at || (a.type === b.type ? 0 : a.type === 'water' ? -1 : 1));
  for (const p of mine) {
    repo.atomic(() => {
      const ids = savedIds(repo);
      if (ids.includes(p.id)) return;
      const also: string[] = [];
      if (p.type === 'water') {
        if (typeof p.oz === 'number' && p.oz > 0 && p.oz < 1000) {
          putDrink(repo, attributedDay(new Date(p.at)), { id: drinkId(p.id), c: p.container ?? null, name: p.name || 'Water', oz: p.oz, at: p.at,
            icon: WATER_ICONS.includes(p.icon as WaterIconName) ? p.icon as WaterIconName : 'glass' });
        }
      } else if (p.target) {
        const id = drinkId(p.target), day = dayOfDrink(repo, id);
        if (day) removeDrink(repo, day, id);
        // Taken back before it was saved: it is noted as saved, so it never goes in.
        else if (!ids.includes(p.target)) also.push(p.target);
      }
      repo.localSave(SAVED_KEY, [...ids, ...also, p.id].slice(-KEEP));
    });
    out.push(p.id);
    done(p.id);
  }
  return out;
}
