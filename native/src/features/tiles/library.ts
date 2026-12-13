import { t, type MessageKey } from '@/i18n/en';
import { defaultStyle, firstSize, sizesOf } from './model';
import type { PlacedTile } from './registry';
import type { LayoutEntry, TileColor, TileOptionValues, TilePageConfig, TilePageId, TileSize } from './types';

/*
 * What Add a tile offers on each page (mockup v32, tilelib.js; Will, Dec 10): Home offers every tile in the app, the other
 * tabs their own tiles plus the few from elsewhere listed in FIT, which show that tab's data or are worked out from it.
 * FIT only decides what is offered: a tile already placed stays and keeps working whatever FIT says.
 * Pure: the registry hands in every tile in the app (registry.ts allPlacedTiles), so these read no global state.
 */

type OtherPage = Exclude<TilePageId, 'home'>;
/**
 * The tiles from other tabs each tab besides Home may add, as that tab keeps them ('<tab>:<id>'). Copied from the mockup
 * whole: ids whose tile is not in the app yet (Home's new tiles, built separately) are simply not offered until they are.
 * Home only, never offered elsewhere: Next, Pinned numbers, Streaks and Quick actions, which mix every tab.
 */
export const FIT: Readonly<Record<OtherPage, readonly string[]>> = {
  training: ['home:volume', 'home:exercise', 'home:active', 'home:vo2', 'home:calendar', 'progress:training', 'progress:records'],
  food: ['home:calories', 'home:protein', 'home:water', 'home:logMeal'],
  progress: ['home:score', 'home:week', 'home:compare', 'home:steps', 'home:weight', 'home:bodyFat', 'home:weighin', 'home:eta', 'home:vo2',
    'home:sleep', 'home:sleepScore', 'home:recovery', 'home:readiness', 'home:hrv', 'home:rhr', 'home:heart', 'home:bedtime', 'home:mindful'],
  routines: ['home:nextup'],
};
/** A few tiles worth offering first on each tab, after the page's own unplaced tiles (as the mockup names them). */
export const SUGGEST: Readonly<Record<TilePageId, readonly string[]>> = {
  home: ['home:pinned', 'home:actions', 'home:streaks', 'home:compare', 'home:weighin', 'home:calendar', 'home:vo2', 'home:eta', 'home:heart', 'home:bedtime'],
  training: ['home:vo2', 'home:calendar', 'progress:training'],
  food: ['home:logMeal'],
  progress: ['home:eta', 'home:weighin', 'home:vo2', 'home:compare'],
  routines: [],
};

/** The seven category shelves Home and Progress use, in order, with their colour. Empty ones are left out. */
export const CATEGORIES = ['Today', 'Training', 'Food', 'Body', 'Recovery & Sleep', 'Routines', 'Shortcuts'] as const;
export type Category = (typeof CATEGORIES)[number];
const CATEGORY_LOOK: Record<Category, { title: MessageKey; color: TileColor }> = {
  Today: { title: 'tilesShelfToday', color: 'accent' },
  Training: { title: 'tilesShelfTraining', color: 'training' },
  Food: { title: 'tilesShelfFood', color: 'food' },
  Body: { title: 'tilesShelfBody', color: 'accent-2' },
  'Recovery & Sleep': { title: 'tilesShelfRecovery', color: 'sleep' },
  Routines: { title: 'tilesShelfRoutines', color: 'sleep' },
  Shortcuts: { title: 'tilesShelfShortcuts', color: 'accent' },
};
const isCategory = (g: string | undefined): g is Category => !!g && (CATEGORIES as readonly string[]).includes(g);
/** The shelf each Progress tile sits on. */
const PROGRESS_CATEGORY: Partial<Record<string, Category>> = {
  score: 'Today', history: 'Today', trend: 'Today', weekly: 'Today', recovery: 'Recovery & Sleep',
  weight: 'Body', bodyfat: 'Body', measure: 'Body', goal: 'Body', photos: 'Body', training: 'Training', records: 'Training',
};
/** Tabs that hold one kind of tile keep their own shelves and end with a shelf of the tiles from other tabs. */
const OWN_SHELVES: ReadonlySet<TilePageId> = new Set(['training', 'food', 'routines']);

/** The category shelf a tile sits on: Home's by its catalogue group, Progress's by kind, every other tab's by the tab. */
export function categoryOf(tile: Pick<PlacedTile, 'origin' | 'def'>): Category {
  switch (tile.origin) {
    case 'home': return isCategory(tile.def.group) ? tile.def.group : 'Today';
    case 'progress': return PROGRESS_CATEGORY[tile.def.id] ?? 'Today';
    case 'routines': return tile.def.id === 'tools' ? 'Shortcuts' : 'Routines';
    case 'food': return 'Food';
    case 'training': return 'Training';
  }
}

/** Whether Add a tile on `page` offers this tile: its own always; another tab's on Home always, elsewhere only from FIT. */
export function offers(page: TilePageId, tile: Pick<PlacedTile, 'origin' | 'key'>): boolean {
  if (tile.origin === page || page === 'home') return true;
  return FIT[page].includes(tile.key);
}

export interface LibraryShelf { name: string; title: string; color: TileColor; tiles: PlacedTile[] }

