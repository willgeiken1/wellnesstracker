import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated, {
  Easing, measure, runOnJS, scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useDerivedValue, useFrameCallback,
  useScrollOffset, useSharedValue, withTiming, type AnimatedRef, type SharedValue,
} from 'react-native-reanimated';
import { useKit } from './kit-style';
import { useLiftHaptic, useSelectionHaptic } from './selection-haptic';
import { dropAt, edgeSpeed, heightsOf, moveItem, nextOffset, previewOrder, topOf, totalOf } from './drag-order';

/*
 * A list whose rows reorder in place: press a row's handle (DragHandle) and drag, or hold the row itself (useDragRow's
 * `hold`, for rows that race it against a swipe or a tap). There is no separate reorder mode.
 *
 * - The held row follows the finger on the UI thread; the others glide out of its way as it passes their middle.
 * - `renderItem` is told each row's place as it stands right now (`index`), so numbers and badges follow the drag live.
 * - Letting go settles the row into its slot and only then calls `onReorder(from, to)` once. If the data doesn't follow
 *   (a refused change), the rows glide back to the order the data gives.
 * - A light tick on pickup and on drop, following Settings › Haptics.
 * - Inside a DragScrollHost (a page's Animated.ScrollView), holding a row near the top or bottom edge scrolls the page.
 * - Rows are drawn in absolute slots measured from their own layout, so a row that grows (one that opens under itself)
 *   pushes the rows below it down with the same glide.
 */

const EASE = Easing.bezier(0.2, 1, 0.3, 1), GLIDE_MS = 240, SETTLE_MS = 260;

/** A page's scroller, for a DragList inside it to scroll while a row is held near an edge. */
export interface DragScroll {
  ref: AnimatedRef<Animated.ScrollView>;
  offset: SharedValue<number>;
  /** The scroller's content height. */
  content: SharedValue<number>;
  /** Points at the top covered by a bar over the scroller (a nav bar drawn over it). */
  top: SharedValue<number>;
}
const ScrollCtx = createContext<DragScroll | null>(null);

/** Makes a page's Animated.ScrollView one a DragList can scroll. Give `ref` and `onContentSizeChange` to the ScrollView,
 * and wrap its content in `<DragScrollProvider value={host}>`. */
export function useDragScrollHost(top = 0) {
  const ref = useAnimatedRef<Animated.ScrollView>(), offset = useScrollOffset(ref), content = useSharedValue(0), bar = useSharedValue(top);
  useEffect(() => { bar.set(top); }, [top, bar]);
  const value = useMemo<DragScroll>(() => ({ ref, offset, content, top: bar }), [ref, offset, content, bar]);
  const onContentSizeChange = useCallback((_w: number, h: number) => { content.set(h); }, [content]);
  return { ref, value, onContentSizeChange };
}
export const DragScrollProvider = ScrollCtx.Provider;

export interface DragInfo {
  /** The row's place as shown right now: it changes while a row is dragged past this one. */
  index: number;
  first: boolean;
  last: boolean;
  /** This row is the one held. */
  dragging: boolean;
  /** Some row is held. */
  anyDragging: boolean;
  /** Every row's key in the order shown right now. */
  order: readonly string[];
}

interface RowGestures { handle: GestureType; hold: GestureType }
const RowCtx = createContext<RowGestures | null>(null);

/** The gestures of the row it is drawn in: `hold` drags the whole row after a press of `holdMs` (race it with a swipe). */
export function useDragRow(): RowGestures | null { return useContext(RowCtx); }

/** Wraps a row's drag handle: a press on it drags the row at once. Give it at least 44 pt. */
export function DragHandle({ children, style, ...rest }: ViewProps & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const g = useContext(RowCtx);
  const body = <View accessible={false} importantForAccessibility="no-hide-descendants" {...rest} style={style}>{children}</View>;
  return g ? <GestureDetector gesture={g.handle}>{body}</GestureDetector> : body;
}

