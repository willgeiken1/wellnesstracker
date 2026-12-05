import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { useKit } from '@/components/kit-style';
import { useTheme } from '@/design/theme-provider';
import { tr } from '../workout/tr';

/*
 * The split editor's list (Split Editor mockup, final, `.list.ed`): rows that drag by their handle to reorder and swipe
 * left to show their actions. A full swipe runs the last action (Delete or Remove). VoiceOver gets each action, and
 * Move up and Move down, as the row's own actions.
 */

export interface RowAction { id: string; label: string; icon: IconName; color: string; run: () => void }
export interface EditItem {
  key: string;
  /** What VoiceOver reads for the row. */
  label: string;
  content: ReactNode;
  /** Left to right. The last one is what a full swipe runs. */
  actions: RowAction[];
  onPress?: () => void;
  testID?: string;
}

const ROW_MIN = 66, ACT_W = 80, EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/** Where a row dragged `dy` from place `at` lands, by the heights of the rows it passes. */
export function dropIndex(at: number, dy: number, heights: number[]): number {
  let i = at, left = dy;
  if (dy > 0) while (i < heights.length - 1 && left > (heights[i + 1] ?? ROW_MIN) / 2) { left -= heights[i + 1] ?? ROW_MIN; i++; }
  else while (i > 0 && -left > (heights[i - 1] ?? ROW_MIN) / 2) { left += heights[i - 1] ?? ROW_MIN; i--; }
  return i;
}

export function EditList({ items, inset, onMove, testID }: {
  items: EditItem[];
  /** Where the hairline between rows starts: 62 under a numbered day, 16 under an exercise. */
  inset: number;
  onMove: (from: number, to: number) => void;
  testID?: string;
}) {
  const k = useKit();
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; dy: number } | null>(null);
  const heights = useRef<Record<string, number>>({});
  const keys = items.map(i => i.key);
  // A row that went away (removed, or its list changed) can't stay open.
  useEffect(() => { if (open && !keys.includes(open)) setOpen(null); }, [keys.join('|'), open]); // eslint-disable-line react-hooks/exhaustive-deps
  const hs = keys.map(key => heights.current[key] ?? ROW_MIN);
  const at = drag ? keys.indexOf(drag.key) : -1, over = drag && at >= 0 ? dropIndex(at, drag.dy, hs) : -1;

  return <View testID={testID} style={{ borderRadius: 20, backgroundColor: k.cardBg, boxShadow: k.cardEdge }}>
    {items.map((item, idx) => {
      const dragging = drag?.key === item.key;
      const shift = !drag || dragging || at < 0 ? 0 : at < idx && idx <= over ? -hs[at] : over <= idx && idx < at ? hs[at] : 0;
      return <Row key={item.key} item={item} first={idx === 0} last={idx === items.length - 1} inset={inset}
        open={open === item.key} anyOpen={open !== null} dragging={dragging} dy={dragging ? drag!.dy : shift} anyDrag={!!drag}
        onLayout={e => { heights.current[item.key] = e.nativeEvent.layout.height; }}
        onOpen={() => setOpen(item.key)} onClose={() => setOpen(o => o === item.key ? null : o)} onCloseAll={() => setOpen(null)}
        onDragStart={() => { setOpen(null); setDrag({ key: item.key, dy: 0 }); Haptics.selectionAsync().catch(() => {}); }}
        onDrag={dy => setDrag({ key: item.key, dy })}
        onDrop={dy => { const to = dropIndex(idx, dy, hs); setDrag(null); if (to !== idx) { onMove(idx, to); Haptics.selectionAsync().catch(() => {}); } }}
        onCancel={() => setDrag(null)}
        onStep={d => { const to = idx + d; if (to >= 0 && to < items.length) onMove(idx, to); }} />;
    })}
  </View>;
}

