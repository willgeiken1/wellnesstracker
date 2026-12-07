import { useEffect, useRef, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Tappable } from '@/components/tappable';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '@/design/theme-provider';
import type { LoggerView } from './model';
import type { LoggerColors } from './parts';
import { SummaryBar } from './rows';

/** What every way of moving between exercises is handed: the session, which exercise has focus, how to draw a card or a
 * folded line, and the screen's own pieces (the buttons under the exercises, the bottom padding). */
export interface NavProps {
  view: LoggerView; focus: number; col: LoggerColors;
  card: (ei: number, opts?: { eyebrow?: string; solo?: boolean }) => React.ReactNode;
  fold: (ei: number, next: boolean) => React.ReactNode;
  /** The exercise after the focused one that still has sets to do, or -1. */ next: number;
  onFocus: (ei: number) => void;
  /** A tap on nothing in particular: tucks the number pad away. */ onBackground: () => void;
  footer: React.ReactNode; bottom: number;
  scroll: React.RefObject<ComponentRef<typeof ScrollView> | null>; onScrollY: (y: number) => void;
  /** Bumped whenever focus should be brought into view (after a log moves on, or a tap on another exercise). */ reveal: number;
}

/** One long list (`.body` of `nav-list`): the summary strip, the focused exercise as a card and every other one folded to a
 * line, the next one ringed. */
export function ListNav({ view, focus, col, card, fold, next, onBackground, footer, bottom, scroll, onScrollY, reveal }: NavProps) {
  const ys = useRef<Record<string, number>>({}), { reduceMotion } = useTheme();
  const id = view.exercises[focus]?.entry.id;
  useEffect(() => {
    if (!reveal || !id) return;
    const t = setTimeout(() => {
      const y = ys.current[id];
      if (y != null) scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: !reduceMotion });
    }, 80);
    return () => clearTimeout(t);
  }, [reveal, id, scroll, reduceMotion]);
  return <ScrollView ref={scroll} testID="logger-exercises" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}
    scrollEventThrottle={32} onScroll={e => onScrollY(e.nativeEvent.contentOffset.y)}
    contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: bottom }}>
    <Tappable dim="none" accessible={false} onPress={onBackground}>
      {view.exercises.length > 0 && <SummaryBar view={view} col={col} />}
      {view.exercises.map((e, ei) => <View key={e.entry.id} onLayout={ev => { ys.current[e.entry.id] = ev.nativeEvent.layout.y; }}>
        {ei === focus ? card(ei) : fold(ei, ei === next)}
      </View>)}
      {footer}
    </Tappable>
  </ScrollView>;
}

/** The soft fade from the page colour behind whatever floats at the bottom (`.bstack`'s gradient). */
export function BottomFade({ col, height }: { col: LoggerColors; height: number }) {
  return <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
    <Svg width="100%" height="100%">
      <Defs><LinearGradient id="wkfade" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={col.c.bg} stopOpacity={0} />
        <Stop offset={Math.min(1, 22 / Math.max(22, height))} stopColor={col.c.bg} stopOpacity={1} />
        <Stop offset="1" stopColor={col.c.bg} stopOpacity={1} />
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill="url(#wkfade)" />
    </Svg>
  </View>;
}
