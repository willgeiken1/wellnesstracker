// A sheet's header sat above its list, and on iPhone it covered Change split's first card with no way to scroll back
// to it. Every sheet that scrolls now keeps its header pinned inside the one scroll view, as the tile tray does.
import { render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { Text } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { Sheet, SheetHeader } from '../src/components/sheet';
import { FoodSheet } from '../src/features/food/sheet';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useNavigation: () => ({ canGoBack: () => true, addListener: () => () => {} }),
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
type Node = ReturnType<typeof screen.getByText>;
/** The native scroll view that holds this element, if any. */
function scrollOf(node: Node) {
  for (let p: Node | null = node; p; p = p.parent) if (p.type === 'RCTScrollView') return p;
  return null;
}

test('a kit sheet pins its header inside the scroll view that holds its first option', async () => {
  await render(<Sheet header={<SheetHeader title="Change split" testID="head" />}><Text>Your split</Text></Sheet>, { wrapper });
  const list = scrollOf(screen.getByText('Your split'));
  expect(list).not.toBeNull();
  expect(scrollOf(screen.getByTestId('head'))).toBe(list);
  expect(list!.props.stickyHeaderIndices).toEqual([0]);
});

test('a sheet that does not scroll keeps its header above the body', async () => {
  await render(<Sheet scroll={false} header={<SheetHeader title="Log weight" testID="head" />}><Text>72.4</Text></Sheet>, { wrapper });
  expect(scrollOf(screen.getByTestId('head'))).toBeNull();
});

test('a Food sheet pins its header inside its scroll view, with the footer outside it', async () => {
  await render(<FoodSheet header={<SheetHeader title="Log food" testID="head" />} footer={<Text>Tray</Text>}><Text>Breakfast</Text></FoodSheet>, { wrapper });
  const list = scrollOf(screen.getByText('Breakfast'));
  expect(scrollOf(screen.getByTestId('head'))).toBe(list);
  expect(list!.props.stickyHeaderIndices).toEqual([0]);
  expect(scrollOf(screen.getByText('Tray'))).toBeNull();
});
