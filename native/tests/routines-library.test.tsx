import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { ActionSheetIOS } from 'react-native';
import { router } from 'expo-router';
import { ThemeProvider } from '../src/design/theme-provider';
import { useAuth } from '../src/auth/provider';
import { showToast } from '../src/features/shell/toast';
import { LIBRARY } from '../src/features/routines/library';
import { clock, demoState, type RoutinesState } from '../src/features/routines/model';
import { pickAsked, routinesRoutes, routinesTab } from '../src/features/routines/nav';
import { PickItems } from '../src/features/routines/pick';
import { RoutineDetail, RoutineHistory } from '../src/features/routines/screens';
import { AddItem, NewRoutine } from '../src/features/routines/sheets';
import { createRoutinesStore, refreshNow, routinesStoreFor, type RoutinesStore } from '../src/features/routines/store';
import { memoryRepository } from './workout-repository';

jest.mock('../src/auth/provider', () => ({ useAuth: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }), useIsFocused: () => true, Stack: { Screen: () => null },
}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn() }));

/* New types, the library, picking items, and changing or removing one, on the sample routines (Sunday, November 22, 4:12 PM). */

const realNow = clock.now;
beforeAll(() => { clock.now = () => new Date(2026, 10, 22, 16, 12); refreshNow(); });
afterAll(() => { clock.now = realNow; });
beforeEach(() => { jest.clearAllMocks(); });

const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;
function demoStore(): RoutinesStore {
  let stored: unknown;
  return createRoutinesStore({ get: () => stored, save: (s: RoutinesState) => { stored = JSON.parse(JSON.stringify(s)); }, seed: () => demoState() });
}
const press = (el: ReturnType<typeof screen.getByText>) => act(async () => { fireEvent.press(el); });
const type = (id: string, text: string) => act(async () => { fireEvent.changeText(screen.getByTestId(id), text); });
const named = (store: RoutinesStore, name: string) => store.read().items.find(i => i.name === name);
const toasts = () => jest.mocked(showToast).mock.calls.map(c => c[0]);

describe('the library', () => {
  it('holds plain names only: no amount, no unit, no peptide or medication, and no name twice', () => {
    const names = LIBRARY.flatMap(g => g.names);
    expect(new Set(names.map(n => n.toLowerCase())).size).toBe(names.length);
    expect(LIBRARY.map(g => g.type)).toEqual(['Supplement', 'Enhancer', 'Other']);
    for (const n of names) expect(n).not.toMatch(/\d\s*(mg|mcg|g|iu|ml|units?|min|times?)\b/i);
  });
});

