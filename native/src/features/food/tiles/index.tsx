import { useEffect } from 'react';
import type { Repository } from '@/data/repository';
import { t } from '@/i18n/en';
import { implementTile, implementTileFeed, type TileFeedProps } from '../../tiles/registry';
import { useTileRepository } from '../../tiles/use-tiles';
import type { TileRenderProps } from '../../tiles/types';
import { fill } from '../../tiles/ui';
import { mealName } from '../actions';
import { dayView, nextMealId } from '../day';
import { foodRoutes } from '../nav';
import { attributedDay } from '../model';
import { burnedOn, foodDay, useFoodDay } from '../selection';
import { useFoodRevision } from '../use-food-revision';
import { FOOD_TILES, dayLabel, tile, weekOf } from './tiles';
import { energyUnitOf, enNum, enText } from '../energy';
import { loadSettingsPrefs } from '@/features/settings/prefs-model';

/* Registers the Food tab's twelve tiles with the tile engine: what each draws, the grey text in its header and what a tap opens. */

let repo: Repository | null = null;
/** The Food tab hands its repository over so header text, worked out outside React, reads the same data. */
export function setFoodTileRepo(next: Repository | null) { repo = next; }

const sel = () => { const day = foodDay(), today = attributedDay(); return { day, today, isToday: day === today }; };
const view = () => { const s = sel(); return repo ? dayView(repo, s.day, { today: s.today, burned: burnedOn(s.day) }) : null; };
const next = () => repo ? nextMealId(dayView(repo, attributedDay())) : undefined;
const label = () => dayLabel(sel());
const wk = () => repo ? loadSettingsPrefs(repo).units.week : undefined;
const toNutrition = () => foodRoutes.nutrition();
const toLog = () => foodRoutes.log(next());

const META: Record<keyof typeof FOOD_TILES, (p: TileRenderProps) => string> = {
  cal: label, macros: label, water: label, window: label,
  protein: p => p.options.view === 'meal' ? t('foodFortyAMeal') : label(),
  meals: () => { const v = view(), s = sel(); return v && s.isToday ? fill(t('foodNOfLogged'), { n: v.logged, m: v.meals.length }) : label(); },
  week: () => weekOf(sel().day, wk()),
  micros: p => p.options.show === 'limit' ? t('foodLimits') : label(),
  streak: () => t('foodLast5Weeks'),
  quick: () => repo ? fill(t('foodAddsTo'), { meal: mealName(repo, next()!).toLowerCase() }) : '',
  net: p => p.options.range === 'week' ? weekOf(sel().day, wk()) : label(),
  fits: () => { const v = repo ? dayView(repo, attributedDay()) : null; return !v ? '' : v.left == null ? enText(t('foodKcalUnknown'), energyUnitOf(repo)) : v.left > 0 ? fill(enText(t('foodKcalLeftMeta'), energyUnitOf(repo)), { v: enNum(v.left, energyUnitOf(repo)) }) : t('foodGoalReached'); },
};
const OPEN: Record<keyof typeof FOOD_TILES, () => void> = {
  cal: toNutrition, macros: toNutrition, protein: toNutrition, week: toNutrition, micros: toNutrition, net: toNutrition,
  meals: toLog, streak: toLog, quick: toLog,
  water: () => foodRoutes.water(),
  window: () => { const v = view(); const m = v?.meals.find(x => !x.empty) ?? v?.meals[0]; if (m) foodRoutes.meal(m.id); },
  fits: () => foodRoutes.saved(next()),
};

/** What the headers above read (the picked day, the meals logged, the next meal, today's kcal left, the units), as one
 * string. `_revision` is the repository's, so a save is read again, as the Food tab's own reads are. */
function headKey(r: Repository, day: string, today: string, _revision: number) {
  const shown = dayView(r, day, { today }), now = dayView(r, today, { today }), nx = nextMealId(now);
  return [day, today, shown.logged, shown.meals.length, nx, mealName(r, nx), now.left ?? '', energyUnitOf(r), loadSettingsPrefs(r).units.week].join('|');
}

function Live({ repo: r, refresh }: TileFeedProps & { repo: Repository }) {
  const revision = useFoodRevision(r), { day, today } = useFoodDay();
  const key = headKey(r, day, today, revision);
  // The repository goes over before the page hears of the change, so the headers it works out again read it.
  useEffect(() => { setFoodTileRepo(r); refresh?.(key); }, [r, key, refresh]);
  return null;
}
/** A Food tile on another tab (Log a meal on Food's own shelf aside, Calories or Water on Home) works out its header and
 * what a tap opens from the repository the Food tab hands over; the page holding it hands it over in the tab's place,
 * and has the tile's header worked out again when the picked day or the food logged changes, as the Food tab does. */
export function FoodTileFeed({ refresh }: TileFeedProps) {
  const r = useTileRepository();
  return r ? <Live repo={r} refresh={refresh} /> : null;
}

let done = false;
/** Builds every Food tile once, before the tab first draws. */
export function registerFoodTiles() {
  if (done) return; done = true;
  implementTileFeed('food', FoodTileFeed);
  for (const id of Object.keys(FOOD_TILES) as (keyof typeof FOOD_TILES)[]) implementTile('food', id, { render: tile(FOOD_TILES[id]), meta: META[id], open: OPEN[id] });
}
registerFoodTiles();
