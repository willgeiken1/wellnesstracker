import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Pressable, Text } from 'react-native';
import { AuthContext, type AuthState } from '../src/auth/provider';
import { ThemeProvider } from '../src/design/theme-provider';
import type { Repository } from '../src/data/repository';
import { attributedDay, meals, saveFood } from '../src/features/food/model';
import { dayView } from '../src/features/food/day';
import { readWater, litresOn } from '../src/features/food/water';
import { pickFoodDay } from '../src/features/food/selection';
import {
  configureTileRoutes, configureTileToast, implementTile, implementTileFeed, loadTileLayout, onTilesNeeded, placedTile, resetTileStores,
  tileEdit, tilePage, tileStoreFor, type TilePageId, type TileRenderProps, type TileStorage,
} from '../src/features/tiles';
import { FIT, SUGGEST, libraryShelves, librarySearch, libraryStart, librarySuggested, offeredTiles } from '../src/features/tiles/library';
import { firstSize, sizesOf } from '../src/features/tiles/model';
import { allPlacedTiles, type PlacedTile } from '../src/features/tiles/registry';
import { TileEditorSheet } from '../src/features/tiles/editor/editor-sheet';
import { TileGrid } from '../src/features/tiles/tile-grid';
import { TileTraySheet } from '../src/features/tiles/tray-sheet';
import { memoryRepository } from './workout-repository';
import { setFoodTileRepo } from '../src/features/food/tiles';
import '../src/features/routines/tiles';
import '../src/features/progress/tiles';
import { ProgressTileFeed } from '../src/features/progress/tiles/feed';
import { publishProgress, readProgress, resetProgressStore, setPageRange } from '../src/features/progress/store';
import { toggleDone } from '../src/features/routines/actions';
import { byType, isDone, nextItem, nowOf, rById, todayItems } from '../src/features/routines/model';
import { activeRoutinesStore, routinesStoreFor, setActiveRoutinesStore } from '../src/features/routines/store';

/* Add a tile offers tiles from other tabs (mockup v32, tilelib.js; Will, Dec 10): Home every tile in the app, each other tab
   its own plus its FIT list. A tile from another tab is kept as '<tab>:<id>' and draws, taps and edits as on its own tab. */
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true } }));
jest.mock('../src/auth/client', () => ({ getAuthClient: () => null }));
jest.mock('../src/data/database', () => ({ openLocalDatabase: jest.fn() }));

function fakeStorage(saved: Record<string, unknown> = {}): TileStorage {
  const data: Record<string, unknown> = { ...saved };
  return { owner: 'xtab-owner', localGet: <T,>(k: string) => data[k] as T | undefined, localSave: (k: string, v: unknown) => { data[k] = v; } } as TileStorage;
}
const wrap = (ui: ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);
const keys = (tiles: readonly PlacedTile[]) => tiles.map(x => x.key);
const offered = (page: TilePageId) => offeredTiles(page, allPlacedTiles(page));
const shelvesOf = (page: TilePageId, list = []) => libraryShelves(tilePage(page), allPlacedTiles(page), list);
const foreignOn = (page: TilePageId) => keys(offered(page).filter(x => x.origin !== page));
/** A tile that is not in the app yet (Home's VO2 max is built separately), to show it is offered once it is. */
const comingTile = (key: string, title: string, group: string): PlacedTile => {
  const home = tilePage('home'), base = home.tiles[0];
  return { key, origin: 'home', cfg: home, def: { ...base, id: key.slice(5), title, group } };
};