describe('a new type', () => {
  it('opens a field under the types, names it, and the item gets it', async () => {
    const store = demoStore();
    await render(<AddItem store={store} />, { wrapper });
    expect(screen.queryByTestId('routines-type-name')).toBeNull();
    await press(screen.getByTestId('routines-new-type-button'));
    expect(screen.getByText('It gets its own tab in Routines.')).toBeTruthy();
    await type('routines-type-name', 'Focus');
    await press(screen.getByTestId('routines-type-name-save'));
    expect(screen.getByRole('radio', { name: 'Focus' }).props.accessibilityState).toMatchObject({ selected: true });
    // Nothing is kept until the item is.
    expect(store.read().types).toBeUndefined();
    await type('routines-add-name', 'Deep work');
    await press(screen.getByTestId('routines-add-save'));
    expect(store.read().types).toEqual([{ id: named(store, 'Deep work')!.type, name: 'Focus' }]);
    expect(router.back).toHaveBeenCalled();
  });

  it('picks the type that is there when the name is one already', async () => {
    const store = demoStore();
    await render(<AddItem store={store} />, { wrapper });
    await press(screen.getByTestId('routines-new-type-button'));
    await type('routines-type-name', 'boosters');
    await press(screen.getByTestId('routines-type-name-save'));
    expect(screen.getByRole('radio', { name: 'Booster' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByRole('radio', { name: 'boosters' })).toBeNull();
  });
});

describe('the pick sheet', () => {
  it('gives Add item a name and its type', async () => {
    const store = demoStore();
    await render(<AddItem store={store} />, { wrapper });
    await press(screen.getByTestId('routines-add-library'));
    expect(router.push).toHaveBeenCalledWith('/routines/pick');
    const ask = pickAsked()!;
    expect(ask.kind).toBe('one');
    await act(async () => { if (ask.kind === 'one') ask.done('Electrolytes', 'Supplement'); });
    expect(screen.getByTestId('routines-add-name').props.value).toBe('Electrolytes');
    expect(screen.getByRole('radio', { name: 'Supplement' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('saves a name to its tab with the star, and takes it back with an undo', async () => {
    const store = demoStore();
    await render(<PickItems store={store} ask={{ kind: 'many', from: 'library', picked: [], done: () => {} }} />, { wrapper });
    await press(screen.getByLabelText('Save Zinc to Supplements'));
    expect(named(store, 'Zinc')).toMatchObject({ type: 'Supplement', kind: 'check', amt: null, unit: '', routines: [] });
    expect(toasts()).toEqual(['Zinc saved to Supplements']);
    expect(screen.getByLabelText('Zinc, Saved in Supplements')).toBeTruthy();
    // One that is in a routine says so, and has no star to take it away with.
    expect(screen.getByLabelText('Creatine, In Morning')).toBeTruthy();
    expect(screen.queryByLabelText(/Creatine (to|from)/)).toBeNull();
    await press(screen.getByLabelText('Remove Zinc from Supplements'));
    expect(named(store, 'Zinc')).toBeUndefined();
    await act(async () => { jest.mocked(showToast).mock.calls.at(-1)![1]!.action!.onAction(); });
    expect(named(store, 'Zinc')).toBeTruthy();
  });

  it('searches, picks any number, and hands them back', async () => {
    const store = demoStore(), done = jest.fn();
    await render(<PickItems store={store} ask={{ kind: 'many', from: 'mine', picked: [], done }} />, { wrapper });
    expect(screen.getByTestId('routines-pick-save').props.accessibilityState).toMatchObject({ disabled: true });
    await press(screen.getByLabelText('Fish oil, 1,000 mg · In Midday'));
    await press(screen.getByRole('tab', { name: 'Library' }));
    await act(async () => { fireEvent.changeText(screen.getByLabelText('Search items'), 'b12'); });
    expect(screen.queryByText('Zinc')).toBeNull();
    await press(screen.getByLabelText('B12'));
    await press(screen.getByText('Add 2 items'));
    expect(done).toHaveBeenCalledWith([{ id: 'fish', name: 'Fish oil', type: 'Supplement' }, { id: undefined, name: 'B12', type: 'Supplement' }]);
    expect(router.back).toHaveBeenCalled();
  });

  it('says so when nothing matches', async () => {
    await render(<PickItems store={demoStore()} ask={{ kind: 'one', done: () => {} }} />, { wrapper });
    await act(async () => { fireEvent.changeText(screen.getByLabelText('Search items'), 'zzyq'); });
    expect(screen.getByText('Nothing matches. You can add it by name in Add item.')).toBeTruthy();
  });

  it('fills a new routine from the tabs and the library', async () => {
    const store = demoStore();
    await render(<NewRoutine store={store} />, { wrapper });
    await press(screen.getByTestId('routines-new-from-library'));
    const ask = pickAsked()!;
    await act(async () => { if (ask.kind === 'many') ask.done([{ id: 'walk', name: 'Walk', type: 'Other' }, { name: 'Sauna', type: 'Other' }, { name: 'Zinc', type: 'Supplement' }]); });
    await press(screen.getByLabelText('Take out Zinc'));
    await type('routines-new-name', 'Afternoon');
    await press(screen.getByTestId('routines-new-save'));
    const r = store.read().routines.at(-1)!;
    expect(store.read().items.filter(i => i.routines.includes(r.id)).map(i => i.name)).toEqual(['Walk', 'Sauna']);
    expect(named(store, 'Walk')!.routines).toEqual(['midday', r.id]);
    expect(named(store, 'Sauna')).toMatchObject({ kind: 'check', amt: null, h: r.from });
  });
});

describe('an item, opened', () => {
  it('opens from its row in a routine', async () => {
    await render(<RoutineDetail store={demoStore()} rid="night" />, { wrapper });
    await press(screen.getByLabelText('Edit Read'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/routines/add', params: { edit: 'read' } });
  });

  it('shows what it has, and Save changes only what was changed', async () => {
    const store = demoStore(), was = store.read().items.find(i => i.id === 'mag')!;
    await render(<AddItem store={store} edit="mag" />, { wrapper });
    expect(screen.getByText('Edit item')).toBeTruthy();
    expect(screen.queryByTestId('routines-add-library')).toBeNull();
    expect(screen.getByTestId('routines-add-name').props.value).toBe('Magnesium glycinate');
    expect(screen.getByTestId('routines-add-amount').props.value).toBe('400');
    await type('routines-add-name', 'Magnesium');
    await press(screen.getByTestId('routines-add-save'));
    expect(store.read().items.find(i => i.id === 'mag')).toEqual({ ...was, name: 'Magnesium' });
    expect(toasts()).toEqual(['Saved']);
  });

  it('keeps a time of its own when it joins a routine, and takes the start when it had none', async () => {
    const store = demoStore(), night = store.read().routines.find(r => r.id === 'night')!;
    const add = (name: string, time: number | null) => store.addItem({ name, type: '', kind: 'check', amt: null, unit: '', routines: [], time, hand: '', mixed: '', note: null }).item.id;
    for (const [name, time, then] of [['Stretch', 18, 18], ['Journal', null, night.from]] as const) {
      const id = add(name, time);
      const page = await render(<AddItem store={store} edit={id} />, { wrapper });
      await press(screen.getByRole('checkbox', { name: night.name }));
      await press(screen.getByTestId('routines-add-save'));
      expect(store.read().items.find(i => i.id === id)).toMatchObject({ routines: ['night'], h: then });
      await page.unmount();
    }
  });

  it('asks before it removes, keeps History, and can be undone', async () => {
    const store = demoStore(), sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    await render(<AddItem store={store} edit="mag" />, { wrapper });
    await press(screen.getByTestId('routines-remove-item'));
    const [options, choose] = sheet.mock.calls[0];
    expect(options).toMatchObject({ title: 'Remove Magnesium glycinate?', message: 'It leaves your routines and its tab. What you logged stays in History.', options: ['Remove item', 'Cancel'], destructiveButtonIndex: [0] });
    // Cancel changes nothing.
    await act(async () => { choose(1); });
    expect(store.read().items.some(i => i.id === 'mag')).toBe(true);
    await act(async () => { choose(0); });
    expect(store.read().items.some(i => i.id === 'mag')).toBe(false);
    expect(toasts()).toEqual(['Magnesium glycinate removed']);
    const history = await render(<RoutineHistory store={store} initial="night" />, { wrapper });
    expect(screen.getByText('Removed today')).toBeTruthy();
    await act(async () => { jest.mocked(showToast).mock.calls[0][1]!.action!.onAction(); });
    expect(store.read().items.some(i => i.id === 'mag')).toBe(true);
    expect(screen.queryByText('Removed today')).toBeNull();
    await history.unmount();
    sheet.mockRestore();
  });

  it('says so when it is not there any more', async () => {
    await render(<AddItem store={demoStore()} edit="gone" />, { wrapper });
    expect(screen.getByText('This item isn’t here anymore')).toBeTruthy();
  });
});

describe('the tabs', () => {
  const Routines = () => { const Page = require('../src/app/(tabs)/routines').default as () => React.ReactElement; return <Page />; };
  const open = async () => {
    const repo = memoryRepository();
    jest.mocked(useAuth).mockReturnValue({ repository: repo, demo: true } as unknown as ReturnType<typeof useAuth>);
    await render(<Routines />, { wrapper });
    return routinesStoreFor(repo as never);
  };
  const tabs = () => within(screen.getByLabelText('Routines sections')).getAllByRole('tab').map(x => x.props.accessibilityLabel);
  afterEach(async () => { await act(async () => { routinesTab.set('routines'); }); });

  it('gives a new type a tab, renames it, and takes the tab away with its last item', async () => {
    const store = await open(), before = tabs();
    const add = (over: object) => store.addItem({ name: 'Deep work', type: '', kind: 'check', amt: null, unit: '', routines: ['morning'], time: null, hand: '', mixed: '', note: null, ...over });
    let undo = () => {}, id = '';
    await act(async () => { const made = add({ newType: 'Focus' }); undo = made.undo; id = made.item.type; });
    expect(tabs()).toEqual([...before, 'Focus']);
    await press(screen.getByRole('tab', { name: 'Focus' }));
    expect(screen.getByText('1 item')).toBeTruthy();
    await press(screen.getByText('Add to Focus'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/routines/add', params: { type: id } });
    await press(screen.getByText('Rename Focus'));
    await type('routines-rename', 'Deep focus');
    await press(screen.getByTestId('routines-rename-save'));
    expect(tabs()).toEqual([...before, 'Deep focus']);
    expect(toasts()).toEqual(['Renamed to Deep focus']);
    await act(async () => { undo(); });
    expect(tabs()).toEqual(before);
    expect(screen.getByRole('tab', { name: 'Routines' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('shows Boosters while there is one, and an item in no routine says so and opens', async () => {
    const store = await open();
    expect(tabs()).not.toContain('Boosters');
    let id = '';
    await act(async () => { id = store.addItem({ name: 'Caffeine', type: 'Enhancer', kind: 'check', amt: null, unit: '', routines: [], time: null, hand: '', mixed: '', note: null }).item.id; });
    await press(screen.getByRole('tab', { name: 'Boosters' }));
    expect(screen.getByText('1 booster')).toBeTruthy();
    await press(screen.getByLabelText('Caffeine, Not in a routine'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/routines/add', params: { edit: id } });
  });

  it('has no Injection sites anywhere on Peptides', async () => {
    await open();
    await act(async () => { routinesTab.set('peptides'); });
    expect(screen.queryByText(/site/i)).toBeNull();
    expect(screen.getByText('Unit converter')).toBeTruthy();
    expect(screen.getByText('Add a peptide')).toBeTruthy();
  });
});

describe('a peptide with no count entered', () => {
  it('shows no ring and no count, and one with a count keeps both', async () => {
    const repo = memoryRepository();
    jest.mocked(useAuth).mockReturnValue({ repository: repo, demo: true } as unknown as ReturnType<typeof useAuth>);
    const Page = require('../src/app/(tabs)/routines').default as () => React.ReactElement;
    await render(<Page />, { wrapper });
    await act(async () => {
      routinesStoreFor(repo as never).addItem({ name: 'Peptide C', type: 'Peptide', kind: 'dose', amt: 2, unit: 'mg', routines: ['night'], time: null, hand: '', mixed: '', note: null });
      routinesTab.set('peptides');
    });
    expect(screen.getByLabelText(/^Peptide C, 2 mg\. Next /)).toBeTruthy();
    expect(screen.queryByLabelText(/^Peptide C.* doses left/)).toBeNull();
    expect(screen.getByLabelText(/^Peptide A, 250 mcg, 13 of 20 doses left/)).toBeTruthy();
    await act(async () => { routinesTab.set('routines'); });
  });
});

it('routes to the pick sheet with what was asked', () => {
  const done = jest.fn();
  routinesRoutes.pick({ kind: 'one', done });
  expect(pickAsked()).toEqual({ kind: 'one', done });
});
