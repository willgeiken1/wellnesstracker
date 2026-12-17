// The + button's arc: every name sits on the right of its button, like the Food arc, except the top one, which sits on the left
// where the arc meets the screen edge. Before, a wide name flipped to the left on any row and could cover its own button
// (Routines' Add item hid its icon), and the second row up flipped on Home, Training and Progress.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ThemeProvider } from '../src/design/theme-provider';
import { Fan, Scrim, type FanAction } from '../src/features/shell/fan';
import { fitTileHint, hintWidth, layoutDock, menuCard } from '../src/features/shell/geometry';
import { ACTIONS as CATALOGUE, defaultHints, PAGE_KEYS } from '../src/features/shell/pages';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));

const ACTIONS: FanAction[] = [
  { id: 'add', label: 'Add item', hint: 'Supplement, habit or dose', hints: ['Supplement, habit or dose', 'Dose or habit'], icon: 'capsule' as FanAction['icon'] },
  { id: 'due', label: 'Check off', hint: 'Screens off, 8:30 PM', hints: ['Screens off, 8:30 PM', 'Screens off'], icon: 'checks' as FanAction['icon'] },
  { id: 'conv', label: 'Converter', hint: 'mg, mcg, IU, mL', icon: 'swap' as FanAction['icon'] },
  { id: 'order', label: 'Reorder', hint: 'Drag your list', icon: 'reorder' as FanAction['icon'] },
];
const W = 402, H = 874, PLUS = { x: 361, y: 808 };

async function open(actions = ACTIONS, width = W) {
  await render(<ThemeProvider><Fan open width={width} height={H} plus={PLUS} pageLabel="Routines" color="sleep" actions={actions}
    onRun={() => {}} onCustomize={() => {}} onClose={() => {}} /></ThemeProvider>);
}
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, number | string>;

// Flow Fit (mockup v33, Will picked it Dec 10): the + opens a card right above the dock, the actions in a two-column grid.
test('the + menu is one card above the dock, with the page name and Customize on its title row', async () => {
  await open();
  const card = style('fan-card');
  expect(card).toMatchObject({ position: 'absolute', left: 12, right: 12, bottom: menuCard(W, H, PLUS, 4).bottom, borderRadius: 21 });
  // 12 pt clear of the dock, whose top is level with the top of the 56 pt + (mockup v33).
  expect(H - (card.bottom as number)).toBeCloseTo(PLUS.y - 28 - 12, 5);
  expect(style('fan-page')).toMatchObject({ fontSize: 17 });
  expect(screen.getByText('Routines')).toBeTruthy();
  expect(screen.getByTestId('fan-customize')).toBeTruthy();
});

test('the actions are tiles two to a row, in order, and an odd last one spans the row', async () => {
  await open([...ACTIONS, { id: 'pause', label: 'Pause', hint: 'Travel or a break', icon: 'pause' as FanAction['icon'] }]);
  expect(screen.getAllByRole('menuitem').map(item => item.props.testID)).toEqual(['fan-customize', 'fan-add', 'fan-due', 'fan-conv', 'fan-order', 'fan-pause']);
  expect(style('fan-add-tile')).toMatchObject({ flexDirection: 'column', minHeight: 96 });
  expect(style('fan-pause-tile')).toMatchObject({ flexDirection: 'row', minHeight: 64 });
  expect(StyleSheet.flatten(screen.getByTestId('fan-pause').props.style)).toMatchObject({ width: '100%' });
});

test('each tile shows the fullest hint that fits one line, and nothing is cut off', async () => {
  await open(ACTIONS, 375);
  const room = menuCard(375, H, PLUS, 4).room;
  ACTIONS.forEach(a => {
    const want = fitTileHint(a.hints ?? [a.hint], room), hint = screen.getByTestId(`fan-${a.id}-hint`);
    expect(hint).toHaveTextContent(want.text);
    expect(hint.props.numberOfLines).toBe(want.fits ? 1 : undefined);
  });
  // A 375 pt phone has 135.5 pt of line in a half tile, so Add item drops to its short hint.
  expect(screen.getByText('Dose or habit')).toBeTruthy();
  for (const a of ACTIONS) expect(screen.getByText(a.label).props.numberOfLines).toBeUndefined();
});

// Every action can be in any tile, since people choose and order their own. Each default action's hint fits one line of a
// half tile on a 393 pt iPhone and wider; on a 375 pt one a hint may wrap to a second line, which the tile makes room for.
test('every default hint fits one line of a tile on a 393 pt iPhone and wider', () => {
  const misses: string[] = [];
  for (const w of [393, 402, 430, 440]) {
    const room = menuCard(w, 874, layoutDock(w, 874, 34, 5, [0, 1, 2, 3, 4], 0).plusCenter, 4).room;
    for (const page of PAGE_KEYS) for (const action of CATALOGUE[page]) {
      const hint = fitTileHint(defaultHints(action, new Date(2026, 0, 1, 8)), room);
      if (!hint.fits) misses.push(`${page}/${action.id} "${hint.text}" ${Math.round(hintWidth(hint.text))} > ${Math.round(room)} at ${w} pt`);
    }
  }
  expect(misses).toEqual([]);
});

// Closing the actions faded the scrim out over 200 ms while it still took every tap, so a tap on the page right after
// (a tab, the Settings initial) did nothing.
test('the scrim lets taps through to the page as soon as the actions close', async () => {
  const view = await render(<ThemeProvider><Scrim open onClose={() => {}} /></ThemeProvider>);
  expect(screen.getByTestId('fan-scrim')).toHaveProp('pointerEvents', 'auto');
  await view.rerender(<ThemeProvider><Scrim open={false} onClose={() => {}} /></ThemeProvider>);
  const scrim = screen.queryByTestId('fan-scrim');
  if (scrim) expect(scrim).toHaveProp('pointerEvents', 'none');
});

// On the phone the page's own text read through the dim scrim next to the page name and Customize. The kit's scrim blurs
// the page (backdrop-filter: blur(14px)) and names the page in small capitals; the app now does both.
test('the scrim blurs the page behind the actions, as the kit does', async () => {
  await render(<ThemeProvider><Scrim open onClose={() => {}} /></ThemeProvider>);
  const blur = screen.getByTestId('fan-scrim-blur');
  expect(blur).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId('fan-scrim').props.style).backgroundColor).toBeUndefined();
});
// On the phone the blur popped in at the end of the opening: iOS can't fade a blur view through its opacity. The blur view
// now stays fully opaque and eases its own amount, and only the dim colour over it fades.
test('the scrim eases the blur by its amount, never by fading the blur view', async () => {
  await render(<ThemeProvider><Scrim open onClose={() => {}} /></ThemeProvider>);
  const faded = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).opacity;
  expect(faded('fan-scrim')).toBeUndefined();
  expect(faded('fan-scrim-blur')).toBeUndefined();
  const blurView = screen.getByTestId('fan-scrim-blur').children[0] as { props: { intensity?: number; animatedProps?: { intensity: number } } };
  expect(blurView.props.animatedProps?.intensity).toBeGreaterThan(0);
  expect(screen.getByTestId('fan-scrim-dim')).toBeTruthy();
});
