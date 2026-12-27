import type { ReactNode } from 'react';
import type { ThemeColors, ThemeMode } from '@/design/tokens';

/** The three tile sizes: S is half a row, M a full row, L a full row and taller. */
export type TileSize = 'S' | 'M' | 'L';
/** The pages that are made of tiles. */
export type TilePageId = 'home' | 'training' | 'food' | 'progress' | 'routines';
/** A colour token name from the theme (training, food, sleep, accent, ...). */
export type TileColor = keyof ThemeColors;

/** One choice of an option: its stored value, its full label (VoiceOver, the section sheet) and an optional short label for the segmented row. */
export type TileChoice = readonly [value: string, label: string, short?: string];
/** Something a person can pick for a tile (what it shows, a range): one of its choices. The first choice is the default. */
export interface TileSingleOption { id: string; label: string; choices: readonly TileChoice[]; multi?: undefined }
/**
 * Several choices picked at once (Pinned numbers' numbers, Quick actions' buttons), kept as a comma list of choice values in
 * the order they were picked. Between `min` and `max` of them; `def` is the list a new tile starts with.
 */
export interface TileMultiOption { id: string; label: string; choices: readonly TileChoice[]; multi: true; min: number; max: number; def: string }
export type TileOption = TileSingleOption | TileMultiOption;
export type TileOptionValues = Record<string, string>;

export interface TileFrameSize { w: number; h: number }
/** What a tile renderer is given. Draw only inside `body`; colours come from `colors` (the tile's own colour is `tint`). */
export interface TileRenderProps {
  /** The tab the tile comes from, and its id there: a tile drawn on another page gets the same as on its own tab. */
  page: TilePageId;
  id: string;
  /** The page the tile is placed on, when that is not its own tab (Food's Calories on Home: page 'food', host 'home'). */
  host?: TilePageId;
  size: TileSize;
  /** The style key (see TileDef.versions); 'A' for a tile with one style. */
  style: string;
  options: TileOptionValues;
  /** The whole tile. */
  frame: TileFrameSize;
  /** The box under the header (or the whole tile less 16 pt padding when the tile draws its own header). */
  body: TileFrameSize;
  colors: ThemeColors;
  tint: string;
  mode: ThemeMode;
  reduceMotion: boolean;
  /** True while the page is in edit mode: controls inside a tile step aside so a tap customizes the tile. */
  editing: boolean;
  /** True when drawn small inside the tile tray or the customize sheet: no live controls, no entrance motion. */
  preview: boolean;
  /** The page's TileGrid `refresh`: changes when what the headers say may have changed. */
  refresh?: string;
}
export type TileRenderer = (props: TileRenderProps) => ReactNode;
/** One renderer for every size, or one per size. */
export type TileRender = TileRenderer | Partial<Record<TileSize, TileRenderer>>;

/** One look of a tile (Home's tiles have several: Dial, Rings, Trend ...). */
export interface TileStyle {
  key: string;
  name: string;
  sizes?: readonly TileSize[];
  options?: readonly TileOption[];
  render: TileRender;
  meta?: (props: TileRenderProps) => string;
  /** Listed under "Depth styles" in the Home tray. */
  depth?: boolean;
}

