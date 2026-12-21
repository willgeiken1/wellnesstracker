// Will, Dec 20 (TestFlight, twice): in a workout an exercise's ⋯ turned and its menu didn't show, then (after PR 343)
// showed a few points of it with the sets drawn over the rest. Both times the tray sized itself with an animated height,
// then an animated maxHeight, which the browser honoured and the iPhone didn't. The tray no longer sizes itself at all:
// open, its pieces sit in the card's flow at their own height; closed, they aren't drawn.
import { render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { InlineTray } from '../src/components/inline-actions';

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const sizeKeys = (style: unknown) => Object.entries(StyleSheet.flatten(style as never) ?? {}).filter(([k, v]) => /height/i.test(k) && v !== undefined).map(([k]) => k);

test('an open tray lays its pieces out at their own height, with no size of its own; a closed one draws none', async () => {
  const tray = (open: boolean) => <InlineTray open={open} gap={12} testID="tray"><Text>History</Text></InlineTray>;
  const view = await render(tray(false), { wrapper });
  expect(screen.queryByText('History', { includeHiddenElements: true })).toBeNull();
  await view.rerender(tray(true));
  expect(screen.getByText('History')).toBeTruthy();
  // Nothing from the text up to the tray itself carries a height or maxHeight.
  let node = screen.getByText('History').parent;
  const box = screen.getByTestId('tray');
  for (;;) {
    expect(sizeKeys(node!.props.style)).toEqual([]);
    if (node === box) break;
    node = node!.parent;
  }
  await view.rerender(tray(false));
  expect(screen.getByTestId('tray', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
});
