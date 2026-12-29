import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { DragList, DragScrollProvider, useDragRow, useDragScrollHost } from '@/components/drag-list';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { alpha } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { useTheme } from '@/design/theme-provider';
import { Sheet } from '../primitives';
import { tr, trCount } from '../tr';
import type { PadState } from './keypad';
import { exMuscles, type ExerciseView, type LoggerView } from './model';
import { Glyph } from './glyph';
import { LT, type LoggerColors } from './parts';
import { SummaryBar, type CardActs, type RowRest } from './rows';

type Scroller = ComponentRef<typeof ScrollView>;

/** What the timeline draws its own set rows from (the other layouts draw whole cards the screen builds). */
export interface RailCtx {
  acts: CardActs; pad: PadState | null; tagOpen: string | null; flash: { id: string; index: number } | null;
  /** The set to do next in the focused exercise, or -1. */ target: number;
  rest: RowRest; info: 'sheet' | 'stretch'; plates: string | null; strip: (ei: number) => React.ReactNode; onFinish: () => void;
}

/** What every way of moving between exercises is handed: the session, which exercise has focus, how to draw a card or a
 * folded line, and the screen's own pieces (the buttons under the exercises, the bottom padding). */
export interface NavProps {
  view: LoggerView; /** The open exercise, or -1 with every one closed. */ focus: number; col: LoggerColors;
  card: (ei: number, opts?: { eyebrow?: string; solo?: boolean; closes?: boolean }) => React.ReactNode;
  /** `at`: its place as shown right now, which follows a drag live (defaults to `ei`). */
  fold: (ei: number, next: boolean, at?: number) => React.ReactNode;
  /** The exercise after the focused one that still has sets to do, or -1. */ next: number;
  onFocus: (ei: number) => void;
  /** Closes the open exercise, leaving every one a line (the list and the timeline). */ onClose: () => void;
  /** A tap on nothing in particular: tucks the number pad away. */ onBackground: () => void;
  footer: React.ReactNode; bottom: number;
  scroll: React.RefObject<Scroller | null>; onScrollY: (y: number) => void;
  /** Bumped whenever focus should be brought into view (after a log moves on, or a tap on another exercise). */ reveal: number;
  /** Opens the list of every exercise (jump). */ onList: () => void;
  /** An exercise dragged from place `from` to `to` in the list. */ onMove: (from: number, to: number) => void;
  rail: RailCtx;
}

const scrollProps = (p: NavProps) => ({
  keyboardShouldPersistTaps: 'handled' as const, automaticallyAdjustKeyboardInsets: true, showsVerticalScrollIndicator: false, scrollEventThrottle: 32,
  onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => p.onScrollY(e.nativeEvent.contentOffset.y),
});
/** Taps on the page around the cards tuck the number pad away. */
function Back({ onPress, children }: { onPress: () => void; children: React.ReactNode }) {
  return <Tappable dim="none" accessible={false} onPress={onPress}>{children}</Tappable>;
}

/** One long list (`.body` of `nav-list`): the summary strip, the focused exercise as a card and every other one folded to a
 * line, the next one ringed. Hold any exercise to drag it to another place, right in the list (components/drag-list). */
