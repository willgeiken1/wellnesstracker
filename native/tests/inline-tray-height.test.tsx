// Will, Dec 20 (TestFlight): in a workout an exercise's ⋯ turned and no menu opened. The tray's animated style set
// `height: 0` while closed and then `{}` while open and not yet measured. On iPhone Reanimated never unsets a key an
// animated style once set, and the style from the first render stays in the view's props, so the tray stayed 0 tall.
// The tray now always carries the same key, maxHeight: 0 closed, unbounded open until measured, then its own height.
import { act, render, screen } from '@testing-library/react-native';
import type { PropsWithChildren } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { InlineTray } from '../src/components/inline-actions';

const wrapper = ({ children }: PropsWithChildren) => <ThemeProvider>{children}</ThemeProvider>;
const boxStyle = () => StyleSheet.flatten(screen.getByTestId('tray', { includeHiddenElements: true }).props.style) as Record<string, unknown>;
const sizeKeys = (s: Record<string, unknown>) => Object.keys(s).filter(k => /height/i.test(k) && s[k] !== undefined).sort();

test('the tray keeps the same size key closed, open before it is measured, and open after', async () => {
  const tray = (open: boolean) => <InlineTray open={open} gap={12} testID="tray"><Text>History</Text></InlineTray>;
  const view = await render(tray(false), { wrapper });
  const closed = boxStyle();
  expect(closed.maxHeight).toBe(0);
  await view.rerender(tray(true));
  const unmeasured = boxStyle();
  expect(unmeasured.maxHeight as number).toBeGreaterThan(10000);
  // Measured: the pieces' box (the gap is padding inside it) bounds the tray.
  let inner = screen.getByText('History').parent;
  while (inner && !inner.props.onLayout) inner = inner.parent;
  await act(async () => { inner!.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 140 } } }); });
  await act(async () => { await new Promise(r => setTimeout(r, 700)); });
  const measured = boxStyle();
  expect(measured.maxHeight).toBe(140);
  for (const s of [closed, unmeasured, measured]) expect(sizeKeys(s)).toEqual(['maxHeight']);
  // Closing runs the same key back to 0 (the test renderer reads the style on a render, so render once more).
  await view.rerender(tray(false));
  await act(async () => { await new Promise(r => setTimeout(r, 700)); });
  await view.rerender(tray(false));
  expect(boxStyle().maxHeight).toBe(0);
});
