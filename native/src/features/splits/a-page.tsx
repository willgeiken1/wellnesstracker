import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UnderBar } from '@/components/blur-bar';
import { ShellToast } from '@/features/shell/toast';
import { ASheet, type Detent, type SheetSpec } from './a-sheet';
import { useA } from './a-ui';

/**
 * A split editor screen (`.scrl` under `.nav`): the nav bar fixed at the top, the page in the 16 pt gutter, and its
 * sheet over everything. While a sheet rests at half the page keeps that much room at its end (`--hid`), so every row
 * can still be scrolled up above it and tapped.
 */
export function APage({ nav, children, sheet, open, onCloseSheet, onClosed, testID }: {
  nav: ReactNode; children: ReactNode; sheet: SheetSpec | null; open: boolean; onCloseSheet: () => void; onClosed: () => void; testID?: string;
}) {
  const a = useA(), insets = useSafeAreaInsets();
  const [room, setRoom] = useState(0);
  return <View style={{ flex: 1, backgroundColor: a.bg }}>
    <UnderBar bar={nav}>{top =>
      <ScrollView testID={testID} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets scrollIndicatorInsets={{ top }}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: top + 8, paddingBottom: Math.max(insets.bottom + 34, room ? room + 20 : 0) }}>
        {children}
      </ScrollView>}
    </UnderBar>
    <ASheet spec={sheet} open={open} onClose={onCloseSheet} onClosed={onClosed} testID={sheet ? `split-sheet-${sheet.kind}` : undefined}
      onDetent={(d: Detent | null, shown: number) => setRoom(d === 'half' ? shown : 0)} />
    <ShellToast bottom={Math.max(0, insets.bottom - 8)} />
  </View>;
}

/**
 * Which sheet a screen has up: `cur` stays while it slides away (`open` false), so it keeps what it showed, and
 * `closed` drops it. Showing another while one is up changes it in place.
 */
export function useSheetState<T>() {
  const [s, setS] = useState<{ cur: T; open: boolean } | null>(null);
  return {
    cur: s?.cur ?? null, open: !!s?.open,
    show: (cur: T) => setS({ cur, open: true }),
    close: () => setS(x => x && x.open ? { ...x, open: false } : x),
    closed: () => setS(x => x && !x.open ? null : x),
  };
}
