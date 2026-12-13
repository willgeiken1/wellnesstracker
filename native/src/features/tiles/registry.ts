import { foodTiles } from './catalog/food';
import { homeTiles } from './catalog/home';
import { progressTiles } from './catalog/progress';
import { routinesTiles } from './catalog/routines';
import { trainingTiles } from './catalog/training';
import { isPending } from './pending';
import type { ComponentType } from 'react';
import type { TileCover, TileDef, TileOpenAt, TileOptionValues, TilePageConfig, TilePageId, TileRender, TileRenderProps, TileSize } from './types';

const pages = new Map<TilePageId, TilePageConfig>();
for (const cfg of [homeTiles, trainingTiles, foodTiles, progressTiles, routinesTiles]) pages.set(cfg.id, cfg);
/** Bumped whenever a page's configuration changes, so what is worked out from every catalogue is worked out again. */
let revision = 0;

/** A page's tile configuration: its catalogue, tray sections and starting layout. */
export function tilePage(id: TilePageId): TilePageConfig {
  const cfg = pages.get(id);
  if (!cfg) throw new Error(`No tiles are registered for ${id}`);
  return cfg;
}
export const tilePageIds = () => [...pages.keys()];
/** Whether a route param names a page that has tiles. */
export const isTilePage = (p: unknown): p is TilePageId => typeof p === 'string' && (tilePageIds() as string[]).includes(p);

/** Registers (or replaces) a whole page configuration. */
export function registerTilePage(cfg: TilePageConfig): void { pages.set(cfg.id, cfg); revision++; }

export interface TileImplementation {
  render?: TileRender;
  meta?: (props: TileRenderProps) => string;
  open?: (options: TileOptionValues, at?: TileOpenAt) => void;
  label?: TileDef['label'];
  cover?: TileCover;
  editExtra?: TileDef['editExtra'];
  /** For a tile with styles: the renderer and meta of each style by key. */
  styles?: Record<string, { render: TileRender; meta?: (props: TileRenderProps) => string }>;
}
/**
 * How a page packet builds a tile from its own folder: replaces the tile's pending renderer (and adds meta and what
 * a tap opens). Call it once at module load, before the page draws. Unknown pages or tiles throw, so a typo shows in tests.
 */
export function implementTile(page: TilePageId, id: string, impl: TileImplementation): void {
  const cfg = tilePage(page), at = cfg.tiles.findIndex(d => d.id === id);
  if (at < 0) throw new Error(`No ${id} tile on ${page}`);
  const def = cfg.tiles[at];
  const versions = def.versions?.map(v => impl.styles?.[v.key] ? { ...v, ...impl.styles[v.key] } : v);
  const next: TileDef = { ...def, ...(impl.render ? { render: impl.render } : null), ...(impl.meta ? { meta: impl.meta } : null),
    ...(impl.open ? { open: impl.open } : null), ...(impl.label ? { label: impl.label } : null),
    ...(impl.cover ? { cover: impl.cover } : null), ...(impl.editExtra ? { editExtra: impl.editExtra } : null), ...(versions ? { versions } : null) };
  const tiles = cfg.tiles.slice(); tiles[at] = next;
  pages.set(page, { ...cfg, tiles });
  revision++;
}

/** Tiles (and styles) on a page still drawn by a pending stub, for a packet's own checklist. */
export function pendingTiles(page: TilePageId): string[] {
  return tilePage(page).tiles.flatMap(d => d.versions?.length
    ? d.versions.filter(v => isPending(v.render) || (typeof v.render === 'object' && (['S', 'M', 'L'] as TileSize[]).some(z => isPending((v.render as Record<string, unknown>)[z])))).map(v => `${d.id}:${v.key}`)
    : isPending(d.render) ? [d.id] : []);
}

/* ---------- the one tile registry: every tile in the app, as any page names it ----------
   A page holds its own tiles by their own ids ('cal' on Food) and any other tab's tile as '<tab>:<id>' ('food:cal' on Home,
   'home:volume' on Training). A tile from another tab draws, taps, sizes and edits exactly as on its own tab: it keeps that
   tab's configuration and catalogue entry. Which of them Add a tile offers is library.ts's business, not this one's. */

/** The order tabs are read in, wherever every tab's tiles are listed. */
export const TILE_PAGE_ORDER: readonly TilePageId[] = ['home', 'training', 'food', 'progress', 'routines'];
const isPageId = (p: string): p is TilePageId => (TILE_PAGE_ORDER as readonly string[]).includes(p);

/** The id a page keeps another tab's tile under. */
export const foreignTileId = (origin: TilePageId, id: string) => `${origin}:${id}`;
/** The tab and own id in '<tab>:<id>', or null for a page's own id. */
export function splitTileId(id: string): { origin: TilePageId; id: string } | null {
  const at = id.indexOf(':');
  if (at <= 0) return null;
  const origin = id.slice(0, at);
  return isPageId(origin) ? { origin, id: id.slice(at + 1) } : null;
}

/** A tile as one page holds it. */
export interface PlacedTile {
  /** Its id in the page's layout: its own id on its own tab, '<tab>:<id>' anywhere else. */
  key: string;
  /** The tab the tile comes from. */
  origin: TilePageId;
  /** That tab's configuration and catalogue entry: the tile draws, tints and finds its units and goals as it does there. */
  cfg: TilePageConfig;
  def: TileDef;
  /** The cover over its figures on this page (Home's Hide numbers), if any. */
  cover?: TileCover;
}