export function ListNav(p: NavProps) {
  const { view, focus, col, card, fold, next, onBackground, footer, bottom, scroll, onScrollY, reveal, onMove } = p;
  const { reduceMotion } = useTheme(), host = useDragScrollHost(), settle = useSettle(scroll, reduceMotion);
  // Where each exercise sits: the list's own top plus the heights above it, as the rows are drawn in slots.
  const listY = useRef(0), hs = useRef<Record<string, number>>({});
  const id = view.exercises[focus]?.entry.id;
  const yOf = (key: string) => { let y = listY.current; for (const e of view.exercises) { if (e.entry.id === key) return y; y += hs.current[e.entry.id] ?? 0; } return y; };
  useEffect(() => {
    if (!reveal || !id) return;
    const t = setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, yOf(id) - 8), animated: !reduceMotion }), 80);
    return () => clearTimeout(t);
  }, [reveal, id, scroll, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.ScrollView ref={useMergedRef(scroll, host.ref)} testID="logger-exercises" {...scrollProps(p)} onScroll={e => { const y = e.nativeEvent.contentOffset.y; settle.y(y); onScrollY(y); }}
    onLayout={e => settle.view(e.nativeEvent.layout.height)} onContentSizeChange={(w, h) => { host.onContentSizeChange(w, h); settle.content(h); }}
    contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: bottom }}>
    <DragScrollProvider value={host.value}>
      <Back onPress={onBackground}>
        {view.exercises.length > 0 && <SummaryBar view={view} col={col} />}
        <View onLayout={ev => { listY.current = ev.nativeEvent.layout.y; }}>
          <DragList data={view.exercises} keyOf={entryKey} onReorder={onMove} holdMs={420}
            renderItem={(e, info) => {
              const ei = view.exercises.indexOf(e);
              return <Held id={e.entry.id} lifted={info.dragging} onHeight={h => { hs.current[e.entry.id] = h; }}>
                {ei === focus ? card(ei, { closes: true }) : fold(ei, ei === next, info.index)}
              </Held>;
            }} />
        </View>
        {footer}
      </Back>
    </DragScrollProvider>
  </Animated.ScrollView>;
}
/** Closing an exercise near the end of the list can leave it scrolled past its new end: it eases back to the end. */
function useSettle(scroll: React.RefObject<Scroller | null>, reduceMotion: boolean) {
  const at = useRef({ y: 0, view: 0, content: 0 });
  return useMemo(() => ({
    y: (y: number) => { at.current.y = y; },
    view: (h: number) => { at.current.view = h; },
    content: (h: number) => {
      const a = at.current, shrunk = h < a.content, end = Math.max(0, h - a.view);
      a.content = h;
      if (shrunk && a.view > 0 && a.y > end) scroll.current?.scrollTo({ y: end, animated: !reduceMotion });
    },
  }), [scroll, reduceMotion]);
}
const entryKey = (e: ExerciseView) => e.entry.id;
/** One ref callback that fills both the screen's scroller ref and the drag host's animated ref. */
function useMergedRef(a: React.RefObject<Scroller | null>, b: unknown) {
  return useCallback((node: Scroller | null) => {
    Object.assign(a, { current: node });
    if (typeof b === 'function') b(node); else if (b && typeof b === 'object') Object.assign(b, { current: node });
  }, [a, b]);
}
/** One exercise in the list: holding it lifts it to drag (the hold races the taps inside it, which still work). */
function Held({ id, lifted, onHeight, children }: { id: string; lifted: boolean; onHeight: (h: number) => void; children: React.ReactNode }) {
  const g = useDragRow();
  const body = <View testID={`logger-held-${id}`} onLayout={e => onHeight(e.nativeEvent.layout.height)}
    style={lifted ? { borderRadius: 20, boxShadow: '0px 18px 36px -12px rgba(0, 0, 0, 0.55)' } : undefined}>{children}</View>;
  return g ? <GestureDetector gesture={g.hold}>{body}</GestureDetector> : body;
}

