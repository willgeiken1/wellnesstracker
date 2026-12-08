import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from '@/components/icon';
import { Tappable } from '@/components/tappable';
import { KitText } from '@/components/themed-text';
import { alpha, mix } from '@/components/kit-style';
import { tr } from '../workout/tr';
import { Hair, useA } from './a-ui';

/*
 * The split editor's lists, direction A (split-editor-final `.grp` with `data-list`): each row has a handle on the left
 * that drags it at once, and the whole row drags after a 360 ms hold; the others part for it. A row swipes left to show
 * its actions, and a full swipe runs the last (Delete or Remove). A row can open under itself (an exercise's settings).
 * VoiceOver gets each action, and Move up and Move down, as the row's own actions.
 */

export interface ARowAction { id: string; label: string; icon: IconName; kind: 'del' | 'swp' | 'rs'; run: () => void }
export interface AItem {
  key: string;
  /** What VoiceOver reads for the row. */
  label: string;
  /** Everything right of the handle. */
  content: ReactNode;
  /** Left to right. The last is what a full swipe runs. */
  actions: ARowAction[];
  onPress?: () => void;
  /** Shown under the row while it is open. */
  below?: ReactNode;
  /** The row a sheet is working on: tinted, with a bar on its left edge. */
  selected?: boolean;
  /** What the handle says to VoiceOver (it reads Reorder {name}). */
  name: string;
  /** In Manage: shown in place of `content`, with Move earlier, Move later and a named Remove beside it. */
  manage?: ReactNode;
  /** The action Manage's Remove runs (by id). */
  removeId?: string;
  /** Given the row's VoiceOver element, so a sheet can keep it in view and give focus back to it. */
  testID?: string;
}

const ACT_W = 76, EASE = Easing.bezier(0.2, 1, 0.3, 1), HOLD_MS = 360;

/** Where a row dragged `dy` from place `at` lands, by the heights of the rows it passes. */
export function dropAt(at: number, dy: number, heights: readonly number[]): number {
  let i = at, left = dy;
  if (dy > 0) while (i < heights.length - 1 && left > (heights[i + 1] ?? 66) / 2) { left -= heights[i + 1] ?? 66; i++; }
  else while (i > 0 && -left > (heights[i - 1] ?? 66) / 2) { left += heights[i - 1] ?? 66; i--; }
  return i;
}

export function SortList({ items, inset, onMove, testID, managing }: {
  items: AItem[];
  /** Manage: every row shows Move earlier, Move later and Remove as buttons, so nothing needs a gesture. */
  managing?: boolean;
  /** Where the hairline between rows starts. */
  inset: number;
  onMove: (from: number, to: number) => void;
  testID?: string;
}) {
  const [opened, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; dy: number } | null>(null);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const keys = items.map(i => i.key);
  const open = opened && keys.includes(opened) ? opened : null;
  const hs = keys.map(key => heights[key] ?? 66);
  const at = drag ? keys.indexOf(drag.key) : -1, over = drag && at >= 0 ? dropAt(at, drag.dy, hs) : -1;
  return <View testID={testID}>
    {items.map((item, idx) => {
      const dragging = drag?.key === item.key;
      const shift = !drag || dragging || at < 0 ? 0 : at < idx && idx <= over ? -hs[at] : over <= idx && idx < at ? hs[at] : 0;
      return <Row key={item.key} item={item} first={idx === 0} last={idx === items.length - 1} managing={!!managing} inset={inset} open={open === item.key} anyOpen={open !== null}
        dragging={dragging} shift={shift} anyDrag={!!drag}
        onHeight={h => setHeights(m => m[item.key] === h ? m : { ...m, [item.key]: h })}
        onOpen={() => setOpen(item.key)} onClose={() => setOpen(o => o === item.key ? null : o)} onCloseAll={() => setOpen(null)}
        onDragStart={() => { setOpen(null); setDrag({ key: item.key, dy: 0 }); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); }}
        onDrag={dy => setDrag(d => d && d.key === item.key ? { key: item.key, dy } : d)}
        onDrop={dy => { const to = dropAt(idx, dy, hs); setDrag(null); if (to !== idx) { onMove(idx, to); Haptics.selectionAsync().catch(() => {}); } }}
        onCancel={() => setDrag(null)}
        onStep={d => { const to = idx + d; if (to >= 0 && to < items.length) onMove(idx, to); }} />;
    })}
  </View>;
}

