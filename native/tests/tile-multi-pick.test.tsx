import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { configureTileRoutes, configureTileToast, resetTileStores, tileEdit, tileStoreFor, type TileStorage } from '../src/features/tiles';
import { TileEditorSheet } from '../src/features/tiles/editor/editor-sheet';
import { optionFirst, optionOk, optionPicks, optionValue, optionValues, toggleMulti } from '../src/features/tiles/model';
import { tilePage } from '../src/features/tiles/registry';
import type { TileMultiOption, TileSingleOption } from '../src/features/tiles/types';
import { showToast } from '../src/features/shell/toast';
import { setHomeTileState } from '../src/features/home/tiles/state';
import { showsNumbers, tileCovered, numbersCover } from '../src/features/home/hide-numbers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true } }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));

const PICK: TileMultiOption = {
  id: 'pick', label: 'Numbers', multi: true, min: 2, max: 4, def: 'steps,left,protein,sleep',
  choices: [['steps', 'Steps'], ['left', 'Calories left'], ['protein', 'Protein'], ['sleep', 'Sleep'], ['water', 'Water'], ['weight', 'Weight']],
};
const SINGLE: TileSingleOption = { id: 'metric', label: 'Number', choices: [['steps', 'Steps'], ['cal', 'Calories']] };

describe('options where several choices can be picked', () => {
  test('a saved list is read in the order picked, without repeats or unknown choices, and never past the most', () => {
    expect(optionPicks(PICK, 'water,steps,water,bogus')).toEqual(['water', 'steps']);
    expect(optionPicks(PICK, 'steps,left,protein,sleep,water')).toEqual(['steps', 'left', 'protein', 'sleep']);
    expect(optionPicks(PICK, undefined)).toEqual([]);
  });
  test('a list outside min and max, or with anything unknown, falls back to the starting list', () => {
    expect(optionOk(PICK, 'water,steps')).toBe(true);
    expect(optionOk(PICK, 'water')).toBe(false);
    expect(optionOk(PICK, 'steps,left,protein,sleep,water')).toBe(false);
    expect(optionOk(PICK, 'water,bogus,steps')).toBe(false);
    expect(optionValue(PICK, 'water')).toBe('steps,left,protein,sleep');
    expect(optionValue(PICK, 'weight,water')).toBe('weight,water');
    expect(optionFirst(PICK)).toBe('steps,left,protein,sleep');
  });
  test('turning one on adds it at the end; off removes it; at the least or the most it says why', () => {
    expect(toggleMulti(PICK, 'steps,left', 'water')).toEqual({ kind: 'set', value: 'steps,left,water' });
    expect(toggleMulti(PICK, 'steps,left,water', 'left')).toEqual({ kind: 'set', value: 'steps,water' });
    expect(toggleMulti(PICK, 'steps,left', 'left')).toEqual({ kind: 'atMin', min: 2 });
    expect(toggleMulti(PICK, 'steps,left,protein,sleep', 'water')).toEqual({ kind: 'atMax', max: 4 });
  });
  test('single-choice options work as before', () => {
    expect(optionOk(SINGLE, 'cal')).toBe(true);
    expect(optionOk(SINGLE, 'nope')).toBe(false);
    expect(optionValue(SINGLE, undefined)).toBe('steps');
  });
  test('a new Pinned numbers or Quick actions tile starts on its list, as the tray adds it', () => {
    const def = (id: string) => tilePage('home').tiles.find(d => d.id === id)!;
    expect(optionValues(def('pinned'), 'A')).toEqual({ pick: 'steps,left,protein,sleep' });
    expect(optionValues(def('actions'), 'B')).toEqual({ pick: 'water,meal,weight,workout' });
    expect(optionValues(def('actions'), 'A', { pick: 'photo' })).toEqual({ pick: 'photo' });
    expect(optionValues(def('compare'), 'A')).toEqual({ metric: 'steps' });
  });
});

function fakeStorage(owner = 'multi-owner'): TileStorage {
  const data: Record<string, unknown> = {};
  return { owner, localGet: <T,>(k: string) => data[k] as T | undefined, localSave: (k: string, v: unknown) => { data[k] = v; } } as TileStorage;
}
const wrap = (ui: ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);
const tile = (storage: TileStorage, id: string) => tileStoreFor(storage, 'home').getState().tiles.find(e => e.id === id);