/** Swipe sideways (`.deck`): one card per exercise, the next one's edge showing; dots on top say where you are. */
export function SwipeNav(p: NavProps) {
  const { view, focus, col, card, onFocus, onBackground, footer, bottom, scroll, onScrollY, reveal } = p;
  const { c, go } = col, { width } = useWindowDimensions(), { reduceMotion } = useTheme();
  const deck = useRef<Scroller>(null), pageW = Math.max(200, width - 32 - 26), step = pageW + 10;
  const n = view.exercises.length;
  // Each page scrolls on its own; the screen is told the offset of the page in view, whenever that page changes too.
  const offsets = useRef<Record<string, number>>({}), id = view.exercises[focus]?.entry.id;
  useEffect(() => { if (id) onScrollY(offsets.current[id] ?? 0); }, [id, onScrollY]);
  useEffect(() => {
    deck.current?.scrollTo({ x: focus * step, animated: !reduceMotion && reveal > 0 });
  }, [focus, step, reveal, reduceMotion]);
  if (!n) return <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom }}>{footer}</ScrollView>;
  return <View style={{ flex: 1 }}>
    <View accessibilityRole="tablist" accessibilityLabel={tr('wkSwipeHint')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingBottom: 10 }}>
      {view.exercises.map((e, ei) => <Tappable key={e.entry.id} dim="none" accessibilityRole="tab" accessibilityState={{ selected: ei === focus }} accessibilityLabel={e.label}
        onPress={() => onFocus(ei)} hitSlop={{ top: 14, bottom: 14, left: 3, right: 3 }}
        style={{ width: ei === focus ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: ei === focus ? c.text : e.all ? alpha(go, 0.55) : c['hair-2'] }} />)}
      <LT w={600} s={12} num color={c['text-muted']} style={{ marginLeft: 'auto' }}>{tr('wkNofM', { n: focus + 1, total: n })}</LT>
    </View>
    <ScrollView ref={deck} horizontal testID="logger-deck" showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={step} snapToAlignment="start"
      disableIntervalMomentum keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
      onMomentumScrollEnd={ev => { const i = Math.max(0, Math.min(n - 1, Math.round(ev.nativeEvent.contentOffset.x / step))); if (i !== focus) onFocus(i); }}>
      {view.exercises.map((e, ei) => <View key={e.entry.id} style={{ width: pageW }}>
        <ScrollView ref={ei === focus ? scroll : undefined} {...scrollProps(p)} nestedScrollEnabled contentContainerStyle={{ paddingBottom: bottom }}
          onScroll={ev => { const y = ev.nativeEvent.contentOffset.y; offsets.current[e.entry.id] = y; if (ei === focus) onScrollY(y); }}>
          <Back onPress={onBackground}>
            {card(ei, { solo: true })}
            <View style={{ height: 10 }} />
            {ei === focus ? footer : null}
          </Back>
        </ScrollView>
      </View>)}
    </ScrollView>
  </View>;
}

/** Tap a list to jump (`nav-jump`): one exercise at a time, its place and All exercises above it, the next one below. */
export function JumpNav(p: NavProps) {
  const { view, focus, col, card, fold, next, onBackground, onList, footer, bottom, scroll } = p;
  const { c } = col, e = view.exercises[focus];
  return <ScrollView key={e?.entry.id ?? 'none'} ref={scroll} testID="logger-exercises" {...scrollProps(p)} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: bottom }}>
    <Back onPress={onBackground}>
      {e && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 6, paddingHorizontal: 4, paddingBottom: 12 }}>
        <LT w={700} s={13} num lines={2} color={c['text-muted']} style={{ flexShrink: 1 }}>{tr('wkExOf', { n: focus + 1, total: view.exercises.length })}</LT>
        <Tappable dim="fill" testID="logger-all-exercises" accessibilityRole="button" accessibilityLabel={tr('wkAllExercises')} onPress={onList}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: c['surface-2'] }}>
          <Glyph name="list" size={16} weight={2.2} color={c.accent} />
          <LT w={700} s={13} color={c.accent}>{tr('wkAllExercises')}</LT>
        </Tappable>
      </View>}
      {e && card(focus, { solo: true })}
      {next >= 0 && next !== focus && <>
        <LT w={700} s={13} color={c['text-muted']} style={{ marginTop: 16, marginBottom: 8, marginHorizontal: 4 }}>{tr('wkUpNext')}</LT>
        {fold(next, true)}
      </>}
      <View style={{ height: 6 }} />
      {footer}
    </Back>
  </ScrollView>;
}

/** Swipe up for next (`.vpages`): a full page per exercise. Pulling up past the end of a page moves to the next one, and
 * pulling down past its top to the one before; the button at the bottom does the same. */
