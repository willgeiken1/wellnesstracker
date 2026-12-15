// The shared drag-to-reorder list (components/drag-list.tsx) and the arithmetic it runs on the UI thread
// (components/drag-order.ts). The finger itself is exercised on a device; here, where rows land and what the data gets.
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { PropsWithChildren } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { DragHandle, DragList } from '../src/components/drag-list';
import { dropAt, edgeSpeed, heightsOf, moveItem, nextOffset, previewOrder, ROW_GUESS, topOf, totalOf } from '../src/components/drag-order';

jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ repository: null }) }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;

describe('the reorder result', () => {
  test('a move takes the item out and puts it back at its new place', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c', 'd'], 1, 2)).toEqual(['a', 'c', 'b', 'd']);
  });
  test('a move to the same place or out of range changes nothing, and never mutates the list', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 1, 1)).toEqual(list);
    expect(moveItem(list, -1, 2)).toEqual(list);
    expect(moveItem(list, 0, 3)).toEqual(list);
    moveItem(list, 0, 2);
    expect(list).toEqual(['a', 'b', 'c']);
  });
  test('a held row passes a neighbour once it is more than half way over it, by each row\'s own height', () => {
    const h = [60, 60, 120, 60];
    expect(dropAt(0, 29, h)).toBe(0);
    expect(dropAt(0, 31, h)).toBe(1);
    // Past row 1 (60) and more than half of row 2 (120): 60 + 61.
    expect(dropAt(0, 119, h)).toBe(1);
    expect(dropAt(0, 121, h)).toBe(2);
    expect(dropAt(0, 10_000, h)).toBe(3);
    expect(dropAt(3, -31, h)).toBe(3);
    expect(dropAt(3, -61, h)).toBe(2);
    expect(dropAt(3, -10_000, h)).toBe(0);
  });
  test('while a row is held the others stand in the order it would land in; its slot tops follow measured heights', () => {
    const m = { a: 50, b: 70, c: 90 };
    expect(previewOrder(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(previewOrder(['a', 'b', 'c'], -1, 2)).toEqual(['a', 'b', 'c']);
    expect(topOf(['b', 'c', 'a'], m, 'a')).toBe(160);
    expect(topOf(['b', 'c', 'a'], m, 'b')).toBe(0);
    expect(totalOf(['a', 'b', 'c'], m)).toBe(210);
    // A row not measured yet counts as a usual row.
    expect(heightsOf(['a', 'x'], m)).toEqual([50, ROW_GUESS]);
  });
  test('auto-scroll: still in the middle, faster the closer to an edge, and never past either end', () => {
    expect(edgeSpeed(400, 0, 800)).toBe(0);
    expect(edgeSpeed(10, 0, 800)).toBeLessThan(edgeSpeed(60, 0, 800));
    expect(edgeSpeed(10, 0, 800)).toBeLessThan(0);
    expect(edgeSpeed(790, 0, 800)).toBeGreaterThan(edgeSpeed(740, 0, 800));
    expect(edgeSpeed(790, 0, 800)).toBeGreaterThan(0);
    expect(nextOffset(5, -14, 2000, 800)).toBe(0);
    expect(nextOffset(1195, 14, 2000, 800)).toBe(1200);
    expect(nextOffset(500, 14, 600, 800)).toBe(0);
  });
});

describe('DragList', () => {
  test('draws every row with its place, first and last, and a handle that is hidden from VoiceOver', async () => {
    const rows = ['Push', 'Pull', 'Legs'];
    await render(<DragList data={rows} keyOf={r => r} onReorder={() => {}} testID="list"
      renderItem={(r, info) => <DragHandle testID={`grip-${r}`}><Text>{`${info.index + 1}. ${r}${info.first ? ' first' : ''}${info.last ? ' last' : ''} ${info.order.join(',')}`}</Text></DragHandle>} />, { wrapper });
    expect(screen.getByText('1. Push first Push,Pull,Legs', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('2. Pull Push,Pull,Legs', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('3. Legs last Push,Pull,Legs', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('grip-Push', { includeHiddenElements: true }).props.importantForAccessibility).toBe('no-hide-descendants');
  });
  test('a new order from the data is what it draws', async () => {
    const onReorder = jest.fn();
    const draw = (rows: string[]) => <DragList data={rows} keyOf={r => r} onReorder={onReorder} renderItem={(r, info) => <Text>{`${info.index}:${r}`}</Text>} />;
    const view = await render(draw(['a', 'b', 'c']), { wrapper });
    await view.rerender(draw(['c', 'a', 'b']));
    expect(screen.getByText('0:c')).toBeTruthy();
    expect(screen.getByText('2:b')).toBeTruthy();
    expect(onReorder).not.toHaveBeenCalled();
  });
});

describe('the logger list: a drag moves the exercise in place', () => {
  test('moveEntryTo puts the exercise at the drop place and renumbers every position, sets kept', () => {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { memoryRepository } = require('./workout-repository');
    const { WorkoutStore } = require('../src/data/workout/store');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const w = new WorkoutStore(memoryRepository());
    const s = w.start(undefined, Date.now());
    const ids = ['Squat', 'Bench', 'Row', 'Curl'].map(n => w.addExercise(s.id, n, 2).id);
    const names = () => w.entries(s.id).map((e: { data: { exercise: string } }) => e.data.exercise);
    const sets = w.sets(ids[0]).length;
    w.moveEntryTo(ids[0], 2);
    expect(names()).toEqual(['Bench', 'Row', 'Squat', 'Curl']);
    expect(w.entries(s.id).map((e: { data: { position: number } }) => e.data.position)).toEqual([0, 1, 2, 3]);
    expect(w.sets(ids[0])).toHaveLength(sets);
    w.moveEntryTo(ids[3], 0);
    expect(names()).toEqual(['Curl', 'Bench', 'Row', 'Squat']);
    w.moveEntryTo(ids[3], 9);
    w.moveEntryTo('nope', 1);
    expect(names()).toEqual(['Curl', 'Bench', 'Row', 'Squat']);
  });
});
