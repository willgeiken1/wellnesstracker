// Lifting a row must not rebuild it under the finger. On iOS a view that has a shadow and clips its content keeps that
// content in an extra view (React Native's RCTViewComponentView, currentContainerView). A row that gains both as it lifts
// has everything inside it moved there, which cancels the drag at once, so the split editor's rows never moved.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import type { PropsWithChildren, ReactNode } from 'react';
import { ThemeProvider } from '../src/design/theme-provider';
import { SortList } from '../src/features/splits/a-list';

let mockHeld = '';
jest.mock('expo-haptics', () => ({ impactAsync: () => Promise.resolve(), selectionAsync: () => Promise.resolve(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('../src/auth/provider', () => ({ useAuth: () => ({ repository: null }) }));
jest.mock('../src/components/drag-list', () => ({
  ...jest.requireActual('../src/components/drag-list'),
  DragList: ({ data, keyOf, renderItem }: { data: { key: string }[]; keyOf: (i: { key: string }) => string; renderItem: (i: { key: string }, info: object) => ReactNode }) =>
    data.map((item, index) => {
      const { Fragment, createElement } = jest.requireActual('react');
      return createElement(Fragment, { key: keyOf(item) }, renderItem(item, { index, first: index === 0, last: index === data.length - 1,
        dragging: keyOf(item) === mockHeld, anyDragging: !!mockHeld, order: data.map(keyOf) }));
    }),
}));

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const items = ['push', 'pull'].map(key => ({ key, label: key, name: key, testID: `row-${key}`, content: <Text>{key}</Text>,
  below: <Text>{`${key} settings`}</Text>, expanded: true, actions: [{ id: 'delete', label: 'Delete', icon: 'trash' as never, kind: 'del' as const, run: () => {} }] }));
/** Every view of the row, outside in, with what its style says about a shadow and clipping. */
async function rowViews(held: string) {
  mockHeld = held;
  const view = await render(<SortList items={items} inset={0} onMove={() => {}} />, { wrapper });
  const out: { shadow: boolean; clips: boolean; collapsable: unknown }[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === 'string') return;
    const style = (StyleSheet.flatten(n.props.style as never) ?? {}) as { boxShadow?: unknown; overflow?: string };
    out.push({ shadow: !!style.boxShadow, clips: style.overflow === 'hidden', collapsable: n.props.collapsable });
    n.children?.forEach(walk);
  };
  walk(screen.getByTestId('row-push', { includeHiddenElements: true }).toJSON() as unknown as Node);
  await view.unmount();
  return out;
}

test('a lifted split row has its shadow and its rounded clipping on two views that are both there before it lifts', async () => {
  const rest = await rowViews(''), lifted = await rowViews('push');
  expect(lifted[0]).toMatchObject({ shadow: true, clips: false });
  expect(lifted[1]).toMatchObject({ shadow: false, clips: true, collapsable: false });
  expect(lifted.filter(v => v.shadow && v.clips)).toEqual([]);
  // Nothing is added or removed around the row's content as it lifts, and the inner view is never flattened away.
  expect(lifted).toHaveLength(rest.length);
  expect(rest[1]).toMatchObject({ collapsable: false });
});