export function PagesNav(p: NavProps) {
  const { view, focus, col, card, onFocus, onBackground, footer, bottom, scroll } = p;
  const { c, go } = col, { reduceMotion } = useTheme(), n = view.exercises.length, e = view.exercises[focus];
  const [move, setMove] = useState({ at: focus, dir: 1 as 1 | -1 }), size = useRef({ view: 0, content: 0 });
  // Render-time update when focus moves: the new page comes in from the side it was pulled from.
  if (move.at !== focus) setMove({ at: focus, dir: focus > move.at ? 1 : -1 });
  const goTo = (i: number) => { if (i >= 0 && i < n && i !== focus) onFocus(i); };
  const nx = focus + 1 < n ? view.exercises[focus + 1] : null;
  const muscle = e ? exMuscles(e.name).split(',')[0] : '';
  return <View style={{ flex: 1 }}>
    <Animated.View key={e?.entry.id ?? 'none'} entering={reduceMotion || !e ? undefined : (move.dir > 0 ? FadeInUp : FadeInDown).duration(260)} style={{ flex: 1 }}>
      <ScrollView ref={scroll} testID="logger-exercises" {...scrollProps(p)} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: bottom }}
        onLayout={ev => { size.current.view = ev.nativeEvent.layout.height; }} onContentSizeChange={(_w, h) => { size.current.content = h; }}
        onScrollEndDrag={ev => {
          const y = ev.nativeEvent.contentOffset.y, end = Math.max(0, size.current.content - size.current.view);
          if (y > end + 64) goTo(focus + 1); else if (y < -64) goTo(focus - 1);
        }}>
        <Back onPress={onBackground}>
          {e && card(focus, { solo: true, eyebrow: muscle ? tr('wkExOfMuscle', { n: focus + 1, total: n, muscle }) : tr('wkExOf', { n: focus + 1, total: n }) })}
          {e && (nx
            ? <Tappable dim="text" testID="logger-next-page" accessibilityRole="button" accessibilityLabel={`${tr('wkNextColon')}${nx.label}`} accessibilityHint={tr('wkSwipeNext')}
              onPress={() => goTo(focus + 1)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, marginTop: 6, paddingHorizontal: 12 }}>
              <Glyph name="up" size={16} weight={2.2} color={c['text-muted']} />
              <LT w={600} s={13} lines={2} color={c['text-muted']} style={{ flexShrink: 1 }}>{tr('wkNextColon')}<LT w={700} s={13} color={c.text}>{nx.label}</LT></LT>
            </Tappable>
            : <LT w={600} s={13} color={c['text-muted']} style={{ textAlign: 'center', marginTop: 18, marginBottom: 12 }}>{tr('wkLastExercise')}</LT>)}
          {footer}
        </Back>
      </ScrollView>
    </Animated.View>
    {n > 1 && <View pointerEvents="none" style={{ position: 'absolute', right: 5, top: 0, bottom: 0, justifyContent: 'center' }}>
      <View style={{ gap: 5 }}>
        {view.exercises.map((x, ei) => <View key={x.entry.id} style={{ width: 4, height: ei === focus ? 22 : 8, borderRadius: 2,
          backgroundColor: ei === focus ? c.text : x.all ? alpha(go, 0.55) : c['hair-2'] }} />)}
      </View>
    </View>}
  </View>;
}

/** Every exercise in the workout (`.xl`), for Tap a list to jump: how far along each is, and a tap goes there. */
export function ExerciseList({ view, focus, col, onPick, onAdd, onClose }: {
  view: LoggerView; focus: number; col: LoggerColors; onPick: (ei: number) => void; onAdd: () => void; onClose: () => void;
}) {
  const { c, go } = col;
  return <Sheet label={tr('wkExercisesTitle')} onClose={onClose}><ScrollView showsVerticalScrollIndicator={false}>
    <View testID="logger-exercise-list" style={{ paddingBottom: 8 }}>
      <View style={{ gap: 4, marginBottom: 12 }}>
        {view.exercises.map((e: ExerciseView, ei) => {
          const on = ei === focus, line = `${tr('wkSetsPartOnly', { done: e.done, sets: trCount('trainingSetCount', e.total) })} · ${exMuscles(e.name).toLowerCase()}`;
          return <Tappable key={e.entry.id} dim="row" accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${e.label}, ${line}`} onPress={() => onPick(ei)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 14, backgroundColor: on ? c['surface-2'] : undefined }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? go : c['surface-2'] }}>
              {e.all ? <Glyph name="check" size={14} weight={2.4} color={on ? c['on-accent'] : c.text} /> : <LT w={700} s={13} lh={1} num color={on ? c['on-accent'] : c.text}>{ei + 1}</LT>}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <LT w={700} s={15} lines={2} color={c.text}>{e.label}</LT>
              <LT w={500} s={13} num lines={2} color={c['text-muted']}>{line}</LT>
            </View>
            <Glyph name="right" size={18} color={c['text-muted']} />
          </Tappable>;
        })}
      </View>
      <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('trainingAddExercise')} onPress={onAdd}
        style={{ height: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: c['surface-2'] }}>
        <Glyph name="plus" size={18} weight={2.2} color={c.text} />
        <LT w={700} s={15} color={c.text}>{tr('trainingAddExercise')}</LT>
      </Tappable>
    </View>
  </ScrollView></Sheet>;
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
