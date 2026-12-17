// Every list that shows drag handles reorders in place by dragging them; there is no separate Reorder screen or mode
// (Will, Dec 13; mockup v35 draglist.js). The finger itself is exercised on a device; here, which lists draw the shared
// handle, that the logger has no Reorder button under its list, and that each row's VoiceOver moves land in the data.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { Text } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { DragGrip } from '../src/components/drag-grip';
import { DragList } from '../src/components/drag-list';
import { TrainingLogger } from '../src/features/workout/logger/screen';
import { ContainersSheet } from '../src/features/food/containers-sheet';
import { readWater } from '../src/features/food/water';
import { WorkoutStore } from '../src/data/workout/store';
import { memoryRepository } from './workout-repository';

let mockRepository: ReturnType<typeof memoryRepository> | null = null;
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ pending: 0, syncStatus: 'idle', demo: false, repository: mockRepository }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }, useIsFocused: () => true, useLocalSearchParams: () => ({}) }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), notificationAsync: jest.fn(), ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock('../src/features/shell/toast', () => ({ showToast: jest.fn(), ShellToast: () => null }));
jest.mock('../src/features/tiles/tile-surface', () => ({ TileSurface: () => null }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const hidden = { includeHiddenElements: true } as const;

describe('the shared handle', () => {
  test('draws only inside a DragList, so a row shown elsewhere never has a handle that cannot drag', async () => {
    await render(<><DragGrip testID="loose" color="#888" />
      <DragList data={['a']} keyOf={r => r} onReorder={() => {}} renderItem={r => <><DragGrip testID={`in-${r}`} color="#888" /><Text>{r}</Text></>} /></>, { wrapper });
    expect(screen.queryByTestId('loose', hidden)).toBeNull();
    const grip = screen.getByTestId('in-a', hidden);
    // 44 pt to press, and hidden from VoiceOver: the row gives Move earlier and Move later instead.
    expect(grip.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ width: 44, height: 44 })]));
    expect(grip.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});

describe('workout in progress', () => {
  function workout() {
    mockRepository = memoryRepository();
    const w = new WorkoutStore(mockRepository as never), s = w.start(undefined, Date.now());
    const ids = ['Back Squat', 'Leg Press', 'Leg Curl'].map(n => w.addExercise(s.id, n, 2).id);
    const names = () => w.entries(s.id).map(e => String(e.data.exercise));
    return { ids, names };
  }

  test('each exercise, folded or in focus, has a handle; under the list there is no Reorder, only Discard workout', async () => {
    const { ids } = workout();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    for (const id of ids) expect(screen.getByTestId(`logger-grip-${id}`, hidden)).toBeTruthy();
    expect(screen.queryByText('Reorder')).toBeNull();
    expect(screen.queryByText('Discard')).toBeNull();
    expect(screen.getByText('Discard workout')).toBeTruthy();
  });

  test('a folded exercise moves a place later or earlier with VoiceOver, right in the list', async () => {
    const { names } = workout();
    await render(<TrainingLogger />, { wrapper });
    await act(async () => {});
    // The first exercise is in focus; the folded ones are buttons that open them.
    const fold = () => screen.getByRole('button', { name: /^Leg press, / });
    expect(fold().props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['moveUp', 'moveDown']);
    await act(async () => { fireEvent(fold(), 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } }); });
    expect(names()).toEqual(['Back Squat', 'Leg Curl', 'Leg Press']);
    await act(async () => { fireEvent(fold(), 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } }); });
    await act(async () => { fireEvent(fold(), 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } }); });
    expect(names()).toEqual(['Leg Press', 'Back Squat', 'Leg Curl']);
  });
});

describe('water containers', () => {
  test('every container drags by the shared handle and moves with Move earlier and Move later', async () => {
    const repo = mockRepository = memoryRepository(), cs = readWater(repo).containers;
    await render(<ContainersSheet repo={repo} />, { wrapper });
    for (const c of cs) expect(screen.getByTestId(`container-grip-${c.id}`, hidden)).toBeTruthy();
    const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^Edit ${name}, `) });
    // The first has no Move earlier and the last no Move later.
    expect(row(cs[0].name).props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['moveDown']);
    expect(row(cs[cs.length - 1].name).props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['moveUp']);
    await act(async () => { fireEvent(row(cs[0].name), 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } }); });
    expect(readWater(repo).containers.map(c => c.id)).toEqual([cs[1].id, cs[0].id, ...cs.slice(2).map(c => c.id)]);
  });
});