describe('what Add a tile offers on each tab', () => {
  const total = (['home', 'training', 'food', 'progress', 'routines'] as const).reduce((n, p) => n + tilePage(p).tiles.length, 0);

  it('keeps the mockup FIT and suggestion lists whole, ids still to be built included', () => {
    expect(FIT.training).toEqual(['home:volume', 'home:exercise', 'home:active', 'home:vo2', 'home:calendar', 'progress:training', 'progress:records']);
    expect(FIT.food).toEqual(['home:calories', 'home:protein', 'home:water', 'home:logMeal']);
    expect(FIT.progress).toHaveLength(18);
    expect(FIT.routines).toEqual(['home:nextup']);
    expect(SUGGEST.home).toContain('home:pinned');
  });

  it('Home offers every tile in the app, same-named tiles from different tabs each shown', () => {
    const all = offered('home');
    expect(all).toHaveLength(total);
    expect(new Set(keys(all)).size).toBe(total);
    // Home's Calories and Food's Calories both, and every Food, Training, Progress and Routines tile under '<tab>:<id>'.
    expect(keys(all)).toEqual(expect.arrayContaining(['calories', 'food:cal', 'weight', 'progress:weight', 'training:records', 'progress:records', 'routines:next', 'nextup']));
    const shelves = shelvesOf('home');
    expect(shelves.map(s => s.title)).toEqual(['Today', 'Training', 'Food', 'Body', 'Recovery and sleep', 'Routines', 'Shortcuts']);
    expect(shelves.reduce((n, s) => n + s.tiles.length, 0)).toBe(total);
    // Category rules: Home's Quick actions and Routines' Shortcuts tile on Shortcuts, Progress's Recovery on Recovery and
    // sleep, Food's on Food.
    expect(keys(shelves.find(s => s.name === 'Shortcuts')!.tiles)).toEqual(['actions', 'routines:tools']);
    expect(keys(shelves.find(s => s.name === 'Recovery & Sleep')!.tiles)).toContain('progress:recovery');
    expect(shelves.find(s => s.name === 'Food')!.tiles.every(x => x.origin === 'food' || x.def.group === 'Food')).toBe(true);
  });

  it('Training offers its own tiles, then the FIT tiles that exist; Progress Records is covered by its own Records', () => {
    expect(foreignOn('training')).toEqual(['home:volume', 'home:exercise', 'home:active', 'home:vo2', 'home:calendar', 'progress:training']);
    expect(offered('training')).toHaveLength(tilePage('training').tiles.length + 6);
    const shelves = shelvesOf('training');
    expect(shelves.map(s => s.title)).toEqual(['Today', 'This week', 'Progress', 'History', 'From other tabs']);
    expect(shelves.map(s => s.tiles.length)).toEqual([3, 3, 3, 3, 6]);
    expect(keys(shelves[shelves.length - 1].tiles)).toEqual(['home:volume', 'home:exercise', 'home:active', 'home:vo2', 'home:calendar', 'progress:training']);
  });

  it('Food offers Log a meal from Home; Home’s Calories, Protein and Water are covered by Food’s own', () => {
    expect(foreignOn('food')).toEqual(['home:logMeal']);
    expect(offered('food')).toHaveLength(tilePage('food').tiles.length + 1);
  });

  it('Progress offers the Home tiles in its list that exist, without a second Weight or Body fat', () => {
    expect(foreignOn('progress')).toEqual(['home:score', 'home:week', 'home:steps', 'home:sleep', 'home:recovery', 'home:readiness', 'home:sleepScore', 'home:mindful', 'home:hrv', 'home:rhr',
      'home:compare', 'home:vo2', 'home:weighin', 'home:eta', 'home:heart', 'home:bedtime']);
    expect(offered('progress')).toHaveLength(tilePage('progress').tiles.length + 16);
    expect(foreignOn('progress')).not.toContain('home:weight');
    expect(foreignOn('progress')).not.toContain('home:bodyFat');
    expect(shelvesOf('progress').map(s => s.title)).toEqual(['Today', 'Training', 'Body', 'Recovery and sleep']);
  });

  it('Routines offers only its own (Home’s Next up is covered by Routines’ own), so it has no From other tabs shelf', () => {
    expect(foreignOn('routines')).toEqual([]);
    expect(offered('routines')).toHaveLength(tilePage('routines').tiles.length);
    expect(shelvesOf('routines').map(s => s.title)).not.toContain('From other tabs');
  });

  it('never offers Home-only tiles elsewhere, and skips FIT ids whose tile does not exist yet until it does', () => {
    for (const p of ['training', 'food', 'progress', 'routines'] as const) expect(foreignOn(p)).not.toContain('home:next');
    // Pinned numbers, Streaks and Quick actions mix every tab, so they stay on Home.
    for (const p of ['training', 'food', 'progress', 'routines'] as const) for (const id of ['pinned', 'streaks', 'actions']) expect(foreignOn(p)).not.toContain(`home:${id}`);
    // A FIT id whose tile is not in the app is skipped (VO2 max, taken out here), and offered once it is.
    const without = allPlacedTiles('training').filter(x => x.key !== 'home:vo2');
    expect(keys(offeredTiles('training', without))).not.toContain('home:vo2');
    const withVo2 = [...without, comingTile('home:vo2', 'VO2 max', 'Training'), comingTile('home:pinned', 'Pinned numbers', 'Today')];
    const shelves = libraryShelves(tilePage('training'), withVo2, []);
    const other = keys(shelves[shelves.length - 1].tiles);
    expect(other).toContain('home:vo2');
    expect(other).not.toContain('home:pinned');
    expect(librarySuggested('training', shelves, []).map(x => x.tile.key)).toContain('home:vo2');
  });

  it('suggests a tab’s own unplaced tiles first, then its picks; on Home the shelves’ first while its picks are being built', () => {
    const shelves = shelvesOf('training'), list = loadTileLayout(fakeStorage(), 'training');
    const picks = librarySuggested('training', shelves, list).map(x => x.tile.key);
    expect(picks.slice(0, 2).every(k => !k.includes(':'))).toBe(true);
    expect(picks).toContain('progress:training');
    const home = librarySuggested('home', shelvesOf('home'), []);
    expect(home.length).toBeGreaterThan(0);
    expect(home.length).toBeLessThanOrEqual(6);
  });

  it('on Home a suggested tile starts at the size Home suggests, small (S) where its style has it, as the mockup does', () => {
    const home = librarySuggested('home', shelvesOf('home'), []);
    const pinned = home.find(x => x.tile.key === 'pinned')!;
    expect(pinned).toBeTruthy();
    // Pinned numbers: its Grid style at S, the four-row list, not the M grid.
    expect(libraryStart([], pinned.tile, 'home')).toEqual({ style: 'A', size: 'S', options: {} });
    for (const x of home) {
      const pick = libraryStart([], x.tile, 'home');
      expect(pick.size === 'S' || !sizesOf(x.tile.def, pick.style).includes('S')).toBe(true);
    }
    // Other tabs keep the tile's own size, and a tile already placed keeps its entry.
    const week = allPlacedTiles('training').find(x => x.key === 'week')!;
    expect(libraryStart([], week, 'training').size).toBe(firstSize(week.def, libraryStart([], week, 'training').style));
    expect(libraryStart([{ id: 'pinned', size: 'M', style: 'B', options: {} }], pinned.tile, 'home')).toMatchObject({ size: 'M', style: 'B' });
  });

  it('search finds a tile from another tab by its tab', () => {
    const hits = librarySearch('home', shelvesOf('home'), 'routines').map(x => x.tile.key);
    expect(hits).toEqual(expect.arrayContaining(['routines:sun', 'routines:tools', 'nextup']));
  });
});