function Row({ item, first, last, inset, open, anyOpen, dragging, dy, anyDrag, onLayout, onOpen, onClose, onCloseAll, onDragStart, onDrag, onDrop, onCancel, onStep }: {
  item: EditItem; first: boolean; last: boolean; inset: number; open: boolean; anyOpen: boolean; dragging: boolean; dy: number; anyDrag: boolean;
  onLayout: (e: LayoutChangeEvent) => void; onOpen: () => void; onClose: () => void; onCloseAll: () => void;
  onDragStart: () => void; onDrag: (dy: number) => void; onDrop: (dy: number) => void; onCancel: () => void; onStep: (d: -1 | 1) => void;
}) {
  const k = useKit(), { reduceMotion } = useTheme();
  const n = item.actions.length, actW = ACT_W * n;
  const x = useSharedValue(0), base = useSharedValue(0), width = useSharedValue(360), full = useSharedValue(0);
  const ms = (t: number) => reduceMotion ? 0 : t;
  // Plain numbers, so the gesture worklets below don't call back into JavaScript for them.
  const t180 = ms(180), t200 = ms(200), t260 = ms(260);
  useEffect(() => {
    // Opened or closed from outside: another row opened, a drag started or the list changed.
    if (!open && x.value !== 0) { x.value = withTiming(0, { duration: t260, easing: EASE }); full.value = 0; }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const runFull = () => { const a = item.actions[n - 1]; onCloseAll(); a?.run(); };
  const swipe = Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-10, 10]).enabled(n > 0 && !anyDrag)
    .onBegin(() => { base.value = x.value; })
    .onUpdate(e => {
      const v = Math.max(-width.value, Math.min(0, base.value + e.translationX));
      x.value = v;
      full.value = -v > width.value * 0.55 ? 1 : 0;
    })
    .onEnd(e => {
      const off = -x.value;
      if (off > width.value * 0.55) {
        x.value = withTiming(-width.value, { duration: t180 }, done => { if (done) runOnJS(runFull)(); });
      } else if (off > actW / 2 || (e.velocityX < -500 && off > 20)) {
        x.value = withTiming(-actW, { duration: t260, easing: EASE }); full.value = 0;
        runOnJS(onOpen)();
      } else {
        x.value = withTiming(0, { duration: t260, easing: EASE }); full.value = 0;
        runOnJS(onClose)();
      }
    });
  const tap = Gesture.Tap().maxDuration(400).runOnJS(true).onEnd((_e, ok) => {
    if (!ok) return;
    // With a row open, a tap anywhere closes it first, as iOS lists do.
    if (anyOpen) { onCloseAll(); return; }
    item.onPress?.();
  });
  const grip = Gesture.Pan().runOnJS(true).activateAfterLongPress(0).minDistance(2)
    .onStart(onDragStart).onUpdate(e => onDrag(e.translationY)).onEnd(e => onDrop(e.translationY)).onFinalize((_e, ok) => { if (!ok) onCancel(); });

  const content = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const acts = useAnimatedStyle(() => ({ width: -x.value }));
  const lastAct = useAnimatedStyle(() => ({ flexGrow: withTiming(full.value ? 30 : 1, { duration: t200 }) }));
  const radius = { borderTopLeftRadius: first ? 20 : 0, borderTopRightRadius: first ? 20 : 0, borderBottomLeftRadius: last ? 20 : 0, borderBottomRightRadius: last ? 20 : 0 };

  return <View onLayout={e => { width.value = e.nativeEvent.layout.width; onLayout(e); }} testID={item.testID}
    style={[{ overflow: 'hidden', zIndex: dragging ? 6 : 0, transform: [{ translateY: dy }] }, dragging ? { borderRadius: 16, boxShadow: k.lift } : radius]}
    accessible accessibilityRole={item.onPress ? 'button' : undefined} accessibilityLabel={item.label}
    accessibilityActions={[...(item.onPress ? [{ name: 'activate' as const }] : []), ...item.actions.map(a => ({ name: a.id, label: a.label })),
      { name: 'moveUp', label: tr('sxMoveUp') }, { name: 'moveDown', label: tr('sxMoveDown') }]}
    onAccessibilityAction={e => {
      const name = e.nativeEvent.actionName;
      if (name === 'activate') item.onPress?.();
      else if (name === 'moveUp') onStep(-1);
      else if (name === 'moveDown') onStep(1);
      else item.actions.find(a => a.id === name)?.run();
    }}>
    {!first && !anyDrag ? <View pointerEvents="none" style={{ position: 'absolute', left: inset, right: 0, top: 0, height: 1, backgroundColor: k.c.hair, zIndex: 3 }} /> : null}
    {n ? <Animated.View style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden' }, acts]}>
      {item.actions.map((a, i) => <Animated.View key={a.id} style={[{ flexGrow: 1, flexBasis: 0 }, i === n - 1 ? lastAct : null]}>
        <GestureDetector gesture={Gesture.Tap().runOnJS(true).onEnd((_e, ok) => { if (ok) { onCloseAll(); a.run(); } })}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: a.color, overflow: 'hidden' }}>
            <Icon name={a.icon} size={19} color="#ffffff" />
            <KitText weight={700} size={12} numberOfLines={1} style={{ color: '#ffffff' }}>{a.label}</KitText>
          </View>
        </GestureDetector>
      </Animated.View>)}
    </Animated.View> : null}
    <GestureDetector gesture={Gesture.Exclusive(swipe, tap)}>
      <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: ROW_MIN, paddingVertical: 10, paddingLeft: 16, paddingRight: 8,
        backgroundColor: dragging ? k.c['surface-2'] : k.cardBg }, content]}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>{item.content}</View>
        <GestureDetector gesture={grip}>
          <View accessible={false} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="rt-grip" size={20} color={k.c.ghost} />
          </View>
        </GestureDetector>
      </Animated.View>
    </GestureDetector>
  </View>;
}
