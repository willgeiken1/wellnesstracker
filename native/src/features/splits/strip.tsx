import { View } from 'react-native';
import { KitText } from '@/components/themed-text';
import { alpha, useKit } from '@/components/kit-style';
import { Tappable } from '@/components/tappable';
import type { Repository } from '@/data/repository';
import { exLabel } from '../workout/logger/model';
import { tr } from '../workout/tr';
import { chooseNote, type SplitNote } from './notes';
import { safely } from './ui';

/**
 * An exercise added or swapped in a split day's workout (Split Editor mockup, final, `.strip`): it's for today, and one
 * tap keeps it in the day. No pop-up: it sits quietly on the exercise's card until the workout ends.
 */
export function SplitStrip({ repo, sessionId, entryId, name, day, note }: { repo: Repository; sessionId: string; entryId: string; name: string; day: string; note: SplitNote }) {
  const k = useKit(), on = note.choice === 'split', label = exLabel(name);
  const msg = note.kind === 'add' ? tr(on ? 'sxAddedTo' : 'sxAddedToday', { day })
    : on ? tr('sxNowUses', { day, name: label }) : tr('sxSwappedToday', { from: exLabel(note.from ?? ''), day });
  const opt = (choice: 'today' | 'split', text: string) => {
    const sel = note.choice === choice;
    return <Tappable dim="fill" accessibilityRole="radio" accessibilityState={{ selected: sel }} accessibilityLabel={text} testID={`split-strip-${choice}`}
      onPress={() => { if (!sel) safely(() => chooseNote(repo, sessionId, entryId, choice)); }}
      style={{ flex: 1, minHeight: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingVertical: 4, paddingHorizontal: 6,
        backgroundColor: sel ? k.c.training : 'transparent' }}>
      <KitText weight={700} size={14} lineHeight={1.2} style={{ textAlign: 'center', color: sel ? k.c['on-accent'] : k.c['text-muted'] }}>{text}</KitText>
    </Tappable>;
  };
  return <View testID="split-strip" style={{ margin: 10, marginBottom: 0, borderRadius: 14, padding: 10, backgroundColor: alpha(k.c.training, k.dark ? 0.14 : 0.11) }}>
    <KitText weight={600} size={13} lineHeight={1.35} style={{ marginHorizontal: 2, marginBottom: 8 }}>{msg}</KitText>
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 2, padding: 3, borderRadius: 12, backgroundColor: k.c.surface }}>
      {opt('today', tr('sxTodayOnly'))}
      {opt('split', tr(note.kind === 'add' ? 'sxAddToDay' : 'sxUpdateDay', { day }))}
    </View>
  </View>;
}