describe('layouts with tiles from other tabs', () => {
  it('a saved layout with no such ids loads unchanged', () => {
    const tiles = [['score', 'M', 'A', {}], ['water', 'S', 'E', {}], ['weight', 'S', 'A', {}]];
    expect(loadTileLayout(fakeStorage({ 'tiles-home': { v: 1, rev: 1, tiles } }), 'home').map(e => [e.id, e.size, e.style, e.options])).toEqual(tiles);
  });
  it('keeps other tabs’ tiles and drops ids no catalogue has, its own tab’s prefix and repeats', () => {
    const saved = { v: 1, rev: 1, tiles: [['food:cal', 'L'], ['home:pinned', 'M'], ['nope:x', 'S'], ['home:weight', 'S'], ['progress:gone', 'S'], ['weight', 'S'], ['food:cal', 'S'], ['training:records', 'XL']] };
    const out = loadTileLayout(fakeStorage({ 'tiles-home': saved }), 'home');
    expect(out.map(e => e.id).sort()).toEqual(['food:cal', 'training:records', 'weight']);
    expect(out.find(e => e.id === 'food:cal')!.size).toBe('L');
    // A size the tile does not offer falls back as for its own tab.
    expect(out.find(e => e.id === 'training:records')!.size).toBe('S');
  });
  it('keeps a placed tile FIT no longer lists (Home’s Next on Training), and edits it like any other', () => {
    const storage = fakeStorage({ 'tiles-training': { v: 1, rev: 1, tiles: [['home:next', 'M', 'B'], ['goal', 'S']] } });
    resetTileStores();
    const store = tileStoreFor(storage, 'training');
    expect(store.getState().tiles.map(e => e.id)).toEqual(['home:next', 'goal']);
    store.setSize('home:next', 'L');
    expect(store.getState().tiles.find(e => e.id === 'home:next')!.size).toBe('L');
    store.customize('home:next', { style: 'D', size: 'S', options: {} });
    expect(store.getState().tiles.find(e => e.id === 'home:next')).toMatchObject({ style: 'D', size: 'S' });
    store.add('food:water', 'S');
    expect(store.getState().tiles.some(e => e.id === 'food:water')).toBe(true);
    store.remove('home:next');
    expect(store.getState().tiles.some(e => e.id === 'home:next')).toBe(false);
  });
  it('resolves a placed tile to its own tab’s catalogue entry, and builds a lazily loaded tab first', () => {
    const tile = placedTile('home', 'food:cal')!;
    expect(tile).toMatchObject({ key: 'food:cal', origin: 'food' });
    expect(tile.def).toBe(tilePage('food').tiles.find(d => d.id === 'cal'));
    expect(placedTile('home', 'home:cal')).toBeUndefined();
    const build = jest.fn();
    onTilesNeeded('routines', build);
    placedTile('food', 'routines:tools');
    placedTile('food', 'routines:sun');
    expect(build).toHaveBeenCalledTimes(1);
  });
});