/* Tabs whose tiles are built lazily (their packet is loaded with the tab) say here how to build them, so another page can
   draw one of their tiles before that tab is ever opened. */
const builders = new Map<TilePageId, () => void>();
const built = new Set<TilePageId>();
/** How a tab's tiles are built when another page needs them first (the app root sets this for lazily loaded tabs). */
export function onTilesNeeded(page: TilePageId, build: () => void) { builders.set(page, build); built.delete(page); }
function ensureBuilt(page: TilePageId) {
  if (built.has(page)) return;
  built.add(page);
  builders.get(page)?.();
}

/* A page can cover other tabs' tiles it holds (Home's Hide numbers), by their '<tab>:<id>'. */
type HostCover = (key: string) => TileCover | undefined;
const hostCovers = new Map<TilePageId, HostCover>();
/** Gives a page's cover to the tiles from other tabs it holds (Home: those that show weight or energy). */
export function implementHostCover(page: TilePageId, cover: HostCover) { hostCovers.set(page, cover); revision++; }

/* A tab's tiles may read data its own screen works out (Progress) or hands over (Food's repository, the Routines store).
   The tab registers a small component that keeps that data live, and any other page holding one of its tiles mounts it. */
/** What the page hands a tab's feed. `refresh` (a page's grid; Add a tile's previews pass none) takes a string that changes
 * when what the tab's tile headers say may have changed; the page then works those headers out again, as its own TileGrid
 * `refresh` does for its own tiles. */
export interface TileFeedProps { refresh?: (key: string) => void }
const feeds = new Map<TilePageId, ComponentType<TileFeedProps>>();
/** The component that keeps a tab's tile data live while another page shows one of its tiles. */
export function implementTileFeed(page: TilePageId, feed: ComponentType<TileFeedProps>) { feeds.set(page, feed); }
export const tileFeed = (page: TilePageId): ComponentType<TileFeedProps> | undefined => feeds.get(page);

function place(page: TilePageId, origin: TilePageId, def: TileDef): PlacedTile {
  const own = origin === page, cfg = tilePage(origin);
  const cover = own ? def.cover : hostCovers.get(page)?.(foreignTileId(origin, def.id));
  return { key: own ? def.id : foreignTileId(origin, def.id), origin, cfg, def, ...(cover ? { cover } : null) };
}
const placedCache = new Map<string, { rev: number; tile: PlacedTile | undefined }>();
/** The tile a page's layout id names: its own, or another tab's under '<tab>:<id>'. Undefined for an id no catalogue has.
 * The same object comes back until a catalogue changes, so a memoized tile does not draw again for nothing. */
export function placedTile(page: TilePageId, id: string): PlacedTile | undefined {
  const k = `${page}\u0000${id}`, hit = placedCache.get(k);
  if (hit && hit.rev === revision) return hit.tile;
  const far = splitTileId(id);
  if (far && far.origin !== page) ensureBuilt(far.origin);
  const tile = resolve(page, id);
  placedCache.set(k, { rev: revision, tile });
  return tile;
}
function resolve(page: TilePageId, id: string): PlacedTile | undefined {
  const far = splitTileId(id);
  if (!far) { const def = tilePage(page).tiles.find(d => d.id === id); return def ? place(page, page, def) : undefined; }
  if (far.origin === page) return undefined;
  const def = tilePage(far.origin).tiles.find(d => d.id === far.id);
  return def ? place(page, far.origin, def) : undefined;
}

const everyCache = new Map<TilePageId, { rev: number; tiles: readonly PlacedTile[]; deck: TilePageConfig }>();
function every(page: TilePageId) {
  const hit = everyCache.get(page);
  if (hit && hit.rev === revision) return hit;
  const own = tilePage(page);
  const tiles = [page, ...TILE_PAGE_ORDER.filter(p => p !== page)].flatMap(o => tilePage(o).tiles.map(d => place(page, o, d)));
  // The page as the layout model sees it: its own tiles, then every other tab's under the id the page keeps it by.
  const deck: TilePageConfig = { ...own, tiles: tiles.map(x => x.key === x.def.id ? x.def : { ...x.def, id: x.key }) };
  const next = { rev: revision, tiles, deck };
  everyCache.set(page, next);
  return next;
}
/** Every tile in the app as a page names it: the page's own first, then each other tab's in tab order. */
export function allPlacedTiles(page: TilePageId): readonly PlacedTile[] {
  // These are drawn (Add a tile's previews), so every tab's tiles are built first.
  for (const p of TILE_PAGE_ORDER) if (p !== page) ensureBuilt(p);
  return every(page).tiles;
}
/**
 * The page's configuration with every tile it can hold: its own, then every other tab's under '<tab>:<id>'. The layout
 * model (cleaning a saved layout, adding, resizing, customizing) reads this, so a tile from another tab keeps working on
 * any page it was placed on, whatever Add a tile offers today. Catalogue data only: nothing here is drawn.
 */
export const tileDeck = (page: TilePageId): TilePageConfig => every(page).deck;
