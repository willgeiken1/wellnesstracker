import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View, findNodeHandle, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UnderBar } from '@/components/blur-bar';
import { DragScrollProvider, useDragScrollHost } from '@/components/drag-list';
import { ShellToast } from '@/features/shell/toast';
import { ASheet, type Detent, type SheetSpec } from './a-sheet';
import { useA } from './a-ui';

/**
 * A split editor screen (`.scrl` under `.nav`): the nav bar fixed at the top, the page in the 16 pt gutter, and its
 * sheet over everything. While a sheet rests at half the page keeps that much room at its end (`--hid`), so every row
 * can still be scrolled up above it and tapped.
 */
/** A drawn row, as a ref gives it: enough to find where it is on screen. */
type Node = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
/** Rows a half sheet can be about: `ref(key)` on each, and APage scrolls the one named by `focus` into view above the sheet. */
export interface Revealer { ref: (key: string) => (node: Node | null) => void; get: (key: string) => Node | undefined }
export function useRevealer(): Revealer {
  const [r] = useState(() => {
    const nodes = new Map<string, Node>();
    return { ref: (key: string) => (node: Node | null) => { if (node) nodes.set(key, node); else nodes.delete(key); }, get: (key: string) => nodes.get(key) };
  });
  return r;
}

export function APage({ nav, children, sheet, open, onCloseSheet, onClosed, reveal, focus, opener, testID }: {
  nav: ReactNode; children: ReactNode; sheet: SheetSpec | null; open: boolean; onCloseSheet: () => void; onClosed: () => void;
  /** The row the open sheet is about (a key given to `reveal.ref`): kept in view above a half sheet, as the mockup does. */
  reveal?: Revealer; focus?: string;
  /** What opened the sheet (a key given to `reveal.ref`): VoiceOver goes back to it when the sheet closes. */
  opener?: string; testID?: string;
}) {
  const a = useA(), insets = useSafeAreaInsets(), { height: winH } = useWindowDimensions();
  const [room, setRoom] = useState(0);
  // The page's scroller, which a row held near its top or bottom edge scrolls (components/drag-list).
  const host = useDragScrollHost(insets.top + 52);
  // With a half sheet up, the row it is about scrolls up just clear of it (or down from under the bar).
  useEffect(() => {
    const node = focus && room ? reveal?.get(focus) : undefined;
    if (!node) return;
    const id = setTimeout(() => node.measureInWindow((_x, top, _w, h) => {
      const low = winH - room - 16, high = insets.top + 64;
      const by = top + h > low ? top + h - low : top < high ? top - high : 0;
      if (by) host.ref.current?.scrollTo({ y: Math.max(0, host.value.offset.get() + by), animated: !a.k.reduceMotion });
    }), 60);
    return () => clearTimeout(id);
  }, [focus, room, winH, insets.top, a.k.reduceMotion, reveal, host.ref, host.value.offset]);
  // When the sheet closes, VoiceOver goes back to what opened it (the row it was last about, after a retarget).
  const from = useRef<string | undefined>(undefined);
  useEffect(() => { if (open && opener) from.current = opener; }, [open, opener]);
  useEffect(() => {
    if (open || !from.current) return;
    const key = from.current;
    from.current = undefined;
    const id = setTimeout(() => {
      const node = reveal?.get(key) as unknown as Parameters<typeof findNodeHandle>[0] | undefined;
      const handle = node ? findNodeHandle(node) : null;
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }, a.k.reduceMotion ? 50 : 480);
    return () => clearTimeout(id);
  }, [open, reveal, a.k.reduceMotion]);
  return <View style={{ flex: 1, backgroundColor: a.bg }}>
    <UnderBar bar={nav}>{top =>
      <Animated.ScrollView ref={host.ref} testID={testID} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets scrollIndicatorInsets={{ top }}
        scrollEventThrottle={16} onContentSizeChange={host.onContentSizeChange}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: top + 8, paddingBottom: Math.max(insets.bottom + 34, room ? room + 20 : 0) }}>
        <DragScrollProvider value={host.value}>{children}</DragScrollProvider>
      </Animated.ScrollView>}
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
