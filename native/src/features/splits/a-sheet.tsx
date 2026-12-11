import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { KitText } from '@/components/themed-text';
import { SurfaceContext } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useA } from './a-ui';

/*
 * The split editor's sheets, direction A (split-editor-final `.sht`): they rise inside the screen, rest at half or full
 * and follow the finger. Swap and a weekday rest at half and let the page above them take taps, so tapping another
 * exercise or weekday changes what the open sheet is about in place: it never closes and opens again.
 */

export type Detent = 'half' | 'full';
const EASE = Easing.bezier(0.32, 0.72, 0, 1);

export interface SheetSpec {
  /** Which sheet; a new kind may start at its own resting point. */
  kind: string;
  /** How much of the sheet shows at half (0: it only rests full). */
  half: number;
  /** At half, the page above stays live (no scrim taps). */
  pass: boolean;
  head: ReactNode;
  body: ReactNode;
  foot?: ReactNode;
  /** Changes when the sheet is about something else, so its list starts from the top. */
  target: string;
  label: string;
}

/** The sheet's title row (`.sht-t`): a title and a line, with Done or Cancel on the right. */
export function SheetTitle({ title, sub, close, onClose, testID }: { title: string; sub?: string; close: string; onClose: () => void; testID?: string }) {
  const a = useA();
  return <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, paddingLeft: 4, paddingRight: 2, paddingBottom: 12 }}>
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <KitText weight={700} size={20} lineHeight={1.2} tracking={-0.01} accessibilityRole="header">{title}</KitText>
      {sub ? <KitText weight={600} size={13} lineHeight={1.35} color="text-muted">{sub}</KitText> : null}
    </View>
    <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={close} onPress={onClose} testID={testID}
      style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 999, justifyContent: 'center', backgroundColor: a.fill }}>
      <KitText weight={700} size={15}>{close}</KitText>
    </Tappable>
  </View>;
}

/**
 * The sheet host: put it last in a screen, over the page. `spec` is what it shows: kept while it slides away after
 * `open` turns false, then `onClosed` lets the screen drop it. `onDetent` says how much of the page it covers at half,
 * so the page can keep that much room at its end and every row can still be scrolled above it.
 */