export function DragList<T>({ data, keyOf, renderItem, onReorder, holdMs = 360, style, testID }: {
  data: readonly T[];
  keyOf: (item: T) => string;
  renderItem: (item: T, info: DragInfo) => ReactNode;
  /** Called once a drop lands somewhere new. The list expects `data` to follow. */
  onReorder: (from: number, to: number) => void;
  /** How long a press on the row itself (`useDragRow().hold`) waits before it lifts the row. */
  holdMs?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const k = useKit(), rm = k.reduceMotion, scroll = useContext(ScrollCtx);
  const keys = data.map(keyOf), keyStr = keys.join('\u0000');
  // The committed order, the rows' measured heights, and the held row.
  const order = useSharedValue<string[]>(keys);
  const heights = useSharedValue<Record<string, number>>({});
  const active = useSharedValue(''), from = useSharedValue(-1);
  const dy = useSharedValue(0), fingerY = useSharedValue(0), scrollStart = useSharedValue(0), startTop = useSharedValue(0);
  const drift = useDerivedValue(() => scroll && active.get() ? scroll.offset.get() - scrollStart.get() : 0);
  const target = useDerivedValue(() => {
    const a = active.get(), f = from.get();
    if (!a || f < 0) return -1;
    return dropAt(f, dy.get() + drift.get(), heightsOf(order.get(), heights.get()));
  });
  const total = useDerivedValue(() => totalOf(order.get(), heights.get()));

  // The data is the truth: a new order (or a refused move) puts the rows where it says.
  useEffect(() => { order.set(keys); }, [keyStr]); // eslint-disable-line react-hooks/exhaustive-deps

  // The order shown while a row is held, for `renderItem`'s live index. It changes only when the landing place does.
  const [preview, setPreview] = useState<{ from: number; to: number } | null>(null);
  const [held, setHeld] = useState('');
  useAnimatedReaction(() => target.get(), (to, was) => {
    if (to === was) return;
    runOnJS(setPreview)(to < 0 ? null : { from: from.get(), to });
  });
  const lift = useLiftHaptic(), tick = useSelectionHaptic();
  const latest = useRef({ onReorder, lift, tick });
  useEffect(() => { latest.current = { onReorder, lift, tick }; });

  // Scroll the page while the held row is near its top or bottom edge.
  const auto = useFrameCallback(() => {
    if (!scroll || !active.get()) return;
    const box = measure(scroll.ref);
    if (!box) return;
    const v = edgeSpeed(fingerY.get(), box.pageY + scroll.top.get(), box.pageY + box.height);
    if (!v) return;
    const next = nextOffset(scroll.offset.get(), v, scroll.content.get(), box.height);
    if (next !== scroll.offset.get()) scrollTo(scroll.ref, 0, next, false);
  }, false);

  const onLift = useCallback((key: string) => { setHeld(key); latest.current.lift(); if (scroll) auto.setActive(true); }, [scroll, auto]);
  const onDrop = useCallback((f: number, t: number) => {
    if (scroll) auto.setActive(false);
    setHeld(''); setPreview(null);
    if (f >= 0 && t >= 0 && f !== t) { latest.current.tick(); latest.current.onReorder(f, t); }
  }, [scroll, auto]);

  const box = useAnimatedStyle(() => ({ height: total.get() }));
  const dragOn = !!held;
  const shown = preview ? previewOrder(keys, preview.from, preview.to) : keys;
  return <Animated.View testID={testID} style={[style, box]}>
    {data.map((item, i) => {
      const key = keys[i], at = shown.indexOf(key);
      return <DragRow key={key} id={key} order={order} heights={heights} active={active} from={from} dy={dy} fingerY={fingerY}
        scrollStart={scrollStart} startTop={startTop} drift={drift} target={target} scroll={scroll} holdMs={holdMs} rm={rm}
        onLift={onLift} onDrop={onDrop}>
        {renderItem(item, { index: at, first: at === 0, last: at === keys.length - 1, dragging: held === key, anyDragging: dragOn, order: shown })}
      </DragRow>;
    })}
  </Animated.View>;
}

function DragRow({ id, order, heights, active, from, dy, fingerY, scrollStart, startTop, drift, target, scroll, holdMs, rm, onLift, onDrop, children }: {
  id: string; order: SharedValue<string[]>; heights: SharedValue<Record<string, number>>; active: SharedValue<string>; from: SharedValue<number>;
  dy: SharedValue<number>; fingerY: SharedValue<number>; scrollStart: SharedValue<number>; startTop: SharedValue<number>;
  drift: SharedValue<number>; target: SharedValue<number>; scroll: DragScroll | null; holdMs: number; rm: boolean;
  onLift: (key: string) => void; onDrop: (from: number, to: number) => void; children: ReactNode;
}) {
  // Where this row's slot is, as the rows stand now (with the held row where it would land).
  const top = useSharedValue(-1), lifted = useSharedValue(0);
  const glide = rm ? 0 : GLIDE_MS, settle = rm ? 0 : SETTLE_MS;
  useAnimatedReaction(() => {
    const o = order.get(), h = heights.get();
    if (!(id in h)) return -1;
    return topOf(previewOrder(o, active.get() ? from.get() : -1, target.get()), h, id);
  }, (y, was) => {
    if (y < 0 || y === was || active.get() === id) return;
    // A row's first place is taken at once; after that it glides.
    top.set(top.get() < 0 || !glide ? y : withTiming(y, { duration: glide, easing: EASE }));
  });

  const gestures = useMemo(() => {
    // The chain starts in a `?:`, where Reanimated's compiler can't see it is a gesture, so each callback says it is a worklet:
    // without that the drag ran on the JavaScript thread and stuttered whenever React was busy.
    const pan = (hold: number) => (hold ? Gesture.Pan().activateAfterLongPress(hold) : Gesture.Pan().minDistance(1))
      .shouldCancelWhenOutside(false)
      .onStart(e => {
        'worklet';
        const o = order.get(), at = o.indexOf(id);
        if (at < 0 || active.get()) return;
        from.set(at); dy.set(0); fingerY.set(e.absoluteY);
        scrollStart.set(scroll ? scroll.offset.get() : 0);
        startTop.set(topOf(o, heights.get(), id));
        top.set(startTop.get());
        active.set(id);
        lifted.set(withTiming(1, { duration: 180 }));
        runOnJS(onLift)(id);
      })
      .onUpdate(e => { 'worklet'; if (active.get() !== id) return; dy.set(e.translationY); fingerY.set(e.absoluteY); })
      .onFinalize(() => {
        'worklet';
        if (active.get() !== id) return;
        const f = from.get(), t = target.get() < 0 ? f : target.get();
        const next = moveItem(order.get(), f, t);
        // Settle from where the finger left it into the slot it lands in, then hand the move to the data.
        top.set(startTop.get() + dy.get() + drift.get());
        top.set(withTiming(topOf(next, heights.get(), id), { duration: settle, easing: EASE }));
        lifted.set(withTiming(0, { duration: settle }));
        order.set(next);
        active.set(''); from.set(-1); dy.set(0);
        runOnJS(onDrop)(f, t);
      });
    return { handle: pan(0), hold: pan(holdMs) };
  }, [id, holdMs, scroll, settle, onLift, onDrop]); // eslint-disable-line react-hooks/exhaustive-deps

  const style = useAnimatedStyle(() => {
    const held = active.get() === id;
    const y = held ? startTop.get() + dy.get() + drift.get() : Math.max(0, top.get());
    return { opacity: top.get() < 0 ? 0 : 1, zIndex: held || lifted.get() > 0 ? 10 : 0, transform: [{ translateY: y }, { scale: 1 + 0.03 * lifted.get() }] };
  });
  return <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0 }, style]}
    onLayout={e => {
      const h = e.nativeEvent.layout.height;
      heights.modify(m => { 'worklet'; if (m[id] !== h) m[id] = h; return m; });
    }}>
    <RowCtx.Provider value={gestures}>{children}</RowCtx.Provider>
  </Animated.View>;
}