function Row({ item, first, last, managing, inset, open, anyOpen, dragging, shift, anyDrag, onHeight, onOpen, onClose, onCloseAll, onDragStart, onDrag, onDrop, onCancel, onStep }: {
  item: AItem; first: boolean; last: boolean; managing: boolean; inset: number; open: boolean; anyOpen: boolean; dragging: boolean; shift: number; anyDrag: boolean;
  onHeight: (h: number) => void; onOpen: () => void; onClose: () => void; onCloseAll: () => void;
  onDragStart: () => void; onDrag: (dy: number) => void; onDrop: (dy: number) => void; onCancel: () => void; onStep: (d: -1 | 1) => void;
}) {
  const a = useA(), rm = a.k.reduceMotion;
  const n = item.actions.length, actW = ACT_W * n;
  const x = useSharedValue(0), base = useSharedValue(0), width = useSharedValue(360), full = useSharedValue(0);
  const y = useSharedValue(0), lifted = useSharedValue(0);
  const t = (ms: number) => rm ? 0 : ms;
  const t180 = t(180), t240 = t(240), t340 = t(340), t420 = t(420);
  useEffect(() => { if (!open && x.get() !== 0) { x.set(withTiming(0, { duration: t420, easing: EASE })); full.set(0); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // The others part for a row being dragged; the dragged row follows the finger itself.
  useEffect(() => { if (!dragging) y.set(anyDrag ? withTiming(shift, { duration: t340, easing: EASE }) : 0); }, [shift, dragging, anyDrag]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { lifted.set(withTiming(dragging ? 1 : 0, { duration: t240 })); }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps

  const runFull = () => { const act = item.actions[n - 1]; onCloseAll(); act?.run(); };
  const swipe = Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-10, 10]).enabled(n > 0 && !anyDrag && !managing)
    .onBegin(() => { base.set(x.get()); })
    .onUpdate(e => {
      const v = Math.max(-width.get(), Math.min(0, base.get() + e.translationX));
      x.set(v);
      full.set(-v > width.get() * 0.55 ? 1 : 0);
    })
    .onEnd(e => {
      const off = -x.get();
      if (off > width.get() * 0.55) x.set(withTiming(-width.get(), { duration: t180 }, done => { if (done) runOnJS(runFull)(); }));
      else if (off > actW / 2 || (e.velocityX < -500 && off > 20)) { x.set(withTiming(-actW, { duration: t420, easing: EASE })); full.set(0); runOnJS(onOpen)(); }
      else { x.set(withTiming(0, { duration: t420, easing: EASE })); full.set(0); runOnJS(onClose)(); }
    });
  const tap = Gesture.Tap().maxDuration(HOLD_MS).runOnJS(true).onEnd((_e, ok) => {
    if (!ok) return;
    // With a row swiped open, a tap anywhere closes it first, as iOS lists do.
    if (anyOpen) { onCloseAll(); return; }
    if (!managing) item.onPress?.();
  });
  // The hold starts only from its timer: a distance of its own (even 0) would let it start at once, beating the swipe.
  const dragGesture = (hold: number) => (hold ? Gesture.Pan().activateAfterLongPress(hold) : Gesture.Pan().minDistance(2)).enabled(!anyOpen || hold === 0)
    .onStart(() => { y.set(0); runOnJS(onDragStart)(); })
    .onUpdate(e => { y.set(e.translationY); runOnJS(onDrag)(e.translationY); })
    .onEnd(e => { runOnJS(onDrop)(e.translationY); })
    .onFinalize((_e, ok) => { if (!ok) runOnJS(onCancel)(); });
  const grip = dragGesture(0), hold = dragGesture(HOLD_MS);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const acts = useAnimatedStyle(() => ({ width: -x.get(), opacity: x.get() < 0 ? 1 : 0 }));
  const lastAct = useAnimatedStyle(() => ({ flexGrow: withTiming(full.get() ? 30 : 1, { duration: t180 }) }));
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }, { scale: 1 + 0.035 * lifted.get() }] }));
  const fill = item.selected ? mix(a.accent, a.card, 0.13) : a.card;
  const actColor = (k: ARowAction['kind']) => k === 'del' ? [a.danger, a.onDanger] : k === 'swp' ? [a.accent, a.onAccent] : [mix(a.text, a.bg, 0.62), a.bg];

  return <Animated.View onLayout={e => { width.set(e.nativeEvent.layout.width); onHeight(e.nativeEvent.layout.height); }} testID={item.testID}
    style={[{ zIndex: dragging ? 6 : 0, backgroundColor: a.card }, dragging ? { borderRadius: 16, overflow: 'hidden', boxShadow: a.lift } : null, move]}>
    {!first && !anyDrag ? <Hair left={managing ? 16 : inset} /> : null}
    {managing ? <ManageRow item={item} first={first} last={last} onStep={onStep} hold={hold} /> :
    <View style={{ overflow: 'hidden' }} accessible accessibilityRole={item.onPress ? 'button' : undefined} accessibilityLabel={item.label} accessibilityState={item.selected ? { selected: true } : undefined}
    accessibilityActions={[...(item.onPress ? [{ name: 'activate' as const }] : []), ...item.actions.map(act => ({ name: act.id, label: act.label })),
      ...(first ? [] : [{ name: 'moveUp', label: tr('saMoveEarlier') }]), ...(last ? [] : [{ name: 'moveDown', label: tr('saMoveLater') }])]}
    onAccessibilityAction={e => {
      const name = e.nativeEvent.actionName;
      if (name === 'activate') item.onPress?.();
      else if (name === 'moveUp') onStep(-1);
      else if (name === 'moveDown') onStep(1);
      else item.actions.find(act => act.id === name)?.run();
    }}>
      {n ? <Animated.View style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden' }, acts]}>
        {item.actions.map((act, i) => {
          const [bg, ink] = actColor(act.kind);
          return <Animated.View key={act.id} style={[{ flexGrow: 1, flexBasis: 0 }, i === n - 1 ? lastAct : null]}>
            <GestureDetector gesture={Gesture.Tap().runOnJS(true).onEnd((_e, ok) => { if (ok) { onCloseAll(); act.run(); } })}>
              <View testID={item.testID ? `${item.testID}-${act.id}` : undefined}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: bg, overflow: 'hidden' }}>
                <Icon name={act.icon} size={19} color={ink} />
                <KitText weight={700} size={12} lineHeight={1.1} numberOfLines={1} style={{ color: ink }}>{act.label}</KitText>
              </View>
            </GestureDetector>
          </Animated.View>;
        })}
      </Animated.View> : null}
      <GestureDetector gesture={Gesture.Race(swipe, hold, tap)}>
        <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', backgroundColor: fill }, slide]}>
          {item.selected ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 10, bottom: 10, width: 4, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: a.accent }} /> : null}
          <GestureDetector gesture={grip}>
            <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: 0.75 }}>
              <Grip color={a.muted} />
            </View>
          </GestureDetector>
          <View style={{ flex: 1, minWidth: 0 }}>{item.content}</View>
        </Animated.View>
      </GestureDetector>
    </View>}
    {item.below ? <Animated.View entering={rm ? undefined : FadeIn.duration(260)} style={{ backgroundColor: fill }}>{item.below}</Animated.View> : null}
  </Animated.View>;
}

