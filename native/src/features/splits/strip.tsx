import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';
import { Icon } from '@/components/icon';
import { KitText } from '@/components/themed-text';
import { alpha, mix } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import type { Repository } from '@/data/repository';
import { exLabel } from '../workout/logger/model';
import { tr } from '../workout/tr';
import { AIcon, useA } from './a-ui';
import { chooseNote, dismissNote, type SplitNote } from './notes';
import { safely } from './ui';

/**
 * An exercise added or swapped in a split day's workout (split-editor-final `.keep`): a quiet strip under it that says
 * it's for today only, with one button that updates the day too. No pop-up. The cross keeps it for today and puts the
 * strip away; once the day is updated, Undo puts it back to today only.
 */
export function SplitStrip({ repo, sessionId, entryId, name, day, note }: { repo: Repository; sessionId: string; entryId: string; name: string; day: string; note: SplitNote }) {
  const a = useA(), kept = note.choice === 'split', label = exLabel(name), from = exLabel(note.from ?? '');
  const title = kept ? tr('saUpdated', { day }) : tr(note.kind === 'add' ? 'saAddedToday' : 'saSwappedToday');
  const sub = kept ? (note.kind === 'add' ? tr('saInFromNext', { name: label }) : tr('saReplaces', { a: label, b: from }))
    : note.kind === 'add' ? tr('saStaysAsIs', { day }) : tr('saInPlaceOf', { name: from });
  return <Animated.View entering={a.k.reduceMotion ? undefined : FadeIn.duration(300)} testID="split-strip" accessibilityLiveRegion="polite"
    style={{ borderRadius: 20, paddingTop: 12, paddingRight: 10, paddingBottom: kept ? 12 : 10, paddingLeft: 14, backgroundColor: mix(a.accent, a.card, 0.09),
      boxShadow: `inset 0px 0px 0px 1px ${alpha(a.accent, 0.26)}` }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: a.card, boxShadow: a.depthSm }}>
        <Svg width={24} height={24} viewBox="0 0 32 32">
          <Rect x={3} y={5} width={26} height={22} rx={6} fill={alpha(a.accent, 0.24)} />
          <Rect x={7} y={10} width={13} height={2.6} rx={1.3} fill={alpha(a.text, 0.26)} />
          <Rect x={7} y={15} width={10} height={2.6} rx={1.3} fill={alpha(a.text, 0.26)} />
          <Rect x={7} y={20} width={15} height={2.6} rx={1.3} fill={a.accent} />
        </Svg>
      </View>
      <View accessible accessibilityRole={kept ? undefined : 'text'} style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <KitText weight={700} size={14.5} lineHeight={1.25}>{title}</KitText>
        <KitText weight={600} size={13} lineHeight={1.35} color="text-muted">{sub}</KitText>
      </View>
      {kept ? <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr('sxUndo')} testID="split-strip-undo"
        onPress={() => safely(() => chooseNote(repo, sessionId, entryId, 'today'))}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 12 }}>
        <AIcon name="undo" size={16} color={a.accent} />
        <KitText weight={700} size={14} style={{ color: a.accent }}>{tr('sxUndo')}</KitText>
      </Tappable> : <Tappable dim="text" accessibilityRole="button" accessibilityLabel={tr('saKeepToday')} testID="split-strip-today"
        onPress={() => safely(() => dismissNote(repo, sessionId, entryId))}
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginVertical: -6, marginRight: -4 }}>
        <Icon name="x" size={16} color={a.muted} />
      </Tappable>}
    </View>
    {kept ? null : <Tappable dim="fill" accessibilityRole="button" accessibilityLabel={tr('saUpdateToo', { day })} testID="split-strip-split"
      onPress={() => safely(() => chooseNote(repo, sessionId, entryId, 'split'))}
      style={{ minHeight: 44, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, backgroundColor: a.accent }}>
      <Icon name="check" size={16} color={a.onAccent} />
      <KitText weight={700} size={15} style={{ color: a.onAccent, flexShrink: 1, textAlign: 'center' }}>{tr('saUpdateToo', { day })}</KitText>
    </Tappable>}
  </Animated.View>;
}