/** A tap's VoiceOver label that changes with the tile's data: read when it changes, as a cover is. */
export interface TileLiveLabel {
  subscribe: (onChange: () => void) => () => void; get: () => string;
  /** The label says the whole tile, so it stands in place of "<title>. <label>" (a tile whose title fits only one state). */
  whole?: boolean;
  /** A short name for the tap's VoiceOver action, when the label itself is long. */
  action?: () => string;
  /** More VoiceOver actions for controls inside the tile, which the tile's one button hides (the Split tile's track). */
  more?: () => { name: string; label: string }[];
  /** Runs one of `more`'s actions by its name. */
  run?: (name: string) => void;
}
export interface TileDef {
  id: string;
  title: string;
  /** The line under the title in the tray. */
  sub: string;
  icon: string;
  color: TileColor;
  /** Tray section, matched to the page's groups. */
  group?: string;
  sizes: readonly TileSize[];
  /** The size the tray starts on. */
  size?: TileSize;
  options?: readonly TileOption[];
  render: TileRender;
  /** Short text at the right of the header; hidden on small tiles unless metaS. */
  meta?: (props: TileRenderProps) => string;
  metaS?: boolean;
  /** false: the engine draws no header, the tile draws its own. */
  head?: boolean;
  /** Full-width sizes whose height follows what the tile shows, rather than the size's fixed frame (the Split tile ends
   * after its track). At these sizes the body must not stretch: no `flex: 1` and no `marginTop: 'auto'` at its root. */
  fit?: readonly TileSize[];
  /** Optional styles; without them the tile is its own single style. */
  versions?: readonly TileStyle[];
  /** The style a newly added tile starts in (default: the first). */
  style?: string;
  /** What a tap does, for VoiceOver ("Open the plan"); a live label follows what the tile shows ("Edit Upper Lower"). */
  label?: string | TileLiveLabel;
  /** What a tap opens. The page packet wires this to its routes. */
  open?: (options: TileOptionValues, at?: TileOpenAt) => void;
  /** A cover over the tile's figures (Hide numbers): while covered, a tap shows them instead of opening the tile. */
  cover?: TileCover;
  /** More of the tile's own controls under its sizes in the customize sheet (the Split tile's Change split). */
  editExtra?: (props: { close: () => void }) => ReactNode;
}

/** Where a tap came from: the page the tile is placed on, which may not be its own tab. */
export interface TileOpenAt { host: TilePageId }

/** An outside store that says when a tile's figures are covered, what VoiceOver says then, and how a tap shows them. */
export interface TileCover {
  subscribe: (listener: () => void) => () => void;
  /** Whether it is covered now, for a tile with these options (a tile may show weight or energy for some options only). */
  covered: (options?: TileOptionValues) => boolean;
  /** The tile's label while covered, from its title ("Weight hidden. Show numbers"). */
  label: (title: string) => string;
  reveal: () => void;
  /** What the engine draws over the tile while covered, for a tile whose own body does not draw its cover (a tile from
   * another tab under the page's cover). */
  overlay?: (props: { colors: ThemeColors; w: number; h: number }) => ReactNode;
}

/** [id, size, style key?, options?] the compact form a default layout is written in. */
export type TileDefault = readonly [id: string, size: TileSize, style?: string, options?: TileOptionValues];

export interface TilePageConfig {
  id: TilePageId;
  /** Page name used in copy: "On Training", "Remove from Training". */
  label: string;
  /** Colour token for the tray's tile icons and the empty state. */
  color: TileColor;
  /** Tray sections in order: [name, colour]. */
  groups?: readonly (readonly [string, TileColor])[];
  /** Tray intro line. */
  intro?: string;
  defaults: readonly TileDefault[];
  tiles: readonly TileDef[];
  /** Tiles that joined the starting layout after layouts were already saved on phones (see TileArrival). */
  arrivals?: readonly TileArrival[];
  /** Home keeps its own tray copy, filter chips and tile frame; every other page uses the page variant. */
  variant?: 'page' | 'home';
}

/**
 * A tile added to a page's starting layout in a later build. A layout saved before `rev` gets it once, on load, so an
 * existing install has it too; a layout saved at `rev` or later is left as the person keeps it (a tile they removed stays
 * in the tray). It goes in after `after` when that tile is on the page, otherwise first.
 */
export interface TileArrival { id: string; rev: number; size?: TileSize; style?: string; after?: string }

/** One tile on a page: which tile, its size, style and options. */
export interface LayoutEntry { id: string; size: TileSize; style: string; options: TileOptionValues }
export interface TilePos { x: number; y: number; w: number; h: number }
