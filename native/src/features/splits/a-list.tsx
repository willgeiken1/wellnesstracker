import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { FadeIn } from 'react-native-reanimated';
import { type IconName } from '@/components/icon';
import { DragHandle, DragList, useDragRow, type DragInfo } from '@/components/drag-list';
import { SwipeRow, type SwipeAction } from '@/components/swipe-row';
import { alpha, mix } from '@/components/kit-style';
import { tr } from '../workout/tr';
import { Hair, useA } from './a-ui';

/*
 * The split editor's lists, direction A (split-editor-final `.grp` with `data-list`), on the shared DragList: each row has
 * a handle on the left that drags it in place at once, and the whole row drags after a 360 ms hold; the others part for it
 * and numbers follow live. There is no separate Manage mode (Will, Dec 13). A row swipes left to show its actions (the
 * shared SwipeRow), and a full swipe runs the last (Delete or Remove). A row can open under itself (an exercise's
 * settings, with Remove). VoiceOver gets each action, and Move earlier and Move later, as the row's own actions.
 */

export interface ARowAction { id: string; label: string; icon: IconName; kind: 'del' | 'swp' | 'rs'; run: () => void }
export interface AItem {
  key: string;
  /** What VoiceOver reads for the row. */
  label: string;
  /** Everything right of the handle; a function draws it for the row's place as shown (numbers follow a drag live). */
  content: ReactNode | ((info: DragInfo) => ReactNode);
  /** Left to right. The last is what a full swipe runs. */
  actions: ARowAction[];
  onPress?: () => void;
  /** Shown under the row while it is open. */
  below?: ReactNode;
  /** The row a sheet is working on: tinted, with a bar on its left edge. */
  selected?: boolean;
  /** Open under itself (an exercise's settings): a Training tint over the row and what it shows, a bar down its left edge. */
  expanded?: boolean;
  /** What the handle says to VoiceOver (it reads Reorder {name}). */
  name: string;
  /** Given the row's VoiceOver element, so a sheet can keep it in view and give focus back to it. */
  testID?: string;
}

/** Where a row dragged `dy` from place `at` lands (the shared DragList's rule). */
export { dropAt } from '@/components/drag-order';

export function SortList({ items, inset, onMove, testID }: {
  items: AItem[];
  /** Where the hairline between rows starts. */
  inset: number;
  onMove: (from: number, to: number) => void;
  testID?: string;
}) {
  const [opened, setOpen] = useState<string | null>(null);
  const keys = items.map(i => i.key);
  const open = opened && keys.includes(opened) ? opened : null;
  return <DragList testID={testID} data={items} keyOf={keyOf} onReorder={onMove} holdMs={HOLD_MS}
    renderItem={(item, info) => <Row item={item} info={info} inset={inset} open={open === item.key} anyOpen={open !== null}
      onOpen={() => setOpen(item.key)} onClose={() => setOpen(o => o === item.key ? null : o)} onCloseAll={() => setOpen(null)}
      onStep={d => { const at = keys.indexOf(item.key), to = at + d; if (at >= 0 && to >= 0 && to < items.length) onMove(at, to); }} />} />;
}
const keyOf = (i: AItem) => i.key;
const HOLD_MS = 360;

function Row({ item, info, inset, open, anyOpen, onOpen, onClose, onCloseAll, onStep }: {
  item: AItem; info: DragInfo; inset: number; open: boolean; anyOpen: boolean;
  onOpen: () => void; onClose: () => void; onCloseAll: () => void; onStep: (d: -1 | 1) => void;
}) {
  const a = useA(), rm = a.k.reduceMotion, drag = useDragRow();
  const n = item.actions.length, { first, last, dragging, anyDragging } = info;
  // A row lifted to drag closes any open swipe first.
  useEffect(() => { if (dragging && anyOpen) onCloseAll(); }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps
  const fill = item.selected ? mix(a.accent, a.card, 0.13) : item.expanded ? mix(a.go, a.card, 0.06) : a.card;
  const actColor = (k: ARowAction['kind']) => k === 'del' ? [a.danger, a.onDanger] : k === 'swp' ? [a.accent, a.onAccent] : [mix(a.text, a.bg, 0.62), a.bg];
  // The swipe is the shared one (components/swipe-row), so it moves as every list's does: a Delete slides the row off,
  // closes the gap, and only then removes it.
  const actions: SwipeAction[] = item.actions.map(act => {
    const [color, ink] = actColor(act.kind);
    return { id: act.id, label: act.label, icon: act.icon, color, ink, run: act.run, removes: act.kind === 'del' };
  });

  // The shadow and the rounded clipping go on two views, both always there. On one view, iOS moves everything inside it
  // into a new view the moment it gets both, which takes the finger off the row: it was dropped as soon as it lifted.
  return <View testID={item.testID} style={[{ backgroundColor: a.card }, dragging ? { borderRadius: 16, boxShadow: a.lift } : null]}>
   <View collapsable={false} style={dragging ? { borderRadius: 16, overflow: 'hidden' } : null}>
    {!first && !anyDragging ? <Hair left={inset} /> : null}
    <SwipeRow actions={actions} open={open} onOpenChange={on => (on ? onOpen() : onClose())} onPress={item.onPress} anyOpen={anyOpen} onCloseAll={onCloseAll}
      enabled={n > 0 && !anyDragging} race={drag?.hold} tapMs={HOLD_MS} actionTestID={item.testID}
      contentStyle={{ flexDirection: 'row', alignItems: 'center', backgroundColor: fill }}
      outerProps={{
        accessible: true, accessibilityRole: item.onPress ? 'button' : undefined, accessibilityLabel: item.label,
        accessibilityState: item.selected ? { selected: true } : undefined,
        accessibilityActions: [...(item.onPress ? [{ name: 'activate' as const }] : []), ...item.actions.map(act => ({ name: act.id, label: act.label })),
          ...(first ? [] : [{ name: 'moveUp', label: tr('saMoveEarlier') }]), ...(last ? [] : [{ name: 'moveDown', label: tr('saMoveLater') }])],
        onAccessibilityAction: e => {
          const name = e.nativeEvent.actionName;
          if (name === 'activate') item.onPress?.();
          else if (name === 'moveUp') onStep(-1);
          else if (name === 'moveDown') onStep(1);
          else item.actions.find(act => act.id === name)?.run();
        },
      }}>
      {item.selected ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 10, bottom: 10, width: 4, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: a.accent }} /> : null}
      <DragHandle testID={item.testID ? `${item.testID}-grip` : undefined} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: 0.75 }}>
        <Grip color={a.muted} />
      </DragHandle>
      <View style={{ flex: 1, minWidth: 0 }}>{typeof item.content === 'function' ? item.content(info) : item.content}</View>
    </SwipeRow>
    {item.below ? <Animated.View entering={rm ? undefined : FadeIn.duration(260)} style={{ backgroundColor: fill }}>{item.below}</Animated.View> : null}
    {item.expanded && !item.selected ? <View pointerEvents="none" testID={item.testID ? `${item.testID}-open` : undefined}
      style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: a.go, zIndex: 4 }} /> : null}
   </View>
  </View>;
}

/** The drag handle (`.grip`): three short lines, as the mockup draws it. */
function Grip({ color }: { color: string }) {
  return <Svg width={20} height={20} viewBox="0 0 24 24"><Path d="M5 8.5h14M5 12h14M5 15.5h14" stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" /></Svg>;
}

/** A row's press tint, for rows that show their own (the mockup's `:active`). */
export const pressTint = (text: string) => alpha(text, 0.05);