/**
 * A row in Manage (split-editor-final `.mng`): the handle still drags, and Move earlier, Move later and a named Remove sit
 * on the row as buttons of 44 pt, so moving and removing never need a gesture. Each says which day it acts on.
 */
function ManageRow({ item, first, last, onStep, hold }: { item: AItem; first: boolean; last: boolean; onStep: (d: -1 | 1) => void; hold: ReturnType<typeof Gesture.Pan> }) {
  const a = useA(), remove = item.actions.find(x => x.id === item.removeId);
  const arrow = (d: -1 | 1, off: boolean) => <Tappable dim="fill" disabled={off} accessibilityRole="button"
    accessibilityLabel={tr(d < 0 ? 'saMoveNameEarlier' : 'saMoveNameLater', { name: item.name })} accessibilityState={off ? { disabled: true } : undefined}
    onPress={() => onStep(d)} testID={item.testID ? `${item.testID}-${d < 0 ? 'up' : 'down'}` : undefined}
    style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.3 : 1 }}>
    <View style={{ transform: [{ rotate: d < 0 ? '180deg' : '0deg' }] }}><Icon name="down" size={18} color={a.text} /></View>
  </Tappable>;
  // No handle here: Move earlier and later do its job, and holding the row still drags it. The room goes to the name.
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 64, paddingVertical: 4, paddingLeft: 16, paddingRight: 8, backgroundColor: a.card }}>
    <GestureDetector gesture={hold}>
      <View style={{ flex: 1, minWidth: 0 }}>{item.manage ?? item.content}</View>
    </GestureDetector>
    {arrow(-1, first)}
    {arrow(1, last)}
    {remove ? <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('saRemoveName', { name: item.name })} onPress={remove.run}
      testID={item.testID ? `${item.testID}-remove` : undefined}
      style={{ minHeight: 44, paddingHorizontal: 13, marginLeft: 4, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(a.danger, 0.12) }}>
      <KitText weight={700} size={14} style={{ color: mix(a.danger, a.text, 0.72) }}>{tr('saRemove')}</KitText>
    </Tappable> : null}
  </View>;
}

/** The drag handle (`.grip`): three short lines, as the mockup draws it. */
function Grip({ color }: { color: string }) {
  return <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M5 8.5h14M5 12h14M5 15.5h14" stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" /></Svg>;
}

/** A row's press tint, for rows that show their own (the mockup's `:active`). */
export const pressTint = (text: string) => alpha(text, 0.05);
