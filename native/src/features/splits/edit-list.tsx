import { useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Icon, type IconName } from '@/components/icon';
import { SwipeRow, type SwipeAction } from '@/components/swipe-row';
import { useKit } from '@/components/kit-style';
import { tr } from '../workout/tr';

/*
 * The split editor's list (Split Editor mockup, final, `.list.ed`): rows that drag by their handle to reorder and swipe
 * left to show their actions (SwipeRow, the same swipe as every list). A full swipe runs the last action (Delete or Remove). VoiceOver gets each action, and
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

const ROW_MIN = 66;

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
  const [opened, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; dy: number } | null>(null);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const keys = items.map(i => i.key);
  // A row that went away (removed, or its list changed) can't stay open.
  const open = opened && keys.includes(opened) ? opened : null;
  const hs = keys.map(key => heights[key] ?? ROW_MIN);
  const at = drag ? keys.indexOf(drag.key) : -1, over = drag && at >= 0 ? dropIndex(at, drag.dy, hs) : -1;

  return <View testID={testID} style={{ borderRadius: 20, backgroundColor: k.cardBg, boxShadow: k.cardEdge }}>
    {items.map((item, idx) => {
      const dragging = drag?.key === item.key;
      const shift = !drag || dragging || at < 0 ? 0 : at < idx && idx <= over ? -hs[at] : over <= idx && idx < at ? hs[at] : 0;
      return <Row key={item.key} item={item} first={idx === 0} last={idx === items.length - 1} inset={inset}
        open={open === item.key} anyOpen={open !== null} dragging={dragging} dy={dragging ? drag!.dy : shift} anyDrag={!!drag}
        onLayout={e => { const h = e.nativeEvent.layout.height; setHeights(m => m[item.key] === h ? m : { ...m, [item.key]: h }); }}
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
  const k = useKit();
  const grip = Gesture.Pan().runOnJS(true).activateAfterLongPress(0).minDistance(2)
    .onStart(onDragStart).onUpdate(e => onDrag(e.translationY)).onEnd(e => onDrop(e.translationY)).onFinalize((_e, ok) => { if (!ok) onCancel(); });
  const radius = { borderTopLeftRadius: first ? 20 : 0, borderTopRightRadius: first ? 20 : 0, borderBottomLeftRadius: last ? 20 : 0, borderBottomRightRadius: last ? 20 : 0 };
  // The last action (Delete, Remove) takes the row out of the list, so the swipe slides it off and closes the gap first.
  const actions: SwipeAction[] = item.actions.map((a, i) => ({ ...a, removes: i === item.actions.length - 1 }));

  return <SwipeRow actions={actions} open={open} onOpenChange={on => (on ? onOpen() : onClose())} onPress={item.onPress} anyOpen={anyOpen} onCloseAll={onCloseAll}
    enabled={!anyDrag} testID={item.testID} onLayout={onLayout}
    style={[{ zIndex: dragging ? 6 : 0, transform: [{ translateY: dy }] }, dragging ? { borderRadius: 16, boxShadow: k.lift } : radius]}
    decor={!first && !anyDrag ? <View pointerEvents="none" style={{ position: 'absolute', left: inset, right: 0, top: 0, height: 1, backgroundColor: k.c.hair, zIndex: 3 }} /> : null}
    contentStyle={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: ROW_MIN, paddingVertical: 10, paddingLeft: 16, paddingRight: 8,
      backgroundColor: dragging ? k.c['surface-2'] : k.cardBg }}
    outerProps={{
      accessible: true, accessibilityRole: item.onPress ? 'button' : undefined, accessibilityLabel: item.label,
      accessibilityActions: [...(item.onPress ? [{ name: 'activate' as const }] : []), ...item.actions.map(a => ({ name: a.id, label: a.label })),
        { name: 'moveUp', label: tr('sxMoveUp') }, { name: 'moveDown', label: tr('sxMoveDown') }],
      onAccessibilityAction: e => {
        const name = e.nativeEvent.actionName;
        if (name === 'activate') item.onPress?.();
        else if (name === 'moveUp') onStep(-1);
        else if (name === 'moveDown') onStep(1);
        else item.actions.find(a => a.id === name)?.run();
      },
    }}>
    <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>{item.content}</View>
    <GestureDetector gesture={grip}>
      <View accessible={false} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="rt-grip" size={20} color={k.c.ghost} />
      </View>
    </GestureDetector>
  </SwipeRow>;
}
