import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { configureTileRoutes, configureTileToast, resetTileStores, tileEdit, tileStoreFor, type TileStorage } from '../src/features/tiles';
import { TileEditorSheet } from '../src/features/tiles/editor/editor-sheet';
import { TileTraySheet } from '../src/features/tiles/tray-sheet';
import { TileGrid } from '../src/features/tiles/tile-grid';
import { tileSheetOptions } from '../src/features/tiles/nav';
import { sheetScreenLayout } from '../src/features/navigation/sheet-frame';
import { StyleSheet } from 'react-native';

// Reanimated, gesture-handler and the Skia tile surface use the shared stand-ins from tests/setup.ts.
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true } }));

function fakeStorage(): TileStorage {
  const data: Record<string, unknown> = {};
  return { owner: 'ui-owner', localGet: <T,>(k: string) => data[k] as T | undefined, localSave: (k: string, v: unknown) => { data[k] = v; } } as TileStorage;
}
const wrap = (ui: ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('tile grid screens', () => {
  const routes = { tray: jest.fn(), customize: jest.fn(), section: jest.fn(), close: jest.fn() };
  const toasts: string[] = [];
  beforeEach(() => {
    jest.useFakeTimers();
    resetTileStores(); tileEdit.end(); toasts.length = 0;
    Object.values(routes).forEach(f => f.mockClear());
    configureTileRoutes(routes); configureTileToast(m => toasts.push(m));
  });
  afterEach(() => { jest.useRealTimers(); });

  it('draws a page of tiles with its headers, Edit page and Add a tile', async () => {
    await wrap(<TileGrid page="training" storage={fakeStorage()} />);
    expect(screen.getByText('Workout in progress')).toBeTruthy();
    expect(screen.getByText("Today's goal")).toBeTruthy();
    await fireEvent.press(screen.getByText('Add a tile'));
    expect(routes.tray).toHaveBeenCalledWith('training');
    await fireEvent.press(screen.getByText('Edit page'));
    expect(tileEdit.get().page).toBe('training');
  });

  it('in edit mode shows the Done bar, removes a tile and taps through to customize', async () => {
    const storage = fakeStorage();
    await wrap(<TileGrid page="food" storage={storage} />);
    await act(async () => { tileEdit.set('food', true); });
    expect(screen.getByText('Tap a tile to customize')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remove Water tile'));
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(tileStoreFor(storage, 'food').getState().tiles.some(e => e.id === 'water')).toBe(false);
    expect(toasts).toContain('Water is back in the tray');
    await fireEvent.press(screen.getByLabelText('Calories. Customize'));
    expect(routes.customize).toHaveBeenCalledWith('food', 'cal');
    expect(tileEdit.get().customizing).toBe('cal');
    // Closing the customize sheet clears the outline and brings the bar back.
    await act(async () => { tileEdit.customize('food', null); });
    await fireEvent.press(screen.getByText('Done'));
    expect(tileEdit.get().page).toBeNull();
  });

  it('shows an empty page when every tile is removed', async () => {
    const storage = fakeStorage();
    const store = tileStoreFor(storage, 'routines');
    store.getState().tiles.map(e => e.id).forEach(id => store.remove(id));
    await wrap(<TileGrid page="routines" storage={storage} />);
    expect(screen.getByText('No tiles on Routines')).toBeTruthy();
  });

  it('the library shows every tile on shelves and + adds one without closing', async () => {
    const storage = fakeStorage();
    await wrap(<TileTraySheet page="training" storage={storage} />);
    expect(screen.getByText('Add a tile')).toBeTruthy();
    // Training's 12 tiles and the six from other tabs it offers (Home's Volume, Exercise, Active energy, VO2 max and Workout
    // calendar, Progress's Training).
    expect(screen.getByText('18 tiles, 10 on Training. Tap + to add one as it is, or tap a tile to choose its style and size first.')).toBeTruthy();
    expect(screen.getByLabelText('Search tiles')).toBeTruthy();
    expect(screen.getByText('Suggested for you')).toBeTruthy();
    expect(screen.getByText('Reset Training tiles')).toBeTruthy();
    expect(screen.getAllByTestId('tray-card-plan').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getAllByLabelText('Add Plan days to Training as it is')[0]);
    expect(routes.close).not.toHaveBeenCalled();
    expect(tileStoreFor(storage, 'training').getState().tiles.some(e => e.id === 'plan')).toBe(true);
    expect(toasts.some(m => m.includes('Plan days'))).toBe(true);
    // Every card for it now shows it is on the page.
    expect(screen.queryByLabelText('Add Plan days to Training as it is')).toBeNull();
    expect(screen.getAllByLabelText('Plan days. On Training. Opens its editor').length).toBeGreaterThan(0);
  });

  it('a tile already on the page opens its editor from the library', async () => {
    await wrap(<TileTraySheet page="food" storage={fakeStorage()} />);
    await fireEvent.press(screen.getAllByLabelText('Water. On Food. Opens its editor')[0]);
    expect(routes.close).toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(routes.customize).toHaveBeenCalledWith('food', 'water');
  });

  it('search finds tiles by name or what they show, and says when nothing matches', async () => {
    await wrap(<TileTraySheet page="home" storage={fakeStorage()} />);
    // Home offers every tile in the app: Home's Volume, and the Training and Progress tiles whose line names volume.
    await fireEvent.changeText(screen.getByLabelText('Search tiles'), 'volume');
    expect(screen.getByText('4 tiles match')).toBeTruthy();
    expect(screen.getByTestId('tray-card-volume')).toBeTruthy();
    expect(screen.getByTestId('tray-card-training:muscles')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Search tiles'), 'Estimated 1RM');
    expect(screen.getByText('1 tile matches')).toBeTruthy();
    expect(screen.queryByText('Suggested for you')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Search tiles'), 'zzqx');
    expect(screen.getByText('No tile matches \u201czzqx\u201d')).toBeTruthy();
  });

  // The tray is a large sheet: on iOS its screen can hand it no height, which left Add a tile blank. It sits in the sheet frame.
  it('the tray still shows its tiles and adds one when its sheet gets no height', async () => {
    const storage = fakeStorage();
    await wrap(sheetScreenLayout({ options: tileSheetOptions.tray, children: <TileTraySheet page="training" storage={storage} /> }));
    const inner = screen.getByTestId('sheet-frame');
    await fireEvent(inner.parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 0 } } });
    expect(StyleSheet.flatten(screen.getByTestId('sheet-frame').props.style).height).toBeGreaterThan(500);
    expect(screen.getByText('Add a tile')).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Add Plan days to Training as it is')[0]);
    expect(tileStoreFor(storage, 'training').getState().tiles.some(e => e.id === 'plan')).toBe(true);
  });

  it('the Home library has a shelf per group, See all and its footnote', async () => {
    await wrap(<TileTraySheet page="home" storage={fakeStorage()} />);
    expect(screen.getByText('Add a tile')).toBeTruthy();
    expect(screen.getByText('Recovery and sleep')).toBeTruthy();
    expect(screen.getByText('Tiles read Apple Health and Oura where a number comes from them.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/^See all \d+ Recovery and sleep tiles$/));
    expect(screen.getByText('All shelves')).toBeTruthy();
    expect(screen.queryByText('Suggested for you')).toBeNull();
    await fireEvent.press(screen.getByText('All shelves'));
    expect(screen.getByText('Suggested for you')).toBeTruthy();
  });

  it('the tray without a page says to open the page first', async () => {
    await wrap(<TileTraySheet page="nope" storage={fakeStorage()} />);
    expect(screen.getByText('No tiles yet')).toBeTruthy();
    expect(screen.getByText('Open the page first.')).toBeTruthy();
  });

  it('customize applies a size as it is picked and removes the tile', async () => {
    const storage = fakeStorage();
    await wrap(<TileEditorSheet page="home" id="next" storage={storage} />);
    expect(screen.getByText('Edit tile')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Slots/ })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Large'));
    expect(tileStoreFor(storage, 'home').getState().tiles.find(e => e.id === 'next')!.size).toBe('L');
    await fireEvent.press(screen.getByText('Remove from Home'));
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(tileStoreFor(storage, 'home').getState().tiles.some(e => e.id === 'next')).toBe(false);
  });

  it('customize without a tile says so', async () => {
    // an unknown id falls back to the page's first tile, which is the split tile now
    await wrap(<TileEditorSheet page="training" id="none" storage={fakeStorage()} />);
    expect(screen.getByLabelText(/^Preview, .*, Large/)).toBeTruthy();
    await wrap(<TileEditorSheet page={undefined} id="none" storage={fakeStorage()} />);
    expect(screen.getByText('No tile here')).toBeTruthy();
  });
});