/**
 * What Add a tile offers on a page, deduplicated: every tile on Home, where same-named tiles from different tabs all show
 * (each tagged with its tab); elsewhere the page's own and its FIT list, a tile named like one already on the same shelf
 * showing once, the page's own.
 */
export function offeredTiles(page: TilePageId, all: readonly PlacedTile[]): PlacedTile[] {
  const own = all.filter(x => x.origin === page), far = all.filter(x => x.origin !== page && offers(page, x));
  if (page === 'home') return [...own, ...far];
  const seen = new Set<string>(), out: PlacedTile[] = [];
  for (const x of [...own, ...far]) {
    const k = `${categoryOf(x)}|${x.def.title.toLowerCase().replace(/[’']/g, '')}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push(x);
  }
  return out;
}

/**
 * Add a tile's shelves for a page. Home and Progress: the seven category shelves. Training, Food and Routines: their own
 * shelves (then More for a tile in none), then "From other tabs". Empty shelves are left out; in each, the tiles not on
 * the page come first. Taken once when the sheet opens, so a card keeps its place when + adds its tile.
 */
export function libraryShelves(cfg: TilePageConfig, all: readonly PlacedTile[], list: readonly LayoutEntry[]): LibraryShelf[] {
  const page = cfg.id, offered = offeredTiles(page, all), on = new Set(list.map(e => e.id));
  const ordered = (tiles: PlacedTile[]) => [...tiles.filter(x => !on.has(x.key)), ...tiles.filter(x => on.has(x.key))];
  const shelves: LibraryShelf[] = [];
  if (OWN_SHELVES.has(page) && cfg.groups?.length) {
    const own = offered.filter(x => x.origin === page), used = new Set<string>();
    for (const [name, color] of cfg.groups) {
      const tiles = own.filter(x => x.def.group === name);
      tiles.forEach(x => used.add(x.key));
      shelves.push({ name, title: name, color, tiles: ordered(tiles) });
    }
    shelves.push({ name: 'More', title: t('tilesTrayMore'), color: cfg.color, tiles: ordered(own.filter(x => !used.has(x.key))) });
    shelves.push({ name: 'Other tabs', title: t('tilesShelfOtherTabs'), color: cfg.color, tiles: ordered(offered.filter(x => x.origin !== page)) });
  } else {
    for (const c of CATEGORIES) {
      const look = CATEGORY_LOOK[c];
      shelves.push({ name: c, title: t(look.title), color: look.color, tiles: ordered(offered.filter(x => categoryOf(x) === c)) });
    }
  }
  return shelves.filter(s => s.tiles.length);
}

export interface LibraryPick { tile: PlacedTile; shelf: LibraryShelf }
const MAX_SUGGESTED = 6;
/**
 * Suggested for you: on a tab besides Home, two of its own tiles not on it yet, then that tab's picks from elsewhere; on
 * Home, its picks. Picks whose tile is not in the app yet are skipped; with none left, the first tile not on the page
 * from each shelf. Six at most.
 */
export function librarySuggested(page: TilePageId, shelves: readonly LibraryShelf[], list: readonly LayoutEntry[]): LibraryPick[] {
  const on = new Set(list.map(e => e.id)), picks = shelves.flatMap(shelf => shelf.tiles.map(tile => ({ tile, shelf })));
  const free = picks.filter(x => !on.has(x.tile.key));
  const out: LibraryPick[] = page === 'home' ? [] : free.filter(x => x.tile.origin === page).slice(0, 2);
  for (const id of SUGGEST[page]) {
    const key = page === 'home' && id.startsWith('home:') ? id.slice(5) : id;
    const hit = free.find(x => x.tile.key === key);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  if (!out.length) for (const shelf of shelves) { const hit = free.find(x => x.shelf === shelf); if (hit) out.push(hit); }
  return out.slice(0, MAX_SUGGESTED);
}

/** The tab a card names in its small tag: the tab the tile comes from, when that is not this page. */
export const originTag = (page: TilePageId, tile: PlacedTile): string => tile.origin === page ? '' : tile.cfg.label;

/** Tiles whose name, line, shelf or tab (for a tile from another tab) holds what was typed, in any case. */
export function librarySearch(page: TilePageId, shelves: readonly LibraryShelf[], query: string): LibraryPick[] {
  const q = query.trim().toLowerCase(); if (!q) return [];
  return shelves.flatMap(shelf => shelf.tiles
    .filter(x => `${x.def.title} ${x.def.sub ?? ''} ${shelf.title} ${originTag(page, x)}`.toLowerCase().includes(q))
    .map(tile => ({ tile, shelf })));
}

/**
 * What a library card starts on: the tile's entry on the page if it has one, else its own defaults. On Home a tile starts
 * small (S) wherever its style has that size, as the mockup's Home library does, so its card shows, and + adds, the tile at
 * the size Home suggests.
 */
export function libraryStart(list: readonly LayoutEntry[], tile: PlacedTile, page?: TilePageId): { style: string; size: TileSize; options: TileOptionValues } {
  const e = list.find(x => x.id === tile.key);
  if (e) return { style: e.style, size: e.size, options: { ...e.options } };
  const style = defaultStyle(tile.def);
  const size = page === 'home' && sizesOf(tile.def, style).includes('S') ? 'S' : firstSize(tile.def, style);
  return { style, size, options: {} };
}