describe('the tile editor with a multi-pick option', () => {
  const routes = { tray: jest.fn(), customize: jest.fn(), section: jest.fn(), close: jest.fn() };
  beforeEach(() => {
    jest.useFakeTimers();
    resetTileStores(); tileEdit.end();
    configureTileRoutes(routes); configureTileToast(() => {});
    (showToast as jest.Mock).mockClear();
  });
  afterEach(() => { jest.useRealTimers(); });

  it('shows each choice as a checkbox with its state, adds and removes, and says why at the least and the most', async () => {
    const storage = fakeStorage();
    tileStoreFor(storage, 'home').add('pinned', 'M', 'A');
    await wrap(<TileEditorSheet page="home" id="pinned" storage={storage} />);
    expect(screen.getByText('4 of 4 picked · at least 2')).toBeTruthy();
    const steps = screen.getByTestId('te-multi-pick-steps');
    expect(steps.props.accessibilityRole).toBe('checkbox');
    expect(steps.props.accessibilityState).toMatchObject({ checked: true });
    expect(steps.props.accessibilityLabel).toBe('Steps, number 1');
    // Full: a choice that is off says it can't be turned on yet, and a tap says why without changing anything.
    const water = screen.getByTestId('te-multi-pick-water');
    expect(water.props.accessibilityState).toMatchObject({ checked: false });
    expect(water.props.accessibilityHint).toBe('4 is the most this tile shows. Take one off first');
    await fireEvent.press(water);
    expect(showToast).toHaveBeenLastCalledWith('4 is the most this tile shows. Take one off first', expect.anything());
    // Nothing changed: the tile still has no list of its own, so it shows the starting list.
    expect(tile(storage, 'pinned')!.options.pick).toBeUndefined();

    await fireEvent.press(screen.getByTestId('te-multi-pick-left'));
    expect(tile(storage, 'pinned')!.options.pick).toBe('steps,protein,sleep');
    await fireEvent.press(screen.getByTestId('te-multi-pick-water'));
    expect(tile(storage, 'pinned')!.options.pick).toBe('steps,protein,sleep,water');
    expect(screen.getByTestId('te-multi-pick-water').props.accessibilityLabel).toBe('Water, number 4');

    await fireEvent.press(screen.getByTestId('te-multi-pick-water'));
    await fireEvent.press(screen.getByTestId('te-multi-pick-sleep'));
    expect(tile(storage, 'pinned')!.options.pick).toBe('steps,protein');
    // At the least: a picked choice can't be turned off, and says so.
    expect(screen.getByTestId('te-multi-pick-steps').props.accessibilityHint).toBe('Keep at least 2 picked');
    await fireEvent.press(screen.getByTestId('te-multi-pick-steps'));
    expect(showToast).toHaveBeenLastCalledWith('Keep at least 2 picked', expect.anything());
    expect(tile(storage, 'pinned')!.options.pick).toBe('steps,protein');
  });
  it('leaves single-choice options on their segmented row', async () => {
    const storage = fakeStorage('single-owner');
    tileStoreFor(storage, 'home').add('compare', 'M', 'A');
    await wrap(<TileEditorSheet page="home" id="compare" storage={storage} />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Calories' }));
    expect(tile(storage, 'compare')!.options.metric).toBe('cal');
    expect(screen.queryByTestId('te-multi-metric-cal')).toBeNull();
  });
});

describe('Hide numbers over the new tiles', () => {
  const state = (hide: boolean) => ({ data: { next: { activeWorkout: false } }, hide } as unknown as Parameters<typeof setHomeTileState>[0]);
  afterEach(() => setHomeTileState(null));
  test('Weigh in and Goal date are covered; Pinned numbers only while it shows weight or calories left', () => {
    setHomeTileState(state(true));
    expect(tileCovered('weighin')).toBe(true);
    expect(tileCovered('eta')).toBe(true);
    expect(tileCovered('pinned', { pick: 'steps,left' })).toBe(true);
    expect(tileCovered('pinned', { pick: 'weight,water' })).toBe(true);
    expect(tileCovered('pinned', { pick: 'steps,protein,sleep' })).toBe(false);
    // A new one starts with Calories left, so it starts covered.
    expect(showsNumbers('pinned')).toBe(true);
    expect(numbersCover('pinned').covered({ pick: 'steps,water' })).toBe(false);
    expect(numbersCover('pinned').covered({ pick: 'steps,weight' })).toBe(true);
    expect(tileCovered('streaks')).toBe(false);
    setHomeTileState(state(false));
    expect(tileCovered('weighin')).toBe(false);
  });
  test('Week vs last is covered only while its number is Calories', () => {
    setHomeTileState(state(true));
    expect(tileCovered('compare', { metric: 'cal' })).toBe(true);
    expect(numbersCover('compare').covered({ metric: 'cal' })).toBe(true);
    for (const metric of ['steps', 'sleep', 'train']) expect(tileCovered('compare', { metric })).toBe(false);
    // A new one starts on Steps, so it starts uncovered.
    expect(showsNumbers('compare')).toBe(false);
    setHomeTileState(state(false));
    expect(tileCovered('compare', { metric: 'cal' })).toBe(false);
  });
});
