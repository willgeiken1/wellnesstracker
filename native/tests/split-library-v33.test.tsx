// Change split (Flow Fit, mockup v33): its copy, the preset cards' badge and footer, and the three-day Push Pull Legs preset.
// Made-up sample data only.
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { router } from 'expo-router';
import { ThemeProvider } from '../src/design/theme-provider';
import { SplitStore } from '../src/features/splits/store';
import { SplitLibrarySheet, SplitNewSheet, SplitSetupSheet, libraryMeta } from '../src/features/splits/sheets';
import { LIBRARY_PRESETS, SPLIT_PRESETS, splitPreset } from '../src/features/splits/presets';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository>;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissAll: jest.fn(), canDismiss: () => true, canGoBack: () => true },
  useIsFocused: () => true, useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
}));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));
jest.mock('../src/features/workout/action-sheet', () => ({ actionSheet: jest.fn() }));
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), notificationAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const fresh = () => { mockRepository = memoryRepository(); return new SplitStore(mockRepository as never); };
async function choose(key: string) {
  const store = fresh();
  const view = await render(<SplitSetupSheet presetKey={key} />, { wrapper });
  await fireEvent.press(screen.getByTestId('split-use'));
  await view.unmount();
  return store;
}

test('the library lists the three-day Push Pull Legs right after the six-day one; the Training picker keeps its six', () => {
  expect(LIBRARY_PRESETS.map(p => `${p.name} ${p.days.length}`)).toEqual(['Push Pull Legs 6', 'Push Pull Legs 3', 'Upper Lower 4', 'Full body 3', 'Arnold split 3', 'Bro split 5', 'PHUL 4']);
  expect(SPLIT_PRESETS).toHaveLength(6);
  const three = splitPreset('ppl3')!;
  expect(three.blurb).toBe('One push, one pull and one legs day. Easy to fit around a busy week.');
  expect(three.days.map(d => d.name)).toEqual(['Push', 'Pull', 'Legs']);
  expect(three.days.map(d => d.ex)).toEqual(SPLIT_PRESETS[0].days.slice(0, 3).map(d => d.ex));
  expect([three.perWeek, three.week]).toEqual([3, [0, -1, 1, -1, 2, -1, -1]]);
});

test('Change split reads as v33: the sub-lines, the badges and each preset card\'s footer', async () => {
  await choose('ppl');
  await render(<SplitLibrarySheet />, { wrapper });
  expect(screen.getByTestId('split-library-meta').props.children).toBe('6 days · in order · 5 a week');
  expect(screen.getByText('Name it, then add your days')).toBeTruthy();
  expect(screen.getByText('Pick one below, then change any day')).toBeTruthy();
  expect(screen.getByText('Pressing, pulling and legs, each twice through. For 5 or 6 sessions a week.')).toBeTruthy();
  // The six-day one is current; the three-day one, with the same name, shows its days instead.
  expect(screen.getAllByText('Current')).toHaveLength(1);
  expect(screen.getByLabelText(/^Push Pull Legs, 3 days\. One push/)).toBeTruthy();
  const meta = (key: string) => screen.getByTestId(`split-preset-meta-${key}`).props.children.map((c: { props: { children: string } }) => c.props.children);
  expect(meta('ppl')).toEqual(['5 sessions a week', '6 days']);
  expect(meta('ppl3')).toEqual(['3 sessions a week', '3 days']);
  expect(meta('ul')).toEqual(['4 sessions a week', '4 days']);
});

test('the three-day Push Pull Legs is current once it is the split in use', async () => {
  await choose('ppl3');
  await render(<SplitLibrarySheet />, { wrapper });
  expect(screen.getByTestId('split-library-meta').props.children).toBe('3 days · in order · 3 a week');
  expect(screen.getByLabelText(/^Push Pull Legs, 6 days\./)).toBeTruthy();
  expect(screen.getAllByText('Current')).toHaveLength(1);
});

test('your split\'s line counts rest days apart and names set weekdays', () => {
  const day = (rest = false) => ({ rest }) as never;
  expect(libraryMeta({ def: { mode: 'rotate', perWeek: 4, week: [] } as never, days: [day(), day(), day(true), day(), day()] })).toBe('4 days and 1 rest · in order · 4 a week');
  expect(libraryMeta({ def: { mode: 'weekdays', perWeek: 3, week: [0, -1, 1, -1, 2, -1, -1] } as never, days: [day(), day(), day()] })).toBe('3 days · set weekdays · 3 a week');
});

describe('New split (mockup v33, split-new)', () => {
  test('from Training it opens on the chooser: a template or from scratch, and the note', async () => {
    fresh();
    await render(<SplitNewSheet />, { wrapper });
    expect(screen.getByText('New split')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start from a template. Push Pull Legs, Upper Lower, Full body and more. Change anything after.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start from scratch. Name it, then add your own days and exercises.' })).toBeTruthy();
    expect(screen.getByText('Your current split stays under Your splits, so you can switch back any time.')).toBeTruthy();
    expect(screen.queryByTestId('split-new-create')).toBeNull();
    await fireEvent.press(screen.getByTestId('split-new-choose-head-left'));
    expect(router.back).toHaveBeenCalled();
  });
  test('a template lists the presets with their days and opens one\'s setup; Back returns to the chooser', async () => {
    fresh();
    await render(<SplitNewSheet />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-new-template'));
    expect(screen.getByText('Templates')).toBeTruthy();
    expect(screen.getByText('Pick one to start from. You can rename, reorder or change any day after.')).toBeTruthy();
    expect(LIBRARY_PRESETS.map(p => screen.getByTestId(`split-new-tpl-${p.key}`))).toHaveLength(7);
    await fireEvent.press(screen.getByTestId('split-new-tpl-ppl3'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/training/split-setup', params: { key: 'ppl3' } });
    await fireEvent.press(screen.getByTestId('split-new-tpl-head-left'));
    expect(screen.getByTestId('split-new-choose')).toBeTruthy();
  });
  test('from scratch is the build form, with a back arrow to the chooser in the same sheet', async () => {
    fresh();
    (router.back as jest.Mock).mockClear();
    await render(<SplitNewSheet />, { wrapper });
    await fireEvent.press(screen.getByTestId('split-new-scratch'));
    expect(screen.getByTestId('split-new-create')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('split-new-head-back'));
    expect(screen.getByTestId('split-new-choose')).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
  });
  test('Start blank in Change split still opens straight on the build form', async () => {
    fresh();
    await render(<SplitNewSheet fromLibrary />, { wrapper });
    expect(screen.getByTestId('split-new-create')).toBeTruthy();
    expect(screen.queryByTestId('split-new-choose')).toBeNull();
  });
});
