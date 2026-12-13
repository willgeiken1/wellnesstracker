import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Icon } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { alpha, mix } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import { showToast } from '@/features/shell/toast';
import type { Repository } from '@/data/repository';
import { exLabel } from '../workout/logger/model';
import { tr, trCount } from '../workout/tr';
import { AIcon, useA } from './a-ui';
import { chooseNote, dismissNote, type SplitNote } from './notes';
import { safely } from './ui';

/**
 * An exercise added or swapped in a split day's workout (split-editor-final `.keep`): a quiet line under it, tagged Today
 * only, that says what changed, with a quiet "Save to Push A for next time" beside it. No pop-up and no bright button.
 * Exercises added together share one line that names how many. The cross keeps it for today and puts the line away;
 * once saved, Undo takes back exactly that change to the day.
 */
export function SplitStrip({ repo, sessionId, entryId, names, day, note }: {
  repo: Repository; sessionId: string; entryId: string;
  /** The exercises the line is about: one, or every one added together. */
  names: string[]; day: string; note: SplitNote;
}) {
  const a = useA(), kept = note.choice === 'split', n = names.length, labels = names.map(exLabel), from = exLabel(note.from ?? '');
  const list = n > 1 ? `${labels.slice(0, -1).join(', ')}${tr('saAnd')}${labels[n - 1]}` : labels[0] ?? '';
  const what = note.kind === 'swap' ? tr('saInPlaceOf', { name: from }) : n > 1 ? `${list}.` : tr('saStaysAsIs', { day });
  const undo = () => {
    const r = safely(() => chooseNote(repo, sessionId, entryId, 'today'));
    if (r === 'unproven') showToast(tr('saUndoUnproven'), { color: 'warning' });
    else if (r === false) showToast(tr('saUndoStale'), { color: 'warning' });
  };
  const save = () => {
    const r = safely(() => chooseNote(repo, sessionId, entryId, 'split'));
    if (r === 'unproven') showToast(tr('saSaveUnproven', { day }), { color: 'warning' });
    else if (r === false) showToast(tr('saSaveStale', { day }), { color: 'warning' });
  };
  const saveLabel = n > 1 ? trCount('saSaveCount', n, { day }) : tr('saSaveTo', { day });

  if (kept) {
    const sub = note.kind === 'add' ? (n > 1 ? trCount('saInFromNextCount', n) : tr('saInFromNext', { name: list })) : tr('saReplaces', { a: list, b: from });
    return <Animated.View entering={a.k.reduceMotion ? undefined : FadeIn.duration(300)} testID="split-strip" accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, paddingVertical: 10, paddingRight: 8, paddingLeft: 14, backgroundColor: mix(a.accent, a.card, 0.07) }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(a.accent, 0.16) }}>
        <Icon name="check" size={15} color={a.accent} />
      </View>
      <View accessible accessibilityRole="text" style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <KitText weight={700} size={14.5} lineHeight={1.25}>{tr('saUpdated', { day })}</KitText>
        <KitText weight={600} size={13} lineHeight={1.35} color="text-muted">{sub}</KitText>
      </View>
      <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr('sxUndo')} testID="split-strip-undo" onPress={undo}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 12 }}>
        <AIcon name="undo" size={16} color={a.accent} />
        <KitText weight={700} size={14} style={{ color: a.accent }}>{tr('sxUndo')}</KitText>
      </Tappable>
    </Animated.View>;
  }

  const title = note.kind === 'swap' ? tr('saSwappedToday') : n > 1 ? trCount('saAddedTodayCount', n) : tr('saAddedToday');
  return <Animated.View entering={a.k.reduceMotion ? undefined : FadeIn.duration(300)} testID="split-strip" accessibilityLiveRegion="polite"
    style={{ borderRadius: 18, paddingTop: 10, paddingRight: 6, paddingBottom: 4, paddingLeft: 14, backgroundColor: mix(a.accent, a.card, 0.05),
      boxShadow: `inset 0px 0px 0px 1px ${alpha(a.accent, 0.16)}` }}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <View accessible accessibilityRole="text" accessibilityLabel={`${title}. ${what}`} style={{ flex: 1, minWidth: 0, gap: 4, paddingTop: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }}>
          <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 7, justifyContent: 'center', backgroundColor: alpha(a.accent, 0.15) }}>
            <KitText weight={700} size={12} lineHeight={1} style={{ color: a.pickedSub }}>{tr('saTodayOnly')}</KitText>
          </View>
          <KitText weight={700} size={14} lineHeight={1.3} style={{ flexShrink: 1 }}>{note.kind === 'swap' ? list : n > 1 ? trCount('sxEx', n) : list}</KitText>
        </View>
        <KitText weight={600} size={13} lineHeight={1.35} color="text-muted">{what}</KitText>
      </View>
      <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr('saKeepToday')} testID="split-strip-today"
        onPress={() => safely(() => dismissNote(repo, sessionId, entryId))}
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginTop: -6 }}>
        <Icon name="x" size={16} color={a.muted} />
      </Tappable>
    </View>
    <Tappable dim="text" accessibilityRole="button" accessibilityLabel={saveLabel} testID="split-strip-split" onPress={save}
      style={{ alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: 10, marginTop: 2 }}>
      <Icon name="plus" size={15} color={a.accent} />
      <KitText weight={700} size={14} style={{ color: a.accent, flexShrink: 1 }}>{saveLabel}</KitText>
    </Tappable>
  </Animated.View>;
}