describe('a tile from another tab on a page', () => {
  const routes = { tray: jest.fn(), customize: jest.fn(), section: jest.fn(), close: jest.fn() };
  beforeEach(() => {
    jest.useFakeTimers();
    resetTileStores(); tileEdit.end();
    Object.values(routes).forEach(f => f.mockClear());
    configureTileRoutes(routes); configureTileToast(() => {});
  });
  afterEach(() => { jest.useRealTimers(); });

  it('draws with its own renderer and props, its buttons work, and a tap opens what it opens on its own tab', async () => {
    const seen: TileRenderProps[] = [], inner = jest.fn(), open = jest.fn();
    implementTile('training', 'plan', {
      render: p => { seen.push(p); return <Pressable accessibilityRole="button" accessibilityLabel="Start plan day" onPress={inner}><Text>Plan body</Text></Pressable>; },
      open,
    });
    await wrap(<TileGrid page="home" storage={fakeStorage({ 'tiles-home': { v: 1, rev: 1, tiles: [['training:plan', 'M', 'A', { order: 'last' }]] } })} />);
    expect(screen.getByText('Plan body')).toBeTruthy();
    expect(seen[seen.length - 1]).toMatchObject({ page: 'training', id: 'plan', host: 'home', options: { order: 'last' } });
    await fireEvent.press(screen.getByLabelText('Start plan day'));
    expect(inner).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Plan days. Edit plan'));
    expect(open).toHaveBeenCalledWith({ order: 'last' }, { host: 'home' });
  });

  it('edit mode customizes and removes it with undo, under its id on the page', async () => {
    const storage = fakeStorage({ 'tiles-food': { v: 1, rev: 1, tiles: [['home:logMeal', 'M', 'A'], ['cal', 'M']] } });
    const toasts: { m: string; undo?: () => void }[] = [];
    configureTileToast((m, a) => toasts.push({ m, undo: a?.onAction }));
    await wrap(<TileGrid page="food" storage={storage} />);
    await act(async () => { tileEdit.set('food', true); });
    await fireEvent.press(screen.getByLabelText('Log a meal. Customize'));
    expect(routes.customize).toHaveBeenCalledWith('food', 'home:logMeal');
    await fireEvent.press(screen.getByLabelText('Remove Log a meal tile'));
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(tileStoreFor(storage, 'food').getState().tiles.some(e => e.id === 'home:logMeal')).toBe(false);
    expect(toasts.find(x => x.m.includes('Log a meal'))).toBeTruthy();
    await act(async () => { toasts.find(x => x.m.includes('Log a meal'))!.undo!(); });
    expect(tileStoreFor(storage, 'food').getState().tiles.some(e => e.id === 'home:logMeal')).toBe(true);
  });

  it('keeps its tab’s data live on the page: the tab’s feed is mounted only where another tab’s tile is', async () => {
    const Feed = jest.fn(() => null);
    implementTileFeed('progress', Feed);
    await wrap(<TileGrid page="training" storage={fakeStorage({ 'tiles-training': { v: 1, rev: 1, tiles: [['progress:training', 'M'], ['goal', 'S']] } })} />);
    expect(Feed).toHaveBeenCalled();
    Feed.mockClear(); resetTileStores();
    await wrap(<TileGrid page="progress" storage={fakeStorage()} />);
    expect(Feed).not.toHaveBeenCalled();
  });

  it('the editor finds its own units and goal, as on its own tab', async () => {
    const storage = fakeStorage({ 'tiles-home': { v: 1, rev: 1, tiles: [['food:cal', 'M'], ['weight', 'S']] } });
    await wrap(<TileEditorSheet page="home" id="food:cal" storage={storage} />);
    expect(screen.getByText('Units')).toBeTruthy();
    expect(screen.getByText('Energy')).toBeTruthy();
    expect(screen.getByText('Daily calories')).toBeTruthy();
    expect(screen.getByText('Remove from Home')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Large'));
    expect(tileStoreFor(storage, 'home').getState().tiles.find(e => e.id === 'food:cal')!.size).toBe('L');
  });

  it('Add a tile on Food has a From other tabs shelf whose cards carry their tab, and + adds one under its id', async () => {
    const storage = fakeStorage();
    await wrap(<TileTraySheet page="food" storage={storage} />);
    expect(screen.getByText('From other tabs')).toBeTruthy();
    expect(screen.getAllByTestId('tray-origin-home:logMeal').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('tray-origin-cal')).toBeNull();
    expect(screen.getByText('Tiles from other tabs show what they show there, and a tap opens the same place.')).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Add Log a meal to Food as it is')[0]);
    expect(tileStoreFor(storage, 'food').getState().tiles.some(e => e.id === 'home:logMeal')).toBe(true);
  });
});

describe('a real tile from another tab', () => {
  let repo: Repository;
  beforeEach(() => { resetTileStores(); tileEdit.end(); repo = memoryRepository() as unknown as Repository; });
  const auth = (): AuthState => ({ session: null, demo: true, ready: true, configured: true, configError: null, repository: repo, pending: 0, conflicts: 0,
    syncStatus: 'idle', lookAround: jest.fn(), signIn: jest.fn(async () => null), createAccount: jest.fn(async () => null), signOut: jest.fn(async () => {}), syncNow: jest.fn(async () => {}) });

  it('Food’s Water on Home draws from Food’s data and its quick add logs water', async () => {
    repo.localSave('tiles-home', { v: 1, rev: 1, tiles: [['food:water', 'S']] });
    await render(<AuthContext.Provider value={auth()}><ThemeProvider><TileGrid page="home" /></ThemeProvider></AuthContext.Provider>);
    const before = litresOn(readWater(repo), attributedDay());
    const add = screen.getAllByRole('button').filter(b => /^Add .+, .+/.test(String(b.props.accessibilityLabel)) && !String(b.props.accessibilityLabel).includes('as it is'));
    expect(add.length).toBeGreaterThan(0);
    await fireEvent.press(add[0]);
    expect(litresOn(readWater(repo), attributedDay())).toBeGreaterThan(before);
  });

  it('Food’s What fits on Home says what is left from its first draw, and again after food is logged while Home stays up', async () => {
    const day = attributedDay(), oats = { name: 'Oats', energy_kj: 400 * 4.184, protein_g: 12, carbs_g: 60, fat_g: 8, fiber_g: null, sugar_g: null, sodium_mg: null, amount_g: null };
    saveFood(repo, day, meals(repo)[0].id, oats, 1, undefined, day);
    repo.localSave('tiles-home', { v: 1, rev: 1, tiles: [['food:fits', 'M']] });
    const left = () => `${dayView(repo, day).left!.toLocaleString('en-US')} kcal left`;
    const first = left();
    setFoodTileRepo(null); // as on a cold start: the Food tab has not handed its repository over yet
    await render(<AuthContext.Provider value={auth()}><ThemeProvider><TileGrid page="home" /></ThemeProvider></AuthContext.Provider>);
    expect(screen.getByText(first)).toBeTruthy();
    await act(async () => { saveFood(repo, day, meals(repo)[1].id, oats, 1, undefined, day); });
    expect(left()).not.toBe(first);
    expect(screen.getByText(left())).toBeTruthy();
    expect(screen.queryByText(first)).toBeNull();
  });

  it('Routines tiles on Home say their counts and the next routine from their first draw, and again after an item is checked off', async () => {
    repo.localSave('tiles-home', { v: 1, rev: 1, tiles: [['routines:overview', 'M'], ['routines:meds', 'M'], ['routines:next', 'M']] });
    routinesStoreFor(repo).addItem({ name: 'Sample tablet', type: 'Medication', kind: 'dose', amt: 1, unit: 'tablet', routines: ['morning'], time: 8, hand: '', mixed: '', note: null });
    setActiveRoutinesStore(null); // as on a cold start: the Routines tab has not opened the store yet
    await render(<AuthContext.Provider value={auth()}><ThemeProvider><TileGrid page="home" /></ThemeProvider></AuthContext.Provider>);
    const store = activeRoutinesStore()!;
    const heads = () => {
      const s = store.read(), n = nowOf(), today = todayItems(s, n), meds = byType(s, 'Medication'), nx = nextItem(s, n);
      return { today: `${today.filter(i => isDone(s, n, i)).length} of ${today.length}`, meds: `${meds.filter(i => isDone(s, n, i)).length} of ${meds.length}`,
        next: nx ? rById(s, nx.routines[0])!.name : null };
    };
    const first = heads();
    expect(byType(store.read(), 'Medication').length).toBeGreaterThan(0);
    expect(screen.getByText(first.today)).toBeTruthy();
    expect(screen.getByText(first.meds)).toBeTruthy();
    if (first.next) expect(screen.getAllByText(first.next).length).toBeGreaterThan(0);
    // A medication checked off (on Home, or on Routines with Home kept up) moves both counts.
    const med = byType(store.read(), 'Medication').find(i => !isDone(store.read(), nowOf(), i))!;
    await act(async () => { toggleDone(store, med.id); });
    const after = heads();
    expect(after.meds).not.toBe(first.meds);
    expect(screen.getByText(after.meds)).toBeTruthy();
    expect(screen.queryByText(first.meds)).toBeNull();
    expect(screen.getByText(after.today)).toBeTruthy();
  });

  it('Progress tiles on Home follow the page range and the newest data in their headers, while Home stays up', async () => {
    implementTileFeed('progress', ProgressTileFeed); // an earlier case stands a mock in for it
    resetProgressStore();
    repo.localSave('tiles-home', { v: 1, rev: 1, tiles: [['progress:weight', 'M'], ['progress:photos', 'M']] });
    await render(<AuthContext.Provider value={auth()}><ThemeProvider><TileGrid page="home" /></ThemeProvider></AuthContext.Provider>);
    const n = readProgress().photos.length;
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText(`${n} photos`)).toBeTruthy();
    // Month picked on Progress, and a photo taken, while Home stays up.
    await act(async () => { setPageRange('month'); });
    expect(screen.getByText('30 days')).toBeTruthy();
    expect(screen.queryByText('This week')).toBeNull();
    await act(async () => { const d = readProgress(); publishProgress({ ...d, photos: [...d.photos, { ...d.photos[0], id: 'sample-new', day: d.today }] }); });
    expect(screen.getByText(`${n + 1} photos`)).toBeTruthy();
    resetProgressStore();
  });

  it('a day tapped in Food’s This week on Home picks that day and opens Food, as in the mockup', async () => {
    const { router } = jest.requireMock('expo-router') as { router: { navigate: jest.Mock } };
    router.navigate.mockClear();
    repo.localSave('tiles-home', { v: 1, rev: 1, tiles: [['food:week', 'M']] });
    await render(<AuthContext.Provider value={auth()}><ThemeProvider><TileGrid page="home" /></ThemeProvider></AuthContext.Provider>);
    const days = screen.getAllByRole('button').filter(b => /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, /.test(String(b.props.accessibilityLabel)) && !b.props.accessibilityState?.disabled);
    expect(days.length).toBeGreaterThan(0);
    await fireEvent.press(days[0]);
    expect(router.navigate).toHaveBeenCalledWith('/food');
    await act(async () => { pickFoodDay(null); });
  });
});