export function ASheet({ spec, open, onClose, onClosed, onDetent, testID }: {
  spec: SheetSpec | null; open: boolean; onClose: () => void; onClosed: () => void; onDetent?: (d: Detent | null, shown: number) => void; testID?: string;
}) {
  const a = useA(), insets = useSafeAreaInsets(), { height: winH } = useWindowDimensions(), rm = a.k.reduceMotion;
  const [hostH, setHostH] = useState(0);
  const H = hostH || winH, top = insets.top + 4, sheetH = H - top;
  const shown = spec;
  const [det, setDet] = useState<Detent>('full');
  const kind = open && spec ? spec.kind : null;
  const y = useSharedValue(sheetH + 20), start = useSharedValue(0), scrim = useSharedValue(0);
  const t = (ms: number) => rm ? 0 : ms;
  const halfY = (s: SheetSpec | null) => s && s.half ? Math.max(0, sheetH - s.half) : 0;
  const scrimFor = (s: SheetSpec | null, d: Detent) => !s ? 0 : s.pass && d === 'half' ? 0.4 : 1;
  const move = (d: Detent, s: SheetSpec | null) => {
    y.set(withTiming(d === 'half' ? halfY(s) : 0, { duration: t(480), easing: EASE }));
    scrim.set(withTiming(scrimFor(s, d), { duration: t(300) }));
    onDetent?.(d, d === 'half' && s ? Math.min(s.half, sheetH) : sheetH);
  };
  const place = (d: Detent, s: SheetSpec | null) => { setDet(d); move(d, s); };
  // A sheet of another kind starts at its own resting point; the same kind about something else stays put.
  const [seenKind, setSeenKind] = useState(kind);
  if (kind !== seenKind) { setSeenKind(kind); if (kind && spec) setDet(spec.half ? 'half' : 'full'); }
  useEffect(() => {
    if (kind && spec) { move(spec.half ? 'half' : 'full', spec); return; }
    if (!spec) return;
    y.set(withTiming(sheetH + 20, { duration: t(440), easing: EASE }));
    scrim.set(withTiming(0, { duration: t(300) }));
    onDetent?.(null, 0);
    const id = setTimeout(onClosed, t(440));
    return () => clearTimeout(id);
  }, [kind, sheetH]); // eslint-disable-line react-hooks/exhaustive-deps

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [shown?.target]);
  // An open sheet that changes target in place says what it is about now (its title and list have already changed).
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (!kind || !shown) { said.current = null; return; }
    if (said.current && said.current !== shown.target) AccessibilityInfo.announceForAccessibility(shown.label);
    said.current = shown.target;
  }, [kind, shown?.target]); // eslint-disable-line react-hooks/exhaustive-deps

  const end = (to: Detent | 'closed') => {
    Haptics.selectionAsync().catch(() => {});
    if (to === 'closed') onClose(); else place(to, shown);
  };
  const half = shown && shown.half ? halfY(shown) : -1;
  const drag = Gesture.Pan().activeOffsetY([-6, 6]).failOffsetX([-10, 10])
    .onBegin(() => { start.set(y.get()); })
    .onUpdate(e => { const v = start.get() + e.translationY; y.set(v < 0 ? v * 0.25 : v); })
    .onEnd(e => {
      const proj = y.get() + e.velocityY * 0.2, opts: [Detent | 'closed', number][] = [['full', 0], ['closed', sheetH + 20]];
      if (half >= 0) opts.push(['half', half]);
      let best = opts[0];
      for (const o of opts) if (Math.abs(o[1] - proj) < Math.abs(best[1] - proj)) best = o;
      runOnJS(end)(best[0]);
    });
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.get() }));
  if (!shown) return <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} onLayout={e => setHostH(e.nativeEvent.layout.height)} />;
  const passing = shown.pass && det === 'half';
  // Room under the list at half, so its last row can be scrolled into the part of the sheet that shows.
  const hidden = det === 'half' && shown.half ? Math.max(0, sheetH - shown.half) : 0;
  return <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 20 }} onLayout={e => setHostH(e.nativeEvent.layout.height)}>
    <Animated.View pointerEvents={open && !passing ? 'auto' : 'none'} style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: a.scrim }, scrimStyle]}>
      <Tappable dim="none" accessibilityRole="button" accessibilityLabel={shown.label} onPress={onClose} style={{ flex: 1 }} importantForAccessibility="no" accessible={false} />
    </Animated.View>
    <Animated.View testID={testID} accessibilityViewIsModal={open && !passing} pointerEvents={open ? 'auto' : 'none'} accessibilityLabel={shown.label}
      style={[{ position: 'absolute', left: 0, right: 0, top, height: sheetH, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: a.sheetBg,
        boxShadow: `0px -12px 40px -14px rgba(0, 0, 0, 0.5), 0px -1px 0px ${a.hair}` }, sheetStyle]}>
      <SurfaceContext.Provider value="sheet">
        <GestureDetector gesture={drag}>
          <View>
            <View style={{ height: 22, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: a.hair2 }} />
            </View>
            <View style={{ paddingHorizontal: 16, paddingBottom: 6 }}>{shown.head}</View>
          </View>
        </GestureDetector>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: hidden + 34 + (shown.foot ? 0 : insets.bottom) }} style={{ flex: 1 }}>
          {shown.body}
        </ScrollView>
        {shown.foot ? <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(34, insets.bottom + 12), borderTopWidth: 1, borderTopColor: a.hair, backgroundColor: a.sheetBg }}>
          {shown.foot}
        </View> : null}
      </SurfaceContext.Provider>
    </Animated.View>
  </View>;
}
