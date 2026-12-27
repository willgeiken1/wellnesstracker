import { useEffect, useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated, { Easing, ReduceMotion, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from './icon';
import { KitText } from './themed-text';
import { useKit } from './kit-style';

/*
 * Swipe to delete, the same in every list (Insight mockup v33, swipe.js; Will, Dec 10: "much cleaner, smoother, and more
 * intuitive all around"). Used by a meal's foods and the split editor's days and exercises.
 *
 * - The row follows the finger 1:1 once it has moved 10 pt sideways. Pulling right past closed gives a little.
 * - The actions are full-width panels under the row, slid in from the right: action k of n starts at
 *   width + x * (n - k) / n, so they share what is uncovered and each label keeps an 80 pt box beside the row's edge.
 *   Only transforms move, on the UI thread; nothing is resized while you swipe.
 * - Past the full-swipe point the last action (Delete) jumps to the row's edge with a tick; letting go there runs it.
 * - Letting go uses the finger's speed: a flick opens or closes, a slow release goes to whichever is nearer. Settles are a
 *   spring with no bounce.
 * - An action that removes the row: the row slides off while the action covers it (260 ms), the row then closes up (280 ms)
 *   and the rows below move up, and only then does the action run (and the item leave the list, with Undo).
 * - A swipe is driven by the finger, so it animates with Reduce Motion on too (as iOS does); everything here passes
 *   ReduceMotion.Never, because Reanimated's default would jump every settle and the delete straight to its end.
 */

export const SWIPE = { slot: 80, slop: 10, rubber: 0.25, rubberMax: 24, fullExtra: 56, fullShare: 0.55, flickOpen: 300, flickDelete: 1100, slideMs: 260, closeMs: 280, snapMs: 200 };
const SETTLE = { mass: 1, stiffness: 520, damping: 48, overshootClamping: true, reduceMotion: ReduceMotion.Never };
const SLIDE = { duration: SWIPE.slideMs, easing: Easing.bezier(0.22, 1, 0.36, 1), reduceMotion: ReduceMotion.Never };
const CLOSE = { duration: SWIPE.closeMs, easing: Easing.bezier(0.4, 0, 0.2, 1), reduceMotion: ReduceMotion.Never };
const SNAP = { duration: SWIPE.snapMs, easing: Easing.bezier(0.25, 0.9, 0.3, 1), reduceMotion: ReduceMotion.Never };

/** How far left a row must go before letting go runs its last action. */
export function fullAt(width: number, n: number): number {
  'worklet';
  return Math.max(n * SWIPE.slot + SWIPE.fullExtra, width * SWIPE.fullShare);
}
/** Where the row sits for a finger at `raw` (negative is left): 1:1 to the left, a quarter (at most 24 pt) to the right. */
export function follow(raw: number, width: number): number {
  'worklet';
  if (raw > 0) return Math.min(SWIPE.rubberMax, raw * SWIPE.rubber);
  return Math.max(-width, raw);
}
/** What letting go does, from where the row is (`x`, negative is left) and the finger's speed in pt/s. */
export function onRelease(x: number, vx: number, width: number, n: number): 'run' | 'open' | 'close' {
  'worklet';
  const off = -x, openW = n * SWIPE.slot;
  if (n && off > fullAt(width, n)) return 'run';
  if (n && vx < -SWIPE.flickDelete && off > openW * 0.5 && off > 30) return 'run';
  if (vx < -SWIPE.flickOpen) return n ? 'open' : 'close';
  if (vx > SWIPE.flickOpen) return 'close';
  return n && off > openW / 2 ? 'open' : 'close';
}
/** Where action k of n starts, from the left of the row. `full` (0 to 1) moves the last one to the row's edge. */
export function actionX(k: number, n: number, x: number, width: number, full: number): number {
  'worklet';
  if (x >= 0) return width;
  const share = (n - k) / n;
  return width + x * (k === n - 1 ? share + (1 - share) * full : share);
}

type Value = { get: () => number; set: (v: number) => void };
export const SWIPE_MOTION = { settle: SETTLE, slide: SLIDE, close: CLOSE };
/** Delete's motion: the row slides off (260 ms), then closes up from its height to nothing (280 ms), and only then `done`
 * (which changes the data). Never cut short by Reduce Motion. */
export function slideOffThenClose(x: Value, h: Value, gone: Value, width: number, done: () => void, animate?: typeof withTiming) {
  'worklet';
  // Not a parameter default: those can't read what a worklet captures (see edgeSpeed in drag-order.ts).
  const timing = animate ?? withTiming;
  // Both callbacks run on the UI thread when their animation ends, so each is a worklet of its own (the worklets plugin only
  // makes them so by itself inside a call it can see is withTiming).
  x.set(timing(-width, SLIDE, finished => {
    'worklet';
    if (!finished) return;
    gone.set(1);
    h.set(timing(0, CLOSE, closed => { 'worklet'; if (closed) done(); }));
  }));
}

export interface SwipeAction {
  id: string; label: string; icon: IconName; color: string; run: () => void;
  /** The label and icon colour, when white on `color` would not read. */ ink?: string;
  /** What VoiceOver reads, when the short label needs the row's name ("Delete Oatmeal"). */ a11yLabel?: string;
  /** Running it takes this row out of the list, so it gets the slide-off and close-up first. */
  removes?: boolean;
}

export function SwipeRow({ actions, open, onOpenChange, onPress, anyOpen, onCloseAll, enabled = true, race, tapMs = 400, actionTestID, style, contentStyle, decor, onLayout, outerProps, testID, children }: {
  /** Left to right. The last is what a full swipe runs. */
  actions: SwipeAction[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A tap on the row. With any row open, the tap closes it instead, as iOS lists do. */
  onPress?: () => void;
  anyOpen?: boolean;
  onCloseAll?: () => void;
  enabled?: boolean;
  /** Another gesture on the row that races the swipe and the tap, such as a hold that drags it. A tap gives way to it
   * once the finger has been down `tapMs`. */
  race?: GestureType;
  tapMs?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Drawn over the row, such as the hairline above it. */
  decor?: ReactNode;
  onLayout?: (e: LayoutChangeEvent) => void;
  outerProps?: ViewProps;
  testID?: string;
  /** What the action buttons' test IDs start with, when not `testID`. */
  actionTestID?: string;
  children: ReactNode;
}) {
  const n = actions.length, openW = n * SWIPE.slot;
  const x = useSharedValue(0), base = useSharedValue(0), width = useSharedValue(360), full = useSharedValue(0), isFull = useSharedValue(0);
  const h = useSharedValue(-1), gone = useSharedValue(0), busy = useSharedValue(0);
  const [ran, setRan] = useState(0);

  // Opened or closed from outside: another row opened, the minus in Edit mode, a drag started, the list changed.
  useEffect(() => {
    if (busy.get()) return;
    const to = open ? -openW : 0;
    if (x.get() !== to) x.set(withSpring(to, SETTLE));
    if (!open) { isFull.set(0); full.set(withTiming(0, SNAP)); }
  }, [open, openW]); // eslint-disable-line react-hooks/exhaustive-deps

  const buzz = () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
  const run = (i: number) => {
    const a = actions[i]; if (!a || busy.get()) return;
    if (!a.removes) { onCloseAll?.(); onOpenChange(false); a.run(); return; }
    busy.set(1);
    isFull.set(1); full.set(withTiming(1, SNAP));
    slideOffThenClose(x, h, gone, width.get(), () => { 'worklet'; runOnJS(finish)(i); });
  };
  // The data changes only now. If the row is still here afterwards (the change was refused), it comes back.
  const finish = (i: number) => { onOpenChange(false); actions[i]?.run(); setRan(r => r + 1); };
  useEffect(() => {
    if (!ran) return;
    const back = setTimeout(() => { busy.set(0); gone.set(0); h.set(-1); x.set(withSpring(0, SETTLE)); isFull.set(0); full.set(0); }, 600);
    return () => clearTimeout(back);
  }, [ran]); // eslint-disable-line react-hooks/exhaustive-deps
  const settle = (to: 'open' | 'close') => { onOpenChange(to === 'open'); if (to === 'close') onCloseAll?.(); };

  const swipe = Gesture.Pan().enabled(enabled && n > 0).activeOffsetX(open ? [-SWIPE.slop, SWIPE.slop] : [-SWIPE.slop, 10000]).failOffsetY([-SWIPE.slop, SWIPE.slop])
    // While a delete runs, the row ignores the finger: stopping its slide-off would leave it half gone.
    .onBegin(() => { if (!busy.get()) base.set(x.get()); })
    .onStart(() => { if (busy.get()) return; base.set(x.get()); if (anyOpen && !open && onCloseAll) runOnJS(onCloseAll)(); })
    .onUpdate(e => {
      if (busy.get()) return;
      const v = follow(base.get() + e.translationX, width.get());
      x.set(v);
      const f = -v > fullAt(width.get(), n) ? 1 : 0;
      if (f !== isFull.get()) { isFull.set(f); full.set(withTiming(f, SNAP)); runOnJS(buzz)(); }
    })
    .onEnd(e => {
      if (busy.get()) return;
      const r = onRelease(x.get(), e.velocityX, width.get(), n);
      if (r === 'run') { runOnJS(run)(n - 1); return; }
      x.set(withSpring(r === 'open' ? -openW : 0, { ...SETTLE, velocity: e.velocityX }));
      isFull.set(0); full.set(withTiming(0, SNAP));
      runOnJS(settle)(r);
    });
  const tap = Gesture.Tap().maxDuration(tapMs).maxDistance(SWIPE.slop).runOnJS(true).onEnd((_e, ok) => {
    if (!ok) return;
    if (open || anyOpen) { onOpenChange(false); onCloseAll?.(); return; }
    onPress?.();
  });

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  // The key is always there, so a row that comes back (a refused delete) loses its zero height: Reanimated never clears a
  // key that drops out of an animated style.
  const collapse = useAnimatedStyle(() => ({ maxHeight: gone.get() && h.get() >= 0 ? h.get() : 100000 }));
  return <Animated.View {...outerProps} testID={testID} onLayout={e => {
    width.set(e.nativeEvent.layout.width);
    if (!gone.get()) h.set(e.nativeEvent.layout.height);
    onLayout?.(e);
  }} style={[{ overflow: 'hidden' }, style, collapse]}>
    {decor}
    {actions.map((a, i) => <ActionPanel key={a.id} a={a} i={i} n={n} x={x} width={width} full={full} shown={open} onRun={() => run(i)}
      testID={(actionTestID ?? testID) ? `${actionTestID ?? testID}-${a.id}` : undefined} />)}
    <GestureDetector gesture={race ? Gesture.Race(swipe, race, tap) : onPress ? Gesture.Exclusive(swipe, tap) : swipe}>
      <Animated.View style={[contentStyle, slide]}>{children}</Animated.View>
    </GestureDetector>
  </Animated.View>;
}

function ActionPanel({ a, i, n, x, width, full, shown, onRun, testID }: {
  testID?: string; a: SwipeAction; i: number; n: number; x: { get: () => number }; width: { get: () => number }; full: { get: () => number }; shown: boolean; onRun: () => void;
}) {
  const at = useAnimatedStyle(() => ({ transform: [{ translateX: actionX(i, n, x.get(), width.get(), full.get()) }] }));
  const onAccent = useKit().c['on-accent'], ink = a.ink ?? onAccent;
  return <Animated.View accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
    style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: '100%', backgroundColor: a.color }, at]}>
    <GestureDetector gesture={Gesture.Tap().runOnJS(true).onEnd((_e, ok) => { if (ok) onRun(); })}>
      <View accessible accessibilityRole="button" accessibilityLabel={a.a11yLabel ?? a.label} testID={testID} style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ width: SWIPE.slot, alignItems: 'center', justifyContent: 'center', gap: 3 }}>
          <Icon name={a.icon} size={19} color={ink} />
          <KitText weight={700} size={12} numberOfLines={1} style={{ color: ink }}>{a.label}</KitText>
        </View>
      </View>
    </GestureDetector>
  </Animated.View>;
}
